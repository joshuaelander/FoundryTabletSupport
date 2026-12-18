import { MODULE_ID } from "./settings.js";
import { getPrimaryToken } from "./tokens.js";

/**
 * Tablet Quick Hotkeys & Actions:
 * Esc (close topmost window / deselect), Ruler toggle, Map Ping mode,
 * Token rotation, Token HUD toggle, GM Pause, and Combat End Turn.
 */
export class TabletHotkeysController {
  /**
   * @param {import("./modifiers.js").StickyModifierManager} modifiers
   */
  constructor(modifiers) {
    this.modifiers = modifiers;
    this._pingModeActive = false;
    this._listeners = new Set();

    this._onBoardPointerDown = this._handlePingTap.bind(this);
  }

  subscribe(fn) {
    this._listeners.add(fn);
    return () => this._listeners.delete(fn);
  }

  _emit() {
    const snapshot = {
      pingActive: this._pingModeActive,
      rulerActive: this.isRulerActive(),
      isPaused: Boolean(game?.paused),
      isMyTurn: this.isMyCombatTurn()
    };
    for (const fn of this._listeners) {
      try {
        fn(snapshot);
      } catch (err) {
        console.warn(`${MODULE_ID} | Hotkey subscriber error:`, err);
      }
    }
  }

  notifyStateChange() {
    this._emit();
  }

  disable() {
    this.setPingMode(false);
  }

  /**
   * Check whether Foundry's Ruler tool is currently active.
   * Uses v14 `ui.controls.control?.name` / `ui.controls.tool?.name` with fallbacks.
   * @returns {boolean}
   */
  isRulerActive() {
    const tool = ui.controls?.tool?.name ?? game.activeTool;
    return tool === "ruler";
  }

  /**
   * Check whether it is currently the user's turn in an active combat encounter.
   * @returns {boolean}
   */
  isMyCombatTurn() {
    const combat = game.combat;
    if (!combat?.started || !combat.combatant) return false;
    if (game.user?.isGM) return true;
    return Boolean(combat.combatant.isOwner);
  }

  /**
   * Simulate pressing Escape:
   * 1) Cancel Ping mode if armed
   * 2) Close highest z-index open window (ApplicationV2 or legacy Application)
   * 3) Close Token HUD if open
   * 4) Release controlled tokens / return to select tool
   */
  async triggerEscape() {
    if (this._pingModeActive) {
      this.setPingMode(false);
      return;
    }

    // 1. Find highest z-index closable window across ApplicationV2 & legacy ui.windows
    const ignoredIds = new Set([
      "sidebar", "navigation", "controls", "hotbar", "players",
      "notifications", "camera-views", "pause", "loading", "fps",
      "ui-top", "ui-left", "ui-bottom", "ui-right", "menu"
    ]);

    const candidates = [];

    // Foundry v13/v14 ApplicationV2 instances Map
    const appV2Instances = foundry?.applications?.instances;
    if (appV2Instances instanceof Map) {
      for (const app of appV2Instances.values()) {
        if (!app?.rendered || !app?.element) continue;
        if (ignoredIds.has(app.id)) continue;
        if (app.options?.window?.frame === false) continue;
        const z = Number(window.getComputedStyle(app.element).zIndex) || 0;
        candidates.push({ app, z });
      }
    }

    // Legacy Application instances
    if (ui?.windows && typeof ui.windows === "object") {
      for (const app of Object.values(ui.windows)) {
        if (!app?.rendered) continue;
        if (ignoredIds.has(app.id)) continue;
        const el = app.element instanceof HTMLElement ? app.element : app.element?.[0];
        if (!el) continue;
        const z = Number(window.getComputedStyle(el).zIndex) || 0;
        if (!candidates.some((c) => c.app === app)) {
          candidates.push({ app, z });
        }
      }
    }

    if (candidates.length > 0) {
      candidates.sort((a, b) => b.z - a.z);
      try {
        await candidates[0].app.close();
        return;
      } catch (err) {
        console.warn(`${MODULE_ID} | Failed closing topmost window on Esc:`, err);
      }
    }

    // 2. Close Token HUD if active
    if (canvas?.tokens?.hud?.rendered) {
      canvas.tokens.hud.clear?.();
      return;
    }

    // 3. Release controlled tokens or cancel ruler
    if (canvas?.ready) {
      if (this.isRulerActive()) {
        await this.toggleRulerTool();
        return;
      }
      if (canvas.tokens?.controlled?.length > 0) {
        canvas.tokens.releaseAll();
        return;
      }
    }

    // 4. Fallback: clear sticky modifiers
    this.modifiers?.clearAll();
  }

  /**
   * Toggle Foundry's built-in Ruler measurement tool on/off.
   */
  async toggleRulerTool() {
    if (!ui?.controls) return;
    const active = this.isRulerActive();
    const targetTool = active ? "select" : "ruler";

    try {
      if (typeof ui.controls.activate === "function") {
        // v14 uses control: "tokens", older layers used "token"
        const controls = ui.controls.controls;
        const controlName = (controls && ("tokens" in controls || controls instanceof Map && controls.has("tokens")))
          ? "tokens"
          : "token";
        await ui.controls.activate({ control: controlName, tool: targetTool });
      } else if (typeof ui.controls.initialize === "function") {
        ui.controls.initialize({ control: "token", tool: targetTool });
      }
    } catch (err) {
      console.warn(`${MODULE_ID} | Failed toggling ruler tool:`, err);
    }
    this._emit();
  }

  /**
   * Toggle one-shot Map Ping mode. Next tap on the canvas fires `canvas.ping(...)`.
   * Holding Sticky Shift as GM triggers a pull-ping!
   * @param {boolean} [force]
   */
  setPingMode(force = undefined) {
    const next = typeof force === "boolean" ? force : !this._pingModeActive;
    if (next === this._pingModeActive) return;

    this._pingModeActive = next;
    const board = document.getElementById("board");

    if (next) {
      document.body.classList.add("fts-ping-mode");
      if (board) {
        board.addEventListener("pointerdown", this._onBoardPointerDown, true);
      }
      ui.notifications?.info(game.i18n.localize("TABLET_SUPPORT.Notifications.PingPrompt"));
    } else {
      document.body.classList.remove("fts-ping-mode");
      if (board) {
        board.removeEventListener("pointerdown", this._onBoardPointerDown, true);
      }
    }
    this._emit();
  }

  /**
   * Handle the canvas tap while Ping Mode is active.
   * @param {PointerEvent} event
   */
  async _handlePingTap(event) {
    if (!this._pingModeActive) return;
    event.preventDefault();
    event.stopPropagation();

    const coords = this._clientToWorld(event.clientX, event.clientY);
    const pull = Boolean(game.user?.isGM && (event.shiftKey || this.modifiers?.isActive("shift")));
    this.setPingMode(false);
    this.modifiers?.consumeArmed();

    if (coords && canvas?.ready && typeof canvas.ping === "function") {
      try {
        await canvas.ping(coords, { pull });
      } catch (err) {
        console.warn(`${MODULE_ID} | canvas.ping failed:`, err);
      }
    }
  }

  /**
   * Convert client viewport coordinates to Foundry canvas world coordinates.
   * @param {number} clientX
   * @param {number} clientY
   * @returns {{ x: number, y: number } | null}
   */
  _clientToWorld(clientX, clientY) {
    if (!canvas?.ready) return null;
    try {
      if (typeof canvas.canvasCoordinatesFromClient === "function") {
        return canvas.canvasCoordinatesFromClient({ x: clientX, y: clientY });
      }
      const board = document.getElementById("board");
      const rect = board?.getBoundingClientRect() ?? { left: 0, top: 0 };
      const local = canvas.stage.worldTransform.applyInverse({
        x: clientX - rect.left,
        y: clientY - rect.top
      });
      return { x: local.x, y: local.y };
    } catch {
      return null;
    }
  }

  /**
   * Rotate currently controlled tokens by `deltaDegrees` (auto-uses 60° on hex grids if 45° is passed).
   * @param {number} deltaDegrees
   */
  async rotateControlledTokens(deltaDegrees = 45) {
    if (!canvas?.ready || !canvas.tokens) return;
    let controlled = canvas.tokens.controlled;

    if (!controlled || controlled.length === 0) {
      const primary = getPrimaryToken();
      if (primary && primary.isOwner) {
        primary.control({ releaseOthers: true });
        controlled = canvas.tokens.controlled;
      }
    }

    if (!controlled || controlled.length === 0) {
      ui.notifications?.warn(game.i18n.localize("TABLET_SUPPORT.Notifications.NoTokenControlled"));
      return;
    }

    // Use 60° increments on hex grids when standard 45° button is pressed
    let step = deltaDegrees;
    const isHex = Boolean(canvas.grid?.isHexagonal);
    if (isHex && Math.abs(deltaDegrees) === 45) {
      step = Math.sign(deltaDegrees) * 60;
    }

    try {
      if (typeof canvas.tokens.rotateMany === "function") {
        await canvas.tokens.rotateMany({ angle: step, snap: Math.abs(step) });
        return;
      }
    } catch {
      // Fall back to direct document updates
    }

    const updates = controlled.map((token) => {
      const current = Number(token.document.rotation) || 0;
      const snapped = (Math.round((current + step) / Math.abs(step)) * Math.abs(step) + 360) % 360;
      return { _id: token.id, rotation: snapped };
    });

    if (updates.length > 0) {
      await canvas.scene?.updateEmbeddedDocuments("Token", updates);
    }
  }

  /**
   * Open or close the Token HUD for the currently controlled (or primary owned) token.
   */
  openSelectedTokenHUD() {
    if (!canvas?.ready || !canvas.tokens?.hud) return;
    const token = canvas.tokens.controlled?.[0] || getPrimaryToken();
    if (!token) {
      ui.notifications?.warn(game.i18n.localize("TABLET_SUPPORT.Notifications.NoTokenControlled"));
      return;
    }

    const hud = canvas.tokens.hud;
    if (hud.rendered && hud.object?.id === token.id) {
      hud.clear();
    } else {
      if (!token.controlled && token.isOwner) {
        token.control({ releaseOthers: true });
      }
      hud.bind(token);
    }
  }

  /**
   * Toggle Foundry pause state (GM only).
   */
  togglePause() {
    if (!game.user?.isGM) return;
    game.togglePause(!game.paused, { broadcast: true });
    this._emit();
  }

  /**
   * Advance the combat turn if it's currently the user's turn (or GM).
   */
  async endCombatTurn() {
    if (!this.isMyCombatTurn()) {
      ui.notifications?.warn(game.i18n.localize("TABLET_SUPPORT.Notifications.NotYourTurn"));
      return;
    }
    try {
      await game.combat.nextTurn();
    } catch (err) {
      console.warn(`${MODULE_ID} | Failed to end turn:`, err);
    }
    this._emit();
  }
}
