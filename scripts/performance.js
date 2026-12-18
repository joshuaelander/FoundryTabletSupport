import { MODULE_ID, SETTINGS, getSetting, setSetting } from "./settings.js";

/**
 * Client-side performance optimizer for low-end tablets running Foundry VTT v14.
 *
 * Applies immediately at runtime without forcing a page reload:
 *  - Caps PIXI renderer resolution (1.0x Balanced / 0.75x Aggressive) to slash high-DPI GPU fill rate
 *  - Caps PIXI ticker maxFPS (30 FPS Balanced / 20 FPS Aggressive) to prevent thermal throttling
 *  - Disables expensive CSS backdrop-filter blurs, heavy UI shadows, and (Aggressive) decorative transitions
 *  - Hides the canvas weather particle shader layer locally and reduces blur filter pass quality
 *  - Safely adjusts introspected client-scoped Foundry `core.*` performance settings, backing up
 *    original values in client storage and automatically restoring them when disabled
 */
export class TabletPerformanceManager {
  constructor() {
    this._enabled = false;
    this._appliedMode = "off";
    this._listeners = new Set();

    // Runtime PIXI originals captured before first modification
    this._origTickerMaxFPS = null;
    this._origRendererResolution = null;
    this._origWeatherVisible = null;
    /** @type {WeakMap<object, number>} */
    this._origBlurQualities = new WeakMap();
  }

  subscribe(fn) {
    this._listeners.add(fn);
    return () => this._listeners.delete(fn);
  }

  _emit() {
    const state = {
      enabled: this._enabled,
      mode: this.getEffectiveMode()
    };
    for (const fn of this._listeners) {
      try {
        fn(state);
      } catch (err) {
        console.warn(`${MODULE_ID} | Performance listener error:`, err);
      }
    }
  }

  /**
   * Effective active performance mode ("off" | "balanced" | "aggressive").
   * Always returns "off" when Tablet Mode itself is disabled.
   * @returns {"off"|"balanced"|"aggressive"}
   */
  getEffectiveMode() {
    if (!this._enabled) return "off";
    const configured = getSetting(SETTINGS.PERFORMANCE_BOOST, "balanced");
    return ["off", "balanced", "aggressive"].includes(configured) ? configured : "balanced";
  }

  async enable() {
    this._enabled = true;
    await this.applyCurrentMode();
  }

  async disable() {
    this._enabled = false;
    await this._restoreAll();
    this._emit();
  }

  /**
   * If a previous session exited with a performance backup active and Tablet Mode
   * is now disabled on startup, cleanly restore original core client settings.
   */
  async restoreIfOrphaned() {
    if (this._enabled) return;
    const backup = getSetting(SETTINGS.PERF_BACKUP, null);
    if (backup && typeof backup === "object") {
      await this._restoreAll();
    }
  }

  async applyCurrentMode() {
    const mode = this.getEffectiveMode();
    if (mode === "off") {
      await this._restoreAll();
      this._emit();
      return;
    }

    this._appliedMode = mode;
    this._applyBodyClasses(mode);
    this._applyLiveCanvasOptimizations(mode);
    await this._applyCoreSettings(mode);
    this._emit();
  }

  /**
   * Re-apply live PIXI runtime caps whenever Foundry loads or swaps a scene.
   */
  onCanvasReady() {
    const mode = this.getEffectiveMode();
    if (mode === "off") return;
    // Reset per-scene weather original on fresh canvas
    this._origWeatherVisible = null;
    this._applyLiveCanvasOptimizations(mode);
  }

  /**
   * Cycle Performance Boost from the dock: off -> balanced -> aggressive -> off.
   */
  async cycleMode() {
    const order = ["off", "balanced", "aggressive"];
    const current = getSetting(SETTINGS.PERFORMANCE_BOOST, "balanced");
    const next = order[(order.indexOf(current) + 1) % order.length];
    await setSetting(SETTINGS.PERFORMANCE_BOOST, next);

    const labelKey = next === "aggressive"
      ? "TABLET_SUPPORT.Settings.PerformanceBoost.Aggressive"
      : (next === "balanced"
        ? "TABLET_SUPPORT.Settings.PerformanceBoost.Balanced"
        : "TABLET_SUPPORT.Settings.PerformanceBoost.Off");

    ui.notifications?.info(
      game.i18n.format("TABLET_SUPPORT.Notifications.PerfModeChanged", {
        mode: game.i18n.localize(labelKey)
      })
    );
  }

  _applyBodyClasses(mode) {
    document.body.classList.toggle("fts-perf-boost", mode !== "off");
    document.body.classList.toggle("fts-perf-balanced", mode === "balanced");
    document.body.classList.toggle("fts-perf-aggressive", mode === "aggressive");
  }

  /**
   * Apply instant, non-destructive PIXI WebGL optimizations to the live canvas.
   * @param {"balanced"|"aggressive"} mode
   */
  _applyLiveCanvasOptimizations(mode) {
    if (!canvas?.ready) return;

    const targetFPS = mode === "aggressive" ? 20 : 30;
    const targetResCap = mode === "aggressive" ? 0.75 : 1.0;

    // 1. Cap PIXI ticker FPS (without raising a user's own lower FPS cap)
    const ticker = canvas.app?.ticker;
    if (ticker) {
      if (this._origTickerMaxFPS === null) {
        this._origTickerMaxFPS = ticker.maxFPS;
      }
      const baseCap = (this._origTickerMaxFPS && this._origTickerMaxFPS > 0)
        ? this._origTickerMaxFPS
        : Infinity;
      ticker.maxFPS = Math.min(baseCap, targetFPS);
    }

    // 2. Cap PIXI WebGL renderer resolution (massive GPU fill-rate savings on 2x+ DPR tablets)
    const renderer = canvas.app?.renderer;
    if (renderer && typeof renderer.resolution === "number") {
      if (this._origRendererResolution === null) {
        this._origRendererResolution = renderer.resolution;
      }
      const desiredRes = Math.min(this._origRendererResolution, targetResCap);
      if (Math.abs(renderer.resolution - desiredRes) > 0.01) {
        try {
          renderer.resolution = desiredRes;
          canvas.app?.resize?.();
          canvas.app?.render?.();
        } catch (err) {
          console.warn(`${MODULE_ID} | Could not adjust PIXI renderer resolution:`, err);
        }
      }
    }

    // 3. Hide local weather particle shaders (rain/snow/fog)
    if (canvas.weather && typeof canvas.weather.visible === "boolean") {
      if (this._origWeatherVisible === null) {
        this._origWeatherVisible = canvas.weather.visible;
      }
      canvas.weather.visible = false;
    }

    // 4. Lower blur filter sampling passes to minimum (keeps fog-of-war intact while cutting GPU passes)
    if (canvas.blurFilters instanceof Set || Array.isArray(canvas.blurFilters)) {
      for (const filter of canvas.blurFilters) {
        if (!filter || typeof filter.quality !== "number") continue;
        if (!this._origBlurQualities.has(filter)) {
          this._origBlurQualities.set(filter, filter.quality);
        }
        filter.quality = 1;
      }
    }
  }

  _restoreLiveCanvasOptimizations() {
    if (!canvas?.ready) {
      this._origTickerMaxFPS = null;
      this._origRendererResolution = null;
      this._origWeatherVisible = null;
      return;
    }

    if (this._origTickerMaxFPS !== null && canvas.app?.ticker) {
      canvas.app.ticker.maxFPS = this._origTickerMaxFPS;
    }
    this._origTickerMaxFPS = null;

    if (this._origRendererResolution !== null && canvas.app?.renderer) {
      try {
        canvas.app.renderer.resolution = this._origRendererResolution;
        canvas.app?.resize?.();
        canvas.app?.render?.();
      } catch {
        // Ignore resize error during teardown
      }
    }
    this._origRendererResolution = null;

    if (this._origWeatherVisible !== null && canvas.weather) {
      canvas.weather.visible = this._origWeatherVisible;
    }
    this._origWeatherVisible = null;

    if (canvas.blurFilters instanceof Set || Array.isArray(canvas.blurFilters)) {
      for (const filter of canvas.blurFilters) {
        if (filter && this._origBlurQualities.has(filter)) {
          filter.quality = this._origBlurQualities.get(filter);
          this._origBlurQualities.delete(filter);
        }
      }
    }
  }

  /**
   * Build safe desired client-scoped `core.*` overrides for the given profile.
   * Only keys actually registered in this Foundry version are touched.
   * @param {"balanced"|"aggressive"} mode
   * @returns {Record<string, *>}
   */
  _getCoreTargets(mode) {
    const lowPerfEnum = CONST?.CANVAS_PERFORMANCE_MODES?.LOW ?? 0;
    const targets = {
      performanceMode: lowPerfEnum,
      maxFPS: mode === "aggressive" ? 20 : 30,
      pixelRatioResolutionScaling: false,
      softShadows: false,
      noBlur: true
    };

    if (mode === "aggressive") {
      targets.lightAnimation = false;
      targets.visionAnimation = false;
      targets.chatBubblesPan = false;
    }

    return targets;
  }

  /**
   * Safely coerce/validate a value against Foundry's registered setting schema.
   * @param {object} reg
   * @param {*} value
   * @returns {{ valid: boolean, value: * }}
   */
  _validateCoreValue(reg, value) {
    if (!reg || reg.scope !== "client") return { valid: false, value };

    if (reg.choices && typeof reg.choices === "object") {
      if (!(value in reg.choices) && !(String(value) in reg.choices)) {
        return { valid: false, value };
      }
    }

    if (reg.range && typeof value === "number") {
      const min = typeof reg.range.min === "number" ? reg.range.min : value;
      const max = typeof reg.range.max === "number" ? reg.range.max : value;
      value = Math.max(min, Math.min(max, value));
    }

    return { valid: true, value };
  }

  async _applyCoreSettings(mode) {
    const settingsMap = game?.settings?.settings;
    if (!(settingsMap instanceof Map)) return;

    const desired = this._getCoreTargets(mode);
    const existingBackup = getSetting(SETTINGS.PERF_BACKUP, null);
    const backup = (existingBackup && typeof existingBackup === "object")
      ? { ...existingBackup }
      : {};
    let backupDirty = false;

    // Restore any backed-up keys no longer targeted by the current mode
    // (e.g. stepping down from Aggressive -> Balanced restores lightAnimation / visionAnimation)
    for (const [key, origVal] of Object.entries(backup)) {
      if (key in desired) continue;
      const reg = settingsMap.get(`core.${key}`);
      if (!reg || reg.scope !== "client") continue;
      try {
        if (game.settings.get("core", key) !== origVal) {
          await game.settings.set("core", key, origVal);
        }
        delete backup[key];
        backupDirty = true;
      } catch (err) {
        console.warn(`${MODULE_ID} | Could not restore core.${key} when switching perf tier:`, err);
      }
    }

    for (const [key, rawValue] of Object.entries(desired)) {
      const fullKey = `core.${key}`;
      const reg = settingsMap.get(fullKey);
      const check = this._validateCoreValue(reg, rawValue);
      if (!check.valid) continue;

      try {
        const currentVal = game.settings.get("core", key);

        // Save the user's original client value once before we ever change it
        if (!(key in backup)) {
          backup[key] = currentVal;
          backupDirty = true;
        }

        // For maxFPS, compare against the user's backed-up original cap (not our own previous tier)
        let targetVal = check.value;
        if (key === "maxFPS" && typeof backup.maxFPS === "number" && backup.maxFPS > 0) {
          targetVal = Math.min(backup.maxFPS, check.value);
        }
        if (currentVal !== targetVal) {
          await game.settings.set("core", key, targetVal);
        }
      } catch (err) {
        console.warn(`${MODULE_ID} | Skipping core.${key} performance override:`, err);
      }
    }

    if (backupDirty) {
      await setSetting(SETTINGS.PERF_BACKUP, backup);
    }
  }

  async _restoreAll() {
    this._appliedMode = "off";
    this._applyBodyClasses("off");
    this._restoreLiveCanvasOptimizations();

    const backup = getSetting(SETTINGS.PERF_BACKUP, null);
    if (!backup || typeof backup !== "object") return;

    const settingsMap = game?.settings?.settings;
    if (settingsMap instanceof Map) {
      for (const [key, origVal] of Object.entries(backup)) {
        const reg = settingsMap.get(`core.${key}`);
        if (!reg || reg.scope !== "client") continue;
        try {
          const currentVal = game.settings.get("core", key);
          if (currentVal !== origVal) {
            await game.settings.set("core", key, origVal);
          }
        } catch (err) {
          console.warn(`${MODULE_ID} | Could not restore core.${key}:`, err);
        }
      }
    }

    await setSetting(SETTINGS.PERF_BACKUP, null);
  }
}
