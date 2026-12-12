const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const MODULE_SOURCE = fs.readFileSync(path.join(__dirname, "..", "MMM-MotionDetector.js"), "utf8");

/**
 * Load MMM-MotionDetector.js outside of a browser.
 *
 * The interesting logic lives inside the callbacks handed to DiffCamEngine.init(),
 * so we stub the engine out and keep the options object it receives. That gives us
 * a handle on captureCallback, which can then be driven frame by frame.
 * @param config config overrides merged over the module defaults
 * @param clock Date constructor, replaceable for deterministic timeline tests
 * @returns {{module: object, startNotifications: Array, warnings: string[], capture: Function, initError: Function}}
 */
function loadModule(config = {}, clock = Date) {
  let definition;
  let engineOptions;
  const warnings = [];

  const sandbox = {
    Date: clock,
    Module: {
      register: (name, moduleDefinition) => {
        definition = moduleDefinition;
      },
    },
    Log: { error() {}, info() {}, warn: (message) => warnings.push(message) },
    moment: { duration: () => ({ humanize: () => "a while" }) },
    document: { createElement: () => ({ appendChild() {}, style: "" }) },
    DiffCamEngine: {
      init: (options) => {
        engineOptions = options;
      },
      start() {},
    },
  };

  vm.createContext(sandbox);
  vm.runInContext(MODULE_SOURCE, sandbox);

  const module = Object.assign(Object.create(definition), definition, {
    config: { ...definition.defaults, ...config },
    data: { position: "top_left" },
    notifications: [],
    sendNotification(notification, payload) {
      // payloads are built inside the vm realm, structuredClone brings them back over
      this.notifications.push(["notification", notification, structuredClone(payload)]);
    },
    sendSocketNotification(notification, payload) {
      this.notifications.push(["socket", notification, structuredClone(payload)]);
    },
    updateDom() {},
  });

  module.start();

  // start() emits INIT_MONITOR; most tests care about what happens afterwards,
  // so keep a snapshot for the few that check start() itself and then clear
  const startNotifications = [...module.notifications];
  module.notifications.length = 0;

  // the v4l2 backend returns from start() before DiffCamEngine.init() is
  // ever called, so there is no captureCallback/initErrorCallback to hand back
  return {
    module,
    startNotifications,
    warnings,
    capture: engineOptions ? engineOptions.captureCallback : undefined,
    initError: engineOptions ? engineOptions.initErrorCallback : undefined,
  };
}

/**
 * Pretend the last motion happened a given number of milliseconds ago.
 * @param module module instance returned by loadModule
 * @param milliseconds age of the last detected motion
 */
function setLastMotionAge(module, milliseconds) {
  module.lastTimeMotionDetected = new Date(Date.now() - milliseconds);
}

module.exports = { loadModule, setLastMotionAge };
