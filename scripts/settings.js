export const MODULE_ID = "foundry-tablet-support";

export const SETTINGS = {
  ACTIVATION_MODE: "activationMode",
  INPUT_MODE: "inputMode",
  TRACKPAD_SENSITIVITY: "trackpadSensitivity",
  TRACKPAD_POSITION: "trackpadPosition",
  TRACKPAD_SIZE: "trackpadSize",
  LONG_PRESS_DURATION: "longPressDuration",
  AUTO_CLAMP_WINDOWS: "autoClampWindows",
  AUTO_DISMISS_RES_WARNING: "autoDismissResWarning",
  AUTO_COLLAPSE_SIDEBAR: "autoCollapseSidebar",
  STICKY_AUTO_RELEASE: "stickyAutoRelease",
  TOUCH_TARGET_BOOST: "touchTargetBoost",
  PERFORMANCE_BOOST: "performanceBoost",
  // Client UI state (hidden from settings menu)
  DOCK_COLLAPSED: "dockCollapsed",
  TRACKPAD_OPEN: "trackpadOpen",
  DECLUTTER_ACTIVE: "declutterActive",
  DOCK_POSITION: "dockPosition",
  TRACKPAD_CUSTOM_POS: "trackpadCustomPos",
  PERF_BACKUP: "performanceBackup"
};

/**
 * Heuristic check for touch-first / Android tablet devices.
 * @returns {boolean}
 */
export function isTouchTabletDevice() {
  const hasTouch = (navigator.maxTouchPoints ?? 0) > 0 || ("ontouchstart" in window);
  if (!hasTouch) return false;

  const coarsePointer = window.matchMedia?.("(pointer: coarse)")?.matches ?? false;
  const anyCoarse = window.matchMedia?.("(any-pointer: coarse)")?.matches ?? false;
  const noHover = window.matchMedia?.("(hover: none)")?.matches ?? false;
  const ua = navigator.userAgent || "";
  const isMobileOrTabletUA = /Android|Tablet|PlayBook|Silk|iPad|iPhone|iPod|Mobile/i.test(ua);

  // Android tablets, iPads, and coarse-pointer touch screens without a primary mouse hover
  return coarsePointer || isMobileOrTabletUA || (anyCoarse && noHover);
}

/**
 * Safely read a registered client setting.
 * @param {string} key
 * @param {*} fallback
 * @returns {*}
 */
export function getSetting(key, fallback = undefined) {
  try {
    return game.settings.get(MODULE_ID, key);
  } catch {
    return fallback;
  }
}

/**
 * Safely update a registered client setting.
 * @param {string} key
 * @param {*} value
 * @returns {Promise<*>}
 */
export async function setSetting(key, value) {
  try {
    return await game.settings.set(MODULE_ID, key, value);
  } catch (err) {
    console.warn(`${MODULE_ID} | Failed to save setting ${key}:`, err);
    return undefined;
  }
}

/**
 * Register all module settings (all client-scoped so each player/GM configures their own device).
 * @param {(key: string, value: *) => void} onSettingChange
 */
export function registerSettings(onSettingChange) {
  const notify = (key) => (value) => {
    if (typeof onSettingChange === "function") onSettingChange(key, value);
  };

  game.settings.register(MODULE_ID, SETTINGS.ACTIVATION_MODE, {
    name: "TABLET_SUPPORT.Settings.ActivationMode.Name",
    hint: "TABLET_SUPPORT.Settings.ActivationMode.Hint",
    scope: "client",
    config: true,
    type: String,
    choices: {
      auto: "TABLET_SUPPORT.Settings.ActivationMode.Auto",
      always: "TABLET_SUPPORT.Settings.ActivationMode.Always",
      off: "TABLET_SUPPORT.Settings.ActivationMode.Off"
    },
    default: "auto",
    onChange: notify(SETTINGS.ACTIVATION_MODE)
  });

  game.settings.register(MODULE_ID, SETTINGS.PERFORMANCE_BOOST, {
    name: "TABLET_SUPPORT.Settings.PerformanceBoost.Name",
    hint: "TABLET_SUPPORT.Settings.PerformanceBoost.Hint",
    scope: "client",
    config: true,
    type: String,
    choices: {
      off: "TABLET_SUPPORT.Settings.PerformanceBoost.Off",
      balanced: "TABLET_SUPPORT.Settings.PerformanceBoost.Balanced",
      aggressive: "TABLET_SUPPORT.Settings.PerformanceBoost.Aggressive"
    },
    default: "balanced",
    onChange: notify(SETTINGS.PERFORMANCE_BOOST)
  });

  game.settings.register(MODULE_ID, SETTINGS.INPUT_MODE, {
    name: "TABLET_SUPPORT.Settings.InputMode.Name",
    hint: "TABLET_SUPPORT.Settings.InputMode.Hint",
    scope: "client",
    config: true,
    type: String,
    choices: {
      both: "TABLET_SUPPORT.Settings.InputMode.Both",
      trackpad: "TABLET_SUPPORT.Settings.InputMode.Trackpad",
      gestures: "TABLET_SUPPORT.Settings.InputMode.Gestures",
      off: "TABLET_SUPPORT.Settings.InputMode.Off"
    },
    default: "both",
    onChange: notify(SETTINGS.INPUT_MODE)
  });

  game.settings.register(MODULE_ID, SETTINGS.TRACKPAD_SENSITIVITY, {
    name: "TABLET_SUPPORT.Settings.TrackpadSensitivity.Name",
    hint: "TABLET_SUPPORT.Settings.TrackpadSensitivity.Hint",
    scope: "client",
    config: true,
    type: Number,
    range: { min: 0.5, max: 3.5, step: 0.1 },
    default: 1.6,
    onChange: notify(SETTINGS.TRACKPAD_SENSITIVITY)
  });

  game.settings.register(MODULE_ID, SETTINGS.TRACKPAD_POSITION, {
    name: "TABLET_SUPPORT.Settings.TrackpadPosition.Name",
    hint: "TABLET_SUPPORT.Settings.TrackpadPosition.Hint",
    scope: "client",
    config: true,
    type: String,
    choices: {
      "bottom-right": "TABLET_SUPPORT.Settings.TrackpadPosition.BottomRight",
      "bottom-left": "TABLET_SUPPORT.Settings.TrackpadPosition.BottomLeft"
    },
    default: "bottom-right",
    onChange: notify(SETTINGS.TRACKPAD_POSITION)
  });

  game.settings.register(MODULE_ID, SETTINGS.TRACKPAD_SIZE, {
    name: "TABLET_SUPPORT.Settings.TrackpadSize.Name",
    hint: "TABLET_SUPPORT.Settings.TrackpadSize.Hint",
    scope: "client",
    config: true,
    type: String,
    choices: {
      compact: "TABLET_SUPPORT.Settings.TrackpadSize.Compact",
      medium: "TABLET_SUPPORT.Settings.TrackpadSize.Medium",
      large: "TABLET_SUPPORT.Settings.TrackpadSize.Large"
    },
    default: "medium",
    onChange: notify(SETTINGS.TRACKPAD_SIZE)
  });

  game.settings.register(MODULE_ID, SETTINGS.LONG_PRESS_DURATION, {
    name: "TABLET_SUPPORT.Settings.LongPressDuration.Name",
    hint: "TABLET_SUPPORT.Settings.LongPressDuration.Hint",
    scope: "client",
    config: true,
    type: Number,
    range: { min: 250, max: 900, step: 50 },
    default: 450,
    onChange: notify(SETTINGS.LONG_PRESS_DURATION)
  });

  game.settings.register(MODULE_ID, SETTINGS.AUTO_CLAMP_WINDOWS, {
    name: "TABLET_SUPPORT.Settings.AutoClampWindows.Name",
    hint: "TABLET_SUPPORT.Settings.AutoClampWindows.Hint",
    scope: "client",
    config: true,
    type: Boolean,
    default: true,
    onChange: notify(SETTINGS.AUTO_CLAMP_WINDOWS)
  });

  game.settings.register(MODULE_ID, SETTINGS.AUTO_DISMISS_RES_WARNING, {
    name: "TABLET_SUPPORT.Settings.AutoDismissResWarning.Name",
    hint: "TABLET_SUPPORT.Settings.AutoDismissResWarning.Hint",
    scope: "client",
    config: true,
    type: Boolean,
    default: true,
    onChange: notify(SETTINGS.AUTO_DISMISS_RES_WARNING)
  });

  game.settings.register(MODULE_ID, SETTINGS.AUTO_COLLAPSE_SIDEBAR, {
    name: "TABLET_SUPPORT.Settings.AutoCollapseSidebar.Name",
    hint: "TABLET_SUPPORT.Settings.AutoCollapseSidebar.Hint",
    scope: "client",
    config: true,
    type: Boolean,
    default: true,
    onChange: notify(SETTINGS.AUTO_COLLAPSE_SIDEBAR)
  });

  game.settings.register(MODULE_ID, SETTINGS.STICKY_AUTO_RELEASE, {
    name: "TABLET_SUPPORT.Settings.StickyAutoRelease.Name",
    hint: "TABLET_SUPPORT.Settings.StickyAutoRelease.Hint",
    scope: "client",
    config: true,
    type: Boolean,
    default: true,
    onChange: notify(SETTINGS.STICKY_AUTO_RELEASE)
  });

  game.settings.register(MODULE_ID, SETTINGS.TOUCH_TARGET_BOOST, {
    name: "TABLET_SUPPORT.Settings.TouchTargetBoost.Name",
    hint: "TABLET_SUPPORT.Settings.TouchTargetBoost.Hint",
    scope: "client",
    config: true,
    type: Boolean,
    default: true,
    onChange: notify(SETTINGS.TOUCH_TARGET_BOOST)
  });

  // Hidden persistent client UI state
  game.settings.register(MODULE_ID, SETTINGS.DOCK_COLLAPSED, {
    scope: "client",
    config: false,
    type: Boolean,
    default: false
  });

  game.settings.register(MODULE_ID, SETTINGS.TRACKPAD_OPEN, {
    scope: "client",
    config: false,
    type: Boolean,
    default: false
  });

  game.settings.register(MODULE_ID, SETTINGS.DECLUTTER_ACTIVE, {
    scope: "client",
    config: false,
    type: Boolean,
    default: false
  });

  game.settings.register(MODULE_ID, SETTINGS.DOCK_POSITION, {
    scope: "client",
    config: false,
    type: Object,
    default: null
  });

  game.settings.register(MODULE_ID, SETTINGS.TRACKPAD_CUSTOM_POS, {
    scope: "client",
    config: false,
    type: Object,
    default: null
  });

  game.settings.register(MODULE_ID, SETTINGS.PERF_BACKUP, {
    scope: "client",
    config: false,
    type: Object,
    default: null
  });
}
