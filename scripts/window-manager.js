import { MODULE_ID, SETTINGS, getSetting } from "./settings.js";

const IGNORED_APP_IDS = new Set([
  "sidebar",
  "navigation",
  "controls",
  "hotbar",
  "players",
  "notifications",
  "camera-views",
  "pause",
  "loading",
  "fps",
  "menu",
  "token-hud",
  "tile-hud",
  "drawing-hud",
  "ui-top",
  "ui-left",
  "ui-bottom",
  "ui-right"
]);

/**
 * Keeps Foundry VTT v14 ApplicationV2 & legacy Application windows sized and
 * positioned within the tablet viewport, boosts touch target sizes, and
 * suppresses Foundry's low-resolution screen warning banner when enabled.
 */
export class TabletWindowManager {
  constructor() {
    this._enabled = false;
    this._hookIds = [];
    this._notifObserver = null;
    this._resizeTimer = null;

    this._onViewportResize = () => {
      if (!this._enabled) return;
      if (this._resizeTimer) clearTimeout(this._resizeTimer);
      this._resizeTimer = setTimeout(() => {
        this._resizeTimer = null;
        if (getSetting(SETTINGS.AUTO_CLAMP_WINDOWS, true)) {
          this.clampAllOpenWindows({ notify: false });
        }
      }, 150);
    };
  }

  enable() {
    if (this._enabled) {
      this.applySettings();
      return;
    }
    this._enabled = true;

    const clampHandler = (app, html) => {
      if (!this._enabled || !getSetting(SETTINGS.AUTO_CLAMP_WINDOWS, true)) return;
      requestAnimationFrame(() => this.clampAppWindow(app, html));
    };

    this._hookIds.push(["renderApplicationV2", Hooks.on("renderApplicationV2", clampHandler)]);
    this._hookIds.push(["renderApplication", Hooks.on("renderApplication", clampHandler)]);

    window.addEventListener("resize", this._onViewportResize);
    window.visualViewport?.addEventListener("resize", this._onViewportResize);

    this.applySettings();
    if (getSetting(SETTINGS.AUTO_CLAMP_WINDOWS, true)) {
      this.clampAllOpenWindows({ notify: false });
    }
  }

  disable() {
    if (!this._enabled) return;
    this._enabled = false;

    for (const [name, id] of this._hookIds) {
      Hooks.off(name, id);
    }
    this._hookIds = [];

    window.removeEventListener("resize", this._onViewportResize);
    window.visualViewport?.removeEventListener("resize", this._onViewportResize);

    if (this._resizeTimer) {
      clearTimeout(this._resizeTimer);
      this._resizeTimer = null;
    }

    this._stopNotificationObserver();
    document.body.classList.remove("fts-touch-boost", "fts-clamp-windows");
  }

  applySettings() {
    if (!this._enabled) return;

    const touchBoost = Boolean(getSetting(SETTINGS.TOUCH_TARGET_BOOST, true));
    const autoClamp = Boolean(getSetting(SETTINGS.AUTO_CLAMP_WINDOWS, true));
    const dismissRes = Boolean(getSetting(SETTINGS.AUTO_DISMISS_RES_WARNING, true));

    document.body.classList.toggle("fts-touch-boost", touchBoost);
    document.body.classList.toggle("fts-clamp-windows", autoClamp);

    if (dismissRes) {
      this._startNotificationObserver();
      this._dismissResolutionWarningsNow();
    } else {
      this._stopNotificationObserver();
    }
  }

  /**
   * Resolve native HTMLElement from an ApplicationV2 or legacy Application + render hook argument.
   * @param {object} app
   * @param {HTMLElement|object} [html]
   * @returns {HTMLElement | null}
   */
  _resolveElement(app, html = null) {
    if (html instanceof HTMLElement) return html;
    if (html?.[0] instanceof HTMLElement) return html[0];
    if (app?.element instanceof HTMLElement) return app.element;
    if (app?.element?.[0] instanceof HTMLElement) return app.element[0];
    return null;
  }

  _shouldClampApp(app, el) {
    if (!app || !el) return false;
    if (IGNORED_APP_IDS.has(app.id)) return false;
    if (app.options?.window?.frame === false) return false;
    if (el.id && IGNORED_APP_IDS.has(el.id)) return false;
    // Only clamp floating framed windows
    const isWindow = el.classList.contains("application")
      || el.classList.contains("window-app")
      || Boolean(el.querySelector(".window-header"));
    return isWindow;
  }

  /**
   * Clamp a single Foundry window so its dimensions and header remain reachable inside the viewport.
   * @param {object} app
   * @param {HTMLElement|object} [html]
   */
  clampAppWindow(app, html = null) {
    const el = this._resolveElement(app, html);
    if (!this._shouldClampApp(app, el)) return false;

    const margin = 8;
    const vw = window.visualViewport?.width || window.innerWidth || 1024;
    const vh = window.visualViewport?.height || window.innerHeight || 768;

    const maxW = Math.max(260, Math.floor(vw - margin * 2));
    const maxH = Math.max(200, Math.floor(vh - margin * 2));

    const rect = el.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) return false;

    let nextWidth = rect.width;
    let nextHeight = rect.height;
    let nextLeft = rect.left;
    let nextTop = rect.top;
    let needsUpdate = false;

    if (nextWidth > maxW) {
      nextWidth = maxW;
      needsUpdate = true;
    }
    if (nextHeight > maxH) {
      nextHeight = maxH;
      needsUpdate = true;
    }

    if (nextLeft + nextWidth > vw - margin) {
      nextLeft = Math.max(margin, vw - margin - nextWidth);
      needsUpdate = true;
    }
    if (nextLeft < margin) {
      nextLeft = margin;
      needsUpdate = true;
    }

    if (nextTop + nextHeight > vh - margin) {
      nextTop = Math.max(margin, vh - margin - nextHeight);
      needsUpdate = true;
    }
    if (nextTop < margin) {
      nextTop = margin;
      needsUpdate = true;
    }

    if (!needsUpdate) return false;

    try {
      if (typeof app.setPosition === "function") {
        const posPatch = {
          left: Math.round(nextLeft),
          top: Math.round(nextTop)
        };
        if (nextWidth !== rect.width) posPatch.width = Math.round(nextWidth);
        if (nextHeight !== rect.height) posPatch.height = Math.round(nextHeight);
        app.setPosition(posPatch);
      } else {
        el.style.left = `${Math.round(nextLeft)}px`;
        el.style.top = `${Math.round(nextTop)}px`;
        if (nextWidth !== rect.width) el.style.width = `${Math.round(nextWidth)}px`;
        if (nextHeight !== rect.height) el.style.height = `${Math.round(nextHeight)}px`;
      }
      return true;
    } catch (err) {
      console.warn(`${MODULE_ID} | Failed clamping window ${app.id}:`, err);
      return false;
    }
  }

  /**
   * Clamp every currently rendered Foundry window inside the tablet viewport.
   * @param {{ notify?: boolean }} [options]
   */
  clampAllOpenWindows({ notify = true } = {}) {
    let clamped = 0;
    const seen = new Set();

    const instances = foundry?.applications?.instances;
    if (instances instanceof Map) {
      for (const app of instances.values()) {
        if (!app?.rendered || seen.has(app)) continue;
        seen.add(app);
        if (this.clampAppWindow(app)) clamped++;
      }
    }

    if (ui?.windows && typeof ui.windows === "object") {
      for (const app of Object.values(ui.windows)) {
        if (!app?.rendered || seen.has(app)) continue;
        seen.add(app);
        if (this.clampAppWindow(app)) clamped++;
      }
    }

    if (notify) {
      ui.notifications?.info(game.i18n.localize("TABLET_SUPPORT.Notifications.WindowsFitted"));
    }
    return clamped;
  }

  _startNotificationObserver() {
    if (this._notifObserver) return;
    const container = document.getElementById("notifications");
    if (!container) return;

    this._notifObserver = new MutationObserver(() => {
      this._dismissResolutionWarningsNow();
    });
    this._notifObserver.observe(container, { childList: true, subtree: true });
  }

  _stopNotificationObserver() {
    if (this._notifObserver) {
      this._notifObserver.disconnect();
      this._notifObserver = null;
    }
  }

  /**
   * Remove Foundry's minimum-resolution warning banner ("minimum screen resolution of 1024px")
   * which otherwise sits permanently across the top of smaller Android tablets.
   */
  _dismissResolutionWarningsNow() {
    const container = document.getElementById("notifications");
    if (!container) return;
    const items = container.querySelectorAll("li.notification, .notification");
    for (const item of items) {
      const text = (item.textContent || "").toLowerCase();
      if (
        (text.includes("screen resolution") && (text.includes("1024") || text.includes("minimum") || text.includes("requires")))
        || text.includes("browser window is too small")
      ) {
        item.remove();
      }
    }
  }
}
