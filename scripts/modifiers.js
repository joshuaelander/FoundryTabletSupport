import { MODULE_ID, SETTINGS, getSetting } from "./settings.js";

const KEY_DEFS = {
  shift: { key: "Shift", code: "ShiftLeft", prop: "shiftKey" },
  ctrl: { key: "Control", code: "ControlLeft", prop: "ctrlKey" },
  alt: { key: "Alt", code: "AltLeft", prop: "altKey" }
};

/**
 * Sticky keyboard modifier manager for touch/tablet users (Shift, Ctrl, Alt).
 * Supports single-tap "armed" (one-shot) and double-tap "locked" states,
 * synced with Foundry's KeyboardManager.downKeys and DOM pointer/mouse events.
 */
export class StickyModifierManager {
  constructor() {
    /** @type {Record<"shift"|"ctrl"|"alt", "off"|"armed"|"locked">} */
    this.state = {
      shift: "off",
      ctrl: "off",
      alt: "off"
    };
    /** @type {Record<string, number>} */
    this._lastTapTime = {};
    /** @type {Set<Function>} */
    this._listeners = new Set();
    this._active = false;
    this._synthesizingKey = false;
    this._releaseTimer = null;

    this._onCapturePointerOrMouse = this._handleCaptureEvent.bind(this);
    this._onWindowBlur = this._handleWindowBlur.bind(this);
  }

  /**
   * Subscribe to modifier state changes.
   * @param {(state: Record<string, string>) => void} fn
   * @returns {() => void} unsubscribe
   */
  subscribe(fn) {
    this._listeners.add(fn);
    return () => this._listeners.delete(fn);
  }

  _emit() {
    const snapshot = { ...this.state };
    for (const fn of this._listeners) {
      try {
        fn(snapshot);
      } catch (err) {
        console.warn(`${MODULE_ID} | Modifier subscriber error:`, err);
      }
    }
  }

  enable() {
    if (this._active) return;
    this._active = true;
    const captureEvents = ["pointerdown", "pointerup", "mousedown", "mouseup", "click", "dblclick", "contextmenu"];
    for (const evt of captureEvents) {
      window.addEventListener(evt, this._onCapturePointerOrMouse, true);
    }
    window.addEventListener("blur", this._onWindowBlur);
    window.addEventListener("pagehide", this._onWindowBlur);
  }

  disable() {
    if (!this._active) return;
    this._active = false;
    const captureEvents = ["pointerdown", "pointerup", "mousedown", "mouseup", "click", "dblclick", "contextmenu"];
    for (const evt of captureEvents) {
      window.removeEventListener(evt, this._onCapturePointerOrMouse, true);
    }
    window.removeEventListener("blur", this._onWindowBlur);
    window.removeEventListener("pagehide", this._onWindowBlur);
    this.clearAll();
  }

  /**
   * Whether a specific modifier is currently active (armed or locked).
   * @param {"shift"|"ctrl"|"alt"} mod
   * @returns {boolean}
   */
  isActive(mod) {
    return this.state[mod] === "armed" || this.state[mod] === "locked";
  }

  /**
   * Returns DOM MouseEvent / PointerEvent modifier flags.
   * @returns {{ shiftKey: boolean, ctrlKey: boolean, altKey: boolean, metaKey: boolean }}
   */
  getEventFlags() {
    return {
      shiftKey: this.isActive("shift"),
      ctrlKey: this.isActive("ctrl"),
      altKey: this.isActive("alt"),
      metaKey: false
    };
  }

  /**
   * Toggle a modifier via UI tap.
   * Single tap arms (or locks if auto-release is disabled).
   * Double-tap within 420ms promotes to locked.
   * @param {"shift"|"ctrl"|"alt"} mod
   */
  toggle(mod) {
    if (!KEY_DEFS[mod]) return;
    const now = performance.now();
    const prev = this.state[mod];
    const autoRelease = getSetting(SETTINGS.STICKY_AUTO_RELEASE, true);
    const isDoubleTap = (now - (this._lastTapTime[mod] || 0)) < 420;
    this._lastTapTime[mod] = now;

    if (prev === "off") {
      this._setModState(mod, autoRelease ? "armed" : "locked");
    } else if (prev === "armed") {
      if (isDoubleTap) {
        this._setModState(mod, "locked");
      } else {
        this._setModState(mod, "off");
      }
    } else {
      // locked -> off
      this._setModState(mod, "off");
    }
  }

  /**
   * Explicitly set a modifier state.
   * @param {"shift"|"ctrl"|"alt"} mod
   * @param {"off"|"armed"|"locked"} nextState
   */
  _setModState(mod, nextState) {
    const prevActive = this.isActive(mod);
    this.state[mod] = nextState;
    const nextActive = this.isActive(mod);

    if (prevActive !== nextActive) {
      this._syncFoundryKeyboard(mod, nextActive);
    }
    this._emit();
  }

  /**
   * Clear all armed one-shot modifiers after an action completes.
   */
  consumeArmed() {
    if (!getSetting(SETTINGS.STICKY_AUTO_RELEASE, true)) return;
    let changed = false;
    for (const mod of Object.keys(KEY_DEFS)) {
      if (this.state[mod] === "armed") {
        this.state[mod] = "off";
        this._syncFoundryKeyboard(mod, false);
        changed = true;
      }
    }
    if (changed) this._emit();
  }

  /**
   * Schedule one-shot consumption after click/pointerup finishes bubbling.
   */
  scheduleConsumeArmed() {
    if (!getSetting(SETTINGS.STICKY_AUTO_RELEASE, true)) return;
    const hasArmed = Object.values(this.state).some((v) => v === "armed");
    if (!hasArmed) return;
    if (this._releaseTimer) clearTimeout(this._releaseTimer);
    this._releaseTimer = setTimeout(() => {
      this._releaseTimer = null;
      this.consumeArmed();
    }, 80);
  }

  /**
   * Release every active modifier.
   */
  clearAll() {
    if (this._releaseTimer) {
      clearTimeout(this._releaseTimer);
      this._releaseTimer = null;
    }
    let changed = false;
    for (const mod of Object.keys(KEY_DEFS)) {
      if (this.state[mod] !== "off") {
        this.state[mod] = "off";
        this._syncFoundryKeyboard(mod, false);
        changed = true;
      }
    }
    if (changed) this._emit();
  }

  /**
   * Sync sticky modifier state into Foundry's KeyboardManager so both
   * `game.keyboard.isModifierActive(...)` and Alt-highlight work natively.
   * @param {"shift"|"ctrl"|"alt"} mod
   * @param {boolean} pressed
   */
  _syncFoundryKeyboard(mod, pressed) {
    const def = KEY_DEFS[mod];
    if (!def) return;

    if (!this._synthesizingKey) {
      this._synthesizingKey = true;
      try {
        const flags = this.getEventFlags();
        const evt = new KeyboardEvent(pressed ? "keydown" : "keyup", {
          key: def.key,
          code: def.code,
          bubbles: true,
          cancelable: true,
          shiftKey: flags.shiftKey,
          ctrlKey: flags.ctrlKey,
          altKey: flags.altKey
        });
        window.dispatchEvent(evt);
      } catch {
        // Ignore synthetic dispatch failures
      } finally {
        this._synthesizingKey = false;
      }
    }

    try {
      const downKeys = game?.keyboard?.downKeys;
      if (downKeys instanceof Set) {
        if (pressed) downKeys.add(def.code);
        else downKeys.delete(def.code);
      }
    } catch {
      // Ignore if keyboard manager isn't ready yet
    }
  }

  /**
   * Capture-phase event interceptor that patches `shiftKey`/`ctrlKey`/`altKey`
   * onto real touch/mouse events outside our own UI so direct taps honor sticky modifiers.
   * @param {Event} event
   */
  _handleCaptureEvent(event) {
    const target = event.target;
    if (target instanceof Element && target.closest(".fts-ui")) return;

    const flags = this.getEventFlags();
    const anyActive = flags.shiftKey || flags.ctrlKey || flags.altKey;
    if (!anyActive) return;

    for (const def of Object.values(KEY_DEFS)) {
      if (flags[def.prop] && !event[def.prop]) {
        try {
          Object.defineProperty(event, def.prop, {
            get: () => true,
            configurable: true
          });
        } catch {
          // Some browsers restrict redefining on exotic event types
        }
      }
    }

    if (event.type === "click" || event.type === "contextmenu" || event.type === "dblclick") {
      this.scheduleConsumeArmed();
    }
  }

  _handleWindowBlur() {
    this.clearAll();
  }
}
