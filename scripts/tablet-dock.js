import { MODULE_ID, SETTINGS, getSetting, setSetting } from "./settings.js";

/**
 * Adaptive floating Tablet Dock (works for both GMs and Players).
 * Provides one-tap access to Fullscreen, Fit Scene, Zoom +/-, PCs & Targeting Menu,
 * Virtual Trackpad toggle, UI Declutter, Sticky Modifiers (Shift/Ctrl/Alt),
 * and Quick Hotkeys (Esc, Ruler, Ping, Rotate, Token HUD, Fit Party, Fit Windows, Pause, End Turn).
 */
export class TabletDock {
  /**
   * @param {object} deps
   * @param {import("./modifiers.js").StickyModifierManager} deps.modifiers
   * @param {import("./camera.js").CameraAndViewportController} deps.camera
   * @param {import("./hotkeys.js").TabletHotkeysController} deps.hotkeys
   * @param {import("./virtual-trackpad.js").VirtualTrackpad} deps.trackpad
   * @param {import("./touch-gestures.js").CanvasTouchGestures} deps.gestures
   * @param {import("./party-menu.js").TabletPartyMenu} deps.partyMenu
   * @param {import("./window-manager.js").TabletWindowManager} deps.windowManager
   * @param {import("./performance.js").TabletPerformanceManager} deps.performance
   */
  constructor(deps) {
    this.modifiers = deps.modifiers;
    this.camera = deps.camera;
    this.hotkeys = deps.hotkeys;
    this.trackpad = deps.trackpad;
    this.gestures = deps.gestures;
    this.partyMenu = deps.partyMenu;
    this.windowManager = deps.windowManager;
    this.performance = deps.performance;

    this._enabled = false;
    this._collapsed = false;
    this._drawerOpen = false;
    this._rootEl = null;
    this._dragState = null;
    this._unsubs = [];

    this._onResize = () => this._clampToViewport();
  }

  enable() {
    if (this._enabled) {
      this.syncUI();
      return;
    }
    this._enabled = true;
    this._collapsed = Boolean(getSetting(SETTINGS.DOCK_COLLAPSED, false));
    this._buildDOM();
    this._restorePosition();
    this._bindEvents();

    this._unsubs = [
      this.modifiers.subscribe(() => this.syncUI()),
      this.camera.subscribe(() => this.syncUI()),
      this.hotkeys.subscribe(() => this.syncUI()),
      this.trackpad.subscribe(() => this.syncUI()),
      this.gestures.subscribe(() => this.syncUI()),
      this.performance.subscribe(() => this.syncUI())
    ];

    window.addEventListener("resize", this._onResize);
    window.visualViewport?.addEventListener("resize", this._onResize);
    this.syncUI();
  }

  disable() {
    if (!this._enabled) return;
    this._enabled = false;

    for (const unsub of this._unsubs) {
      try {
        unsub();
      } catch {
        // Ignore teardown errors
      }
    }
    this._unsubs = [];

    window.removeEventListener("resize", this._onResize);
    window.visualViewport?.removeEventListener("resize", this._onResize);

    this._rootEl?.remove();
    this._rootEl = null;
  }

  _t(key) {
    return game.i18n.localize(key);
  }

  _buildDOM() {
    if (this._rootEl) return;

    const isGM = Boolean(game.user?.isGM);
    const root = document.createElement("aside");
    root.id = "fts-tablet-dock";
    root.className = "fts-ui fts-tablet-dock";
    root.setAttribute("aria-label", this._t("TABLET_SUPPORT.Title"));

    root.innerHTML = `
      <div class="fts-dock-drawer" data-fts-drawer>
        <div class="fts-drawer-group fts-mod-group">
          <button type="button" class="fts-dock-btn fts-mod-btn" data-dock-action="mod-shift" title="${this._t("TABLET_SUPPORT.Modifiers.ShiftHint")}">
            <span class="fts-mod-label">${this._t("TABLET_SUPPORT.Modifiers.Shift")}</span>
            <span class="fts-mod-dot"></span>
          </button>
          <button type="button" class="fts-dock-btn fts-mod-btn" data-dock-action="mod-ctrl" title="${this._t("TABLET_SUPPORT.Modifiers.CtrlHint")}">
            <span class="fts-mod-label">${this._t("TABLET_SUPPORT.Modifiers.Ctrl")}</span>
            <span class="fts-mod-dot"></span>
          </button>
          <button type="button" class="fts-dock-btn fts-mod-btn" data-dock-action="mod-alt" title="${this._t("TABLET_SUPPORT.Modifiers.AltHint")}">
            <span class="fts-mod-label">${this._t("TABLET_SUPPORT.Modifiers.Alt")}</span>
            <span class="fts-mod-dot"></span>
          </button>
        </div>

        <div class="fts-drawer-sep"></div>

        <div class="fts-drawer-group fts-hotkey-group">
          <button type="button" class="fts-dock-btn" data-dock-action="esc" title="${this._t("TABLET_SUPPORT.Dock.Esc")}">
            <i class="fa-solid fa-xmark"></i>
            <span>${this._t("TABLET_SUPPORT.Dock.Esc")}</span>
          </button>
          <button type="button" class="fts-dock-btn" data-dock-action="ruler" title="${this._t("TABLET_SUPPORT.Dock.Ruler")}">
            <i class="fa-solid fa-ruler"></i>
            <span>${this._t("TABLET_SUPPORT.Dock.Ruler")}</span>
          </button>
          <button type="button" class="fts-dock-btn" data-dock-action="ping" title="${this._t("TABLET_SUPPORT.Dock.Ping")}">
            <i class="fa-solid fa-bullseye"></i>
            <span>${this._t("TABLET_SUPPORT.Dock.Ping")}</span>
          </button>
          <button type="button" class="fts-dock-btn" data-dock-action="rotate-ccw" title="${this._t("TABLET_SUPPORT.Dock.RotateCCW")}">
            <i class="fa-solid fa-rotate-left"></i>
          </button>
          <button type="button" class="fts-dock-btn" data-dock-action="rotate-cw" title="${this._t("TABLET_SUPPORT.Dock.RotateCW")}">
            <i class="fa-solid fa-rotate-right"></i>
          </button>
          <button type="button" class="fts-dock-btn" data-dock-action="token-hud" title="${this._t("TABLET_SUPPORT.Dock.TokenHUD")}">
            <i class="fa-solid fa-circle-dot"></i>
            <span>${this._t("TABLET_SUPPORT.Dock.TokenHUD")}</span>
          </button>
          <button type="button" class="fts-dock-btn" data-dock-action="pan-mode" title="${this._t("TABLET_SUPPORT.Dock.PanMode")}">
            <i class="fa-solid fa-hand"></i>
            <span>${this._t("TABLET_SUPPORT.Dock.PanMode")}</span>
          </button>
          <button type="button" class="fts-dock-btn" data-dock-action="fit-party" title="${this._t("TABLET_SUPPORT.Dock.FitParty")}">
            <i class="fa-solid fa-users-viewfinder"></i>
            <span>${this._t("TABLET_SUPPORT.Dock.FitParty")}</span>
          </button>
          <button type="button" class="fts-dock-btn" data-dock-action="fit-windows" title="${this._t("TABLET_SUPPORT.Dock.FitWindows")}">
            <i class="fa-solid fa-window-restore"></i>
            <span>${this._t("TABLET_SUPPORT.Dock.FitWindows")}</span>
          </button>
          <button type="button" class="fts-dock-btn" data-dock-action="perf-boost" title="${this._t("TABLET_SUPPORT.Dock.PerfBoost")}">
            <i class="fa-solid fa-gauge-high"></i>
            <span data-fts-perf-label>${this._t("TABLET_SUPPORT.Dock.PerfBoost")}</span>
          </button>
          ${isGM ? `
          <button type="button" class="fts-dock-btn" data-dock-action="pause" title="${this._t("TABLET_SUPPORT.Dock.Pause")}">
            <i class="fa-solid fa-pause"></i>
            <span>${this._t("TABLET_SUPPORT.Dock.Pause")}</span>
          </button>` : ""}
          <button type="button" class="fts-dock-btn fts-end-turn-btn" data-dock-action="end-turn" title="${this._t("TABLET_SUPPORT.Dock.EndTurn")}">
            <i class="fa-solid fa-forward-step"></i>
            <span>${this._t("TABLET_SUPPORT.Dock.EndTurn")}</span>
          </button>
          <button type="button" class="fts-dock-btn" data-dock-action="settings" title="${this._t("TABLET_SUPPORT.Dock.Settings")}">
            <i class="fa-solid fa-gear"></i>
          </button>
        </div>
      </div>

      <div class="fts-dock-bar">
        <button type="button" class="fts-dock-pill-expand" data-dock-action="expand" title="${this._t("TABLET_SUPPORT.Dock.Expand")}">
          <i class="fa-solid fa-tablet-screen-button"></i>
        </button>

        <div class="fts-dock-grip" data-fts-grip title="${this._t("TABLET_SUPPORT.Dock.DragHandle")}">
          <i class="fa-solid fa-grip-vertical"></i>
        </div>

        <button type="button" class="fts-dock-btn" data-dock-action="fullscreen" title="${this._t("TABLET_SUPPORT.Dock.Fullscreen")}">
          <i class="fa-solid fa-expand"></i>
        </button>

        <button type="button" class="fts-dock-btn" data-dock-action="fit-scene" title="${this._t("TABLET_SUPPORT.Dock.FitScene")}">
          <i class="fa-solid fa-map"></i>
          <span class="fts-btn-text">${this._t("TABLET_SUPPORT.Dock.FitScene")}</span>
        </button>

        <div class="fts-dock-zoom-pair">
          <button type="button" class="fts-dock-btn" data-dock-action="zoom-out" title="${this._t("TABLET_SUPPORT.Dock.ZoomOut")}">
            <i class="fa-solid fa-magnifying-glass-minus"></i>
          </button>
          <button type="button" class="fts-dock-btn" data-dock-action="zoom-in" title="${this._t("TABLET_SUPPORT.Dock.ZoomIn")}">
            <i class="fa-solid fa-magnifying-glass-plus"></i>
          </button>
        </div>

        <button type="button" class="fts-dock-btn fts-party-btn" data-dock-action="party-menu" title="${this._t("TABLET_SUPPORT.Dock.PartyMenu")}">
          <i class="fa-solid fa-users"></i>
          <span class="fts-btn-text">${this._t("TABLET_SUPPORT.Dock.PartyMenu")}</span>
          <span class="fts-dock-badge" data-fts-party-badge></span>
        </button>

        <button type="button" class="fts-dock-btn" data-dock-action="trackpad" title="${this._t("TABLET_SUPPORT.Dock.Trackpad")}">
          <i class="fa-solid fa-computer-mouse"></i>
          <span class="fts-btn-text">${this._t("TABLET_SUPPORT.Dock.Trackpad")}</span>
        </button>

        <button type="button" class="fts-dock-btn" data-dock-action="declutter" title="${this._t("TABLET_SUPPORT.Dock.Declutter")}">
          <i class="fa-solid fa-eye-slash"></i>
        </button>

        <button type="button" class="fts-dock-btn" data-dock-action="more" title="${this._t("TABLET_SUPPORT.Dock.More")}">
          <i class="fa-solid fa-sliders"></i>
          <span class="fts-active-indicator" data-fts-more-dot></span>
        </button>

        <button type="button" class="fts-dock-btn fts-collapse-btn" data-dock-action="collapse" title="${this._t("TABLET_SUPPORT.Dock.Collapse")}">
          <i class="fa-solid fa-chevron-down"></i>
        </button>
      </div>
    `;

    document.body.appendChild(root);
    this._rootEl = root;
  }

  _bindEvents() {
    const root = this._rootEl;
    if (!root) return;

    root.addEventListener("contextmenu", (e) => e.preventDefault());

    // Action routing scoped strictly inside our dock
    root.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-dock-action]");
      if (!btn || !root.contains(btn)) return;
      e.preventDefault();
      e.stopPropagation();
      this._handleAction(btn.dataset.dockAction);
    });

    // Drag handle to move dock (double-tap snaps back to default bottom-center on touch & mouse)
    let lastGripTapTime = 0;
    const grip = root.querySelector("[data-fts-grip]");
    grip?.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      grip.setPointerCapture?.(e.pointerId);
      const rect = root.getBoundingClientRect();
      this._dragState = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        offsetX: e.clientX - rect.left,
        offsetY: e.clientY - rect.top,
        moved: false
      };
    });
    grip?.addEventListener("pointermove", (e) => {
      if (!this._dragState || e.pointerId !== this._dragState.pointerId) return;
      e.preventDefault();
      if (!this._dragState.moved && Math.hypot(e.clientX - this._dragState.startX, e.clientY - this._dragState.startY) > 6) {
        this._dragState.moved = true;
        const rect = root.getBoundingClientRect();
        root.classList.add("is-custom-pos");
        root.style.left = `${Math.round(rect.left)}px`;
        root.style.top = `${Math.round(rect.top)}px`;
        root.style.bottom = "auto";
        root.style.transform = "none";
      }
      if (!this._dragState.moved) return;
      root.style.left = `${Math.round(e.clientX - this._dragState.offsetX)}px`;
      root.style.top = `${Math.round(e.clientY - this._dragState.offsetY)}px`;
      this._clampToViewport();
    });
    const finishDrag = (e) => {
      if (!this._dragState || e.pointerId !== this._dragState.pointerId) return;
      const drag = this._dragState;
      this._dragState = null;
      if (!drag.moved) {
        const now = performance.now();
        if ((now - lastGripTapTime) < 380) {
          lastGripTapTime = 0;
          setSetting(SETTINGS.DOCK_POSITION, null);
          root.classList.remove("is-custom-pos");
          root.style.left = "";
          root.style.top = "";
          root.style.bottom = "";
          root.style.transform = "";
        } else {
          lastGripTapTime = now;
        }
        return;
      }
      const rect = root.getBoundingClientRect();
      setSetting(SETTINGS.DOCK_POSITION, {
        left: Math.round(rect.left),
        top: Math.round(rect.top)
      });
    };
    grip?.addEventListener("pointerup", finishDrag);
    grip?.addEventListener("pointercancel", finishDrag);
  }

  _restorePosition() {
    if (!this._rootEl) return;
    const saved = getSetting(SETTINGS.DOCK_POSITION, null);
    if (saved && typeof saved.left === "number" && typeof saved.top === "number") {
      this._rootEl.classList.add("is-custom-pos");
      this._rootEl.style.left = `${saved.left}px`;
      this._rootEl.style.top = `${saved.top}px`;
      this._rootEl.style.bottom = "auto";
      this._rootEl.style.transform = "none";
      this._clampToViewport();
    }
  }

  _clampToViewport() {
    if (!this._rootEl || !this._rootEl.classList.contains("is-custom-pos")) return;
    const vw = window.innerWidth || 1024;
    const vh = window.innerHeight || 768;
    const rect = this._rootEl.getBoundingClientRect();
    const maxLeft = Math.max(8, vw - rect.width - 8);
    const maxTop = Math.max(8, vh - rect.height - 8);
    this._rootEl.style.left = `${Math.round(Math.max(8, Math.min(maxLeft, rect.left)))}px`;
    this._rootEl.style.top = `${Math.round(Math.max(8, Math.min(maxTop, rect.top)))}px`;
  }

  _handleAction(action) {
    switch (action) {
      case "expand":
        this._collapsed = false;
        setSetting(SETTINGS.DOCK_COLLAPSED, false);
        this.syncUI();
        break;
      case "collapse":
        this._collapsed = true;
        this._drawerOpen = false;
        setSetting(SETTINGS.DOCK_COLLAPSED, true);
        this.syncUI();
        break;
      case "fullscreen":
        this.camera.toggleFullscreen();
        break;
      case "fit-scene":
        this.camera.fitSceneToScreen();
        break;
      case "fit-party":
        this.camera.fitPartyToScreen();
        break;
      case "zoom-in":
        this.camera.zoomIn();
        break;
      case "zoom-out":
        this.camera.zoomOut();
        break;
      case "party-menu":
        this.partyMenu.toggle();
        break;
      case "trackpad":
        this.trackpad.toggle();
        break;
      case "declutter":
        this.camera.toggleDeclutter();
        break;
      case "more":
        this._drawerOpen = !this._drawerOpen;
        this.syncUI();
        break;
      case "mod-shift":
        this.modifiers.toggle("shift");
        break;
      case "mod-ctrl":
        this.modifiers.toggle("ctrl");
        break;
      case "mod-alt":
        this.modifiers.toggle("alt");
        break;
      case "esc":
        this.hotkeys.triggerEscape();
        break;
      case "ruler":
        this.hotkeys.toggleRulerTool();
        break;
      case "ping":
        this.hotkeys.setPingMode();
        break;
      case "rotate-ccw":
        this.hotkeys.rotateControlledTokens(-45);
        break;
      case "rotate-cw":
        this.hotkeys.rotateControlledTokens(45);
        break;
      case "token-hud":
        this.hotkeys.openSelectedTokenHUD();
        break;
      case "pan-mode":
        this.gestures.toggleSingleFingerPan();
        break;
      case "fit-windows":
        this.windowManager.clampAllOpenWindows({ notify: true });
        break;
      case "perf-boost":
        this.performance.cycleMode();
        break;
      case "pause":
        this.hotkeys.togglePause();
        break;
      case "end-turn":
        this.hotkeys.endCombatTurn();
        break;
      case "settings":
        this._openModuleSettings();
        break;
    }
  }

  _openModuleSettings() {
    try {
      if (game.settings?.sheet) {
        game.settings.sheet.render(true);
      } else if (foundry?.applications?.settings?.SettingsConfig) {
        new foundry.applications.settings.SettingsConfig().render({ force: true });
      }
    } catch (err) {
      console.warn(`${MODULE_ID} | Could not open settings sheet:`, err);
    }
  }

  /**
   * Synchronize every visual active state, badge count, and visibility flag on the dock.
   */
  syncUI() {
    const root = this._rootEl;
    if (!root) return;

    root.classList.toggle("is-collapsed", this._collapsed);
    root.classList.toggle("is-drawer-open", !this._collapsed && this._drawerOpen);

    // Fullscreen icon & state
    const fsBtn = root.querySelector("[data-dock-action='fullscreen']");
    const isFS = this.camera.isFullscreen();
    if (fsBtn) {
      fsBtn.classList.toggle("is-active", isFS);
      fsBtn.title = this._t(isFS ? "TABLET_SUPPORT.Dock.ExitFullscreen" : "TABLET_SUPPORT.Dock.Fullscreen");
      const icon = fsBtn.querySelector("i");
      if (icon) icon.className = isFS ? "fa-solid fa-compress" : "fa-solid fa-expand";
    }

    // Declutter state
    const declutterBtn = root.querySelector("[data-dock-action='declutter']");
    declutterBtn?.classList.toggle("is-active", this.camera.isDeclutterActive());

    // Trackpad button visibility & state
    const tpBtn = root.querySelector("[data-dock-action='trackpad']");
    if (tpBtn) {
      tpBtn.hidden = !this.trackpad.isEnabled();
      tpBtn.classList.toggle("is-active", this.trackpad.isOpen());
    }

    // 1-Finger Pan button visibility & state (only shown when Direct Touch Gestures are enabled)
    const panBtn = root.querySelector("[data-dock-action='pan-mode']");
    if (panBtn) {
      panBtn.hidden = !this.gestures.isEnabled();
      panBtn.classList.toggle("is-active", this.gestures.isSingleFingerPanActive());
    }

    // Sticky Modifiers
    const modMap = {
      shift: root.querySelector("[data-dock-action='mod-shift']"),
      ctrl: root.querySelector("[data-dock-action='mod-ctrl']"),
      alt: root.querySelector("[data-dock-action='mod-alt']")
    };
    let anyModActive = false;
    for (const [mod, btn] of Object.entries(modMap)) {
      if (!btn) continue;
      const st = this.modifiers.state[mod];
      btn.classList.toggle("is-armed", st === "armed");
      btn.classList.toggle("is-locked", st === "locked");
      if (st !== "off") anyModActive = true;
    }

    // Hotkey live states
    const rulerActive = this.hotkeys.isRulerActive();
    const pingActive = document.body.classList.contains("fts-ping-mode");
    const isPaused = Boolean(game?.paused);
    const isMyTurn = this.hotkeys.isMyCombatTurn();

    root.querySelector("[data-dock-action='ruler']")?.classList.toggle("is-active", rulerActive);
    root.querySelector("[data-dock-action='ping']")?.classList.toggle("is-active", pingActive);
    root.querySelector("[data-dock-action='pause']")?.classList.toggle("is-warn", isPaused);

    const endTurnBtn = root.querySelector("[data-dock-action='end-turn']");
    if (endTurnBtn) {
      endTurnBtn.hidden = !game.combat?.started;
      endTurnBtn.classList.toggle("is-turn-highlight", isMyTurn);
    }

    // Performance Boost button live label & state
    const perfBtn = root.querySelector("[data-dock-action='perf-boost']");
    const perfLabel = root.querySelector("[data-fts-perf-label]");
    const perfMode = this.performance?.getEffectiveMode?.() || "off";
    if (perfBtn) {
      perfBtn.classList.toggle("is-active", perfMode === "balanced");
      perfBtn.classList.toggle("is-perf-max", perfMode === "aggressive");
    }
    if (perfLabel) {
      const labelKey = perfMode === "aggressive"
        ? "TABLET_SUPPORT.Dock.PerfAggressive"
        : (perfMode === "balanced" ? "TABLET_SUPPORT.Dock.PerfBalanced" : "TABLET_SUPPORT.Dock.PerfOff");
      perfLabel.textContent = this._t(labelKey);
    }

    // More drawer button active dot
    const moreBtn = root.querySelector("[data-dock-action='more']");
    moreBtn?.classList.toggle("is-active", this._drawerOpen);
    const moreDot = root.querySelector("[data-fts-more-dot]");
    if (moreDot) {
      moreDot.classList.toggle(
        "is-visible",
        anyModActive || rulerActive || pingActive || this.gestures.isSingleFingerPanActive()
      );
    }

    // PCs & Targets badge count
    const badge = root.querySelector("[data-fts-party-badge]");
    if (badge) {
      const selected = canvas?.tokens?.controlled?.length ?? 0;
      const targeted = game.user?.targets?.size ?? 0;
      if (selected > 0 || targeted > 0) {
        badge.textContent = targeted > 0 ? `${selected}/${targeted}` : `${selected}`;
        badge.classList.add("is-visible");
      } else {
        badge.textContent = "";
        badge.classList.remove("is-visible");
      }
    }

    this._clampToViewport();
  }
}
