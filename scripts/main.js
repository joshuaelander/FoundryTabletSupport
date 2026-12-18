import {
  MODULE_ID,
  SETTINGS,
  isTouchTabletDevice,
  getSetting,
  setSetting,
  registerSettings
} from "./settings.js";
import { StickyModifierManager } from "./modifiers.js";
import { CameraAndViewportController } from "./camera.js";
import { TabletHotkeysController } from "./hotkeys.js";
import { VirtualTrackpad } from "./virtual-trackpad.js";
import { CanvasTouchGestures } from "./touch-gestures.js";
import { TabletPartyMenu } from "./party-menu.js";
import { TabletWindowManager } from "./window-manager.js";
import { TabletPerformanceManager } from "./performance.js";
import { TabletDock } from "./tablet-dock.js";
import {
  selectAllPCs,
  targetAllPCs,
  targetHostileTokens,
  clearAllTargets
} from "./tokens.js";

/**
 * Top-level orchestrator for Foundry Tablet Support (Foundry VTT v14).
 */
class TabletSupportController {
  constructor() {
    this.active = false;
    this._refreshQueue = Promise.resolve();
    this.modifiers = new StickyModifierManager();
    this.camera = new CameraAndViewportController();
    this.hotkeys = new TabletHotkeysController(this.modifiers);
    this.trackpad = new VirtualTrackpad(this.modifiers);
    this.gestures = new CanvasTouchGestures(this.modifiers, this.camera);
    this.partyMenu = new TabletPartyMenu(this.camera);
    this.windowManager = new TabletWindowManager();
    this.performance = new TabletPerformanceManager();
    this.dock = new TabletDock({
      modifiers: this.modifiers,
      camera: this.camera,
      hotkeys: this.hotkeys,
      trackpad: this.trackpad,
      gestures: this.gestures,
      partyMenu: this.partyMenu,
      windowManager: this.windowManager,
      performance: this.performance
    });
  }

  /**
   * Compute whether Tablet Mode should currently be enabled for this client.
   * @returns {boolean}
   */
  shouldBeActive() {
    const mode = getSetting(SETTINGS.ACTIVATION_MODE, "auto");
    if (mode === "always") return true;
    if (mode === "off") return false;
    return isTouchTabletDevice();
  }

  /**
   * Synchronize all subsystems with the user's current client settings.
   * Serialized to prevent race conditions when toggling settings rapidly.
   */
  refresh() {
    this._refreshQueue = this._refreshQueue
      .catch(() => {})
      .then(() => this._runRefresh());
    return this._refreshQueue;
  }

  async _runRefresh() {
    const nextActive = this.shouldBeActive();
    if (nextActive && !this.active) {
      await this._activate();
    } else if (!nextActive && this.active) {
      await this._deactivate();
    } else if (this.active) {
      this._applyInputMode();
      this.trackpad.applySettings();
      this.windowManager.applySettings();
      await this.performance.applyCurrentMode();
      this.dock.syncUI();
    } else {
      await this.performance.restoreIfOrphaned();
    }
  }

  async _activate() {
    this.active = true;
    document.body.classList.add("fts-tablet-active");

    this.modifiers.enable();
    this.camera.enable();
    this.windowManager.enable();
    await this.performance.enable();
    this._applyInputMode();
    this.dock.enable();
  }

  async _deactivate() {
    this.active = false;
    document.body.classList.remove("fts-tablet-active");

    this.dock.disable();
    this.trackpad.disable();
    this.gestures.disable();
    this.hotkeys.disable();
    this.modifiers.disable();
    this.camera.disable();
    this.windowManager.disable();
    await this.performance.disable();
    if (this.partyMenu.rendered) {
      this.partyMenu.close();
    }
  }

  _applyInputMode() {
    if (!this.active) return;
    const inputMode = getSetting(SETTINGS.INPUT_MODE, "both");

    const enableTrackpad = inputMode === "both" || inputMode === "trackpad";
    const enableGestures = inputMode === "both" || inputMode === "gestures";

    if (enableTrackpad) {
      this.trackpad.enable();
    } else {
      this.trackpad.disable();
    }

    if (enableGestures) {
      this.gestures.enable();
    } else {
      this.gestures.disable();
    }

    this.dock.syncUI();
  }

  /**
   * Quick toggle between enabled and disabled on this device (persisted per client).
   */
  async toggleTabletMode() {
    const nextMode = this.active ? "off" : "always";
    await setSetting(SETTINGS.ACTIVATION_MODE, nextMode);
    await this.refresh();
    ui.notifications?.info(
      game.i18n.localize(
        this.active
          ? "TABLET_SUPPORT.Notifications.TabletModeEnabled"
          : "TABLET_SUPPORT.Notifications.TabletModeDisabled"
      )
    );
  }

  /**
   * Switch pointer/navigation mode programmatically ("both" | "trackpad" | "gestures" | "off").
   * @param {"both"|"trackpad"|"gestures"|"off"} mode
   */
  async setInputMode(mode) {
    if (!["both", "trackpad", "gestures", "off"].includes(mode)) return;
    await setSetting(SETTINGS.INPUT_MODE, mode);
    await this.refresh();
  }

  /**
   * Switch performance boost mode ("off" | "balanced" | "aggressive").
   * @param {"off"|"balanced"|"aggressive"} mode
   */
  async setPerformanceBoost(mode) {
    if (!["off", "balanced", "aggressive"].includes(mode)) return;
    await setSetting(SETTINGS.PERFORMANCE_BOOST, mode);
    await this.refresh();
  }

  onCanvasReady() {
    if (!this.active) return;
    this.hotkeys.setPingMode(false);
    this.gestures.reattachToBoard();
    this.performance.onCanvasReady();
    this.dock.syncUI();
  }

  onStateHook() {
    if (!this.active) return;
    this.hotkeys.notifyStateChange();
    this.dock.syncUI();
  }

  /**
   * Public API exposed on `game.modules.get("foundry-tablet-support").api`
   * for macros and third-party module integration.
   */
  buildPublicAPI() {
    return {
      isActive: () => this.active,
      toggleTabletMode: () => this.toggleTabletMode(),
      setInputMode: (mode) => this.setInputMode(mode),
      setPerformanceBoost: (mode) => this.setPerformanceBoost(mode),
      cyclePerformanceBoost: () => this.performance.cycleMode(),
      getPerformanceMode: () => this.performance.getEffectiveMode(),
      zoomIn: (factor) => this.camera.zoomIn(factor),
      zoomOut: (factor) => this.camera.zoomOut(factor),
      fitScene: (opts) => this.camera.fitSceneToScreen(opts),
      fitParty: () => this.camera.fitPartyToScreen(),
      centerOnToken: (token) => this.camera.centerOnToken(token),
      toggleFullscreen: () => this.camera.toggleFullscreen(),
      toggleDeclutter: (force) => this.camera.toggleDeclutter(force),
      toggleTrackpad: () => this.trackpad.toggle(),
      toggleSingleFingerPan: (force) => this.gestures.toggleSingleFingerPan(force),
      openPartyMenu: () => this.partyMenu.render({ force: true }),
      togglePartyMenu: () => this.partyMenu.toggle(),
      selectAllPCs: () => selectAllPCs(),
      targetAllPCs: (opts) => targetAllPCs(opts),
      targetHostiles: (opts) => targetHostileTokens(opts),
      clearTargets: () => clearAllTargets(),
      rotateTokens: (deg) => this.hotkeys.rotateControlledTokens(deg),
      toggleRuler: () => this.hotkeys.toggleRulerTool(),
      togglePingMode: (force) => this.hotkeys.setPingMode(force),
      triggerEscape: () => this.hotkeys.triggerEscape(),
      openTokenHUD: () => this.hotkeys.openSelectedTokenHUD(),
      clampAllWindows: (opts) => this.windowManager.clampAllOpenWindows(opts),
      toggleModifier: (mod) => this.modifiers.toggle(mod),
      clearModifiers: () => this.modifiers.clearAll()
    };
  }
}

let controller = null;

/**
 * Universal v14 helper to add our Tablet Mode toggle button into the Token scene controls
 * regardless of whether `controls` / `tools` is an Object, Map, or Array.
 */
Hooks.on("getSceneControlButtons", (controls) => {
  const findControl = (name) => {
    if (Array.isArray(controls)) {
      return controls.find((c) => c?.name === name);
    }
    if (controls instanceof Map) {
      return controls.get(name);
    }
    if (controls && typeof controls === "object") {
      return controls[name] || Object.values(controls).find((c) => c?.name === name);
    }
    return null;
  };

  const tokenControl = findControl("tokens") || findControl("token");
  if (!tokenControl || !tokenControl.tools) return;

  const tool = {
    name: "fts-toggle-tablet-mode",
    title: "TABLET_SUPPORT.SceneControlToggle",
    icon: "fa-solid fa-tablet-screen-button",
    button: true,
    visible: true,
    onChange: () => controller?.toggleTabletMode()
  };

  if (Array.isArray(tokenControl.tools)) {
    const idx = tokenControl.tools.findIndex((t) => t?.name === tool.name);
    if (idx >= 0) tokenControl.tools[idx] = tool;
    else tokenControl.tools.push(tool);
  } else if (tokenControl.tools instanceof Map || typeof tokenControl.tools?.set === "function") {
    tokenControl.tools.set(tool.name, tool);
  } else if (typeof tokenControl.tools === "object") {
    tokenControl.tools[tool.name] = tool;
  }
});

Hooks.once("init", () => {
  registerSettings((key) => {
    if (key === SETTINGS.TRACKPAD_POSITION) {
      setSetting(SETTINGS.TRACKPAD_CUSTOM_POS, null).then(() => controller?.refresh());
      return;
    }
    controller?.refresh();
  });
});

Hooks.once("ready", () => {
  controller = new TabletSupportController();

  const mod = game.modules.get(MODULE_ID);
  if (mod) {
    mod.api = controller.buildPublicAPI();
  }

  controller.refresh();
});

Hooks.on("canvasReady", () => controller?.onCanvasReady());
Hooks.on("controlToken", () => controller?.onStateHook());
Hooks.on("targetToken", () => controller?.onStateHook());
Hooks.on("pauseGame", () => controller?.onStateHook());
Hooks.on("updateCombat", () => controller?.onStateHook());
Hooks.on("deleteCombat", () => controller?.onStateHook());
Hooks.on("renderSceneControls", () => controller?.onStateHook());
