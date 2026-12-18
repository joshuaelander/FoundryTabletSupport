import { MODULE_ID, SETTINGS, getSetting, setSetting } from "./settings.js";
import { getScenePCTokens, getPrimaryToken } from "./tokens.js";

/**
 * Canvas camera navigation, fit-to-frame math, fullscreen, and UI declutter controller.
 */
export class CameraAndViewportController {
  constructor() {
    this._declutterActive = false;
    this._sidebarWasExpandedBeforeDeclutter = null;
    this._listeners = new Set();

    this._onFullscreenChange = () => {
      this._syncFullscreenEffects();
      this._emit();
    };
  }

  subscribe(fn) {
    this._listeners.add(fn);
    return () => this._listeners.delete(fn);
  }

  _emit() {
    const state = {
      fullscreen: this.isFullscreen(),
      declutter: this._declutterActive
    };
    for (const fn of this._listeners) {
      try {
        fn(state);
      } catch (err) {
        console.warn(`${MODULE_ID} | Camera listener error:`, err);
      }
    }
  }

  enable() {
    document.addEventListener("fullscreenchange", this._onFullscreenChange);
    document.addEventListener("webkitfullscreenchange", this._onFullscreenChange);

    if (getSetting(SETTINGS.DECLUTTER_ACTIVE, false)) {
      this.setDeclutter(true, { persist: false });
    }
  }

  disable() {
    document.removeEventListener("fullscreenchange", this._onFullscreenChange);
    document.removeEventListener("webkitfullscreenchange", this._onFullscreenChange);
    if (this._declutterActive) {
      this.setDeclutter(false, { persist: false });
    }
  }

  /**
   * Compute the unobstructed canvas viewport rectangle in screen pixels,
   * accounting for an expanded sidebar or visible top/bottom UI chrome.
   * @returns {{ left: number, top: number, right: number, bottom: number, width: number, height: number }}
   */
  getUsableViewportRect() {
    const vw = window.innerWidth || document.documentElement.clientWidth || 1024;
    const vh = window.innerHeight || document.documentElement.clientHeight || 768;

    let left = 0;
    let top = 0;
    let right = vw;
    let bottom = vh;

    // Account for expanded right sidebar (typically ~300px wide)
    const sidebar = document.getElementById("sidebar");
    if (sidebar) {
      const expanded = ui.sidebar?.expanded ?? !sidebar.classList.contains("collapsed");
      const rect = sidebar.getBoundingClientRect();
      if (expanded && rect.width > 80 && rect.left < vw) {
        right = Math.min(right, Math.max(200, rect.left));
      } else if (rect.width > 0 && rect.left < vw) {
        // Collapsed sidebar tab strip (~40px)
        right = Math.min(right, rect.left);
      }
    }

    // Account for left scene controls strip when visible
    const uiLeft = document.getElementById("ui-left") || document.getElementById("controls");
    if (uiLeft && !document.body.classList.contains("fts-declutter-mode")) {
      const rect = uiLeft.getBoundingClientRect();
      if (rect.width > 0 && rect.width < 160 && rect.right < right - 200) {
        left = Math.max(left, rect.right);
      }
    }

    // Account for top scene navigation when visible
    const nav = document.getElementById("navigation") || document.getElementById("ui-top");
    if (nav && !document.body.classList.contains("fts-declutter-mode")) {
      const rect = nav.getBoundingClientRect();
      if (rect.height > 0 && rect.height < 120 && rect.bottom < vh - 200) {
        top = Math.max(top, rect.bottom);
      }
    }

    // Account for our own floating dock if anchored near bottom
    const dock = document.getElementById("fts-tablet-dock");
    if (dock && !dock.classList.contains("is-collapsed")) {
      const rect = dock.getBoundingClientRect();
      if (rect.top > vh * 0.65 && rect.height < 140) {
        bottom = Math.min(bottom, rect.top);
      }
    }

    const width = Math.max(200, right - left);
    const height = Math.max(200, bottom - top);
    return { left, top, right, bottom, width, height };
  }

  /**
   * Read safe min/max zoom limits for the current scene.
   * @returns {{ min: number, max: number }}
   */
  getZoomBounds() {
    const maxZoom = CONFIG?.Canvas?.maxZoom ?? 3;
    const d = canvas?.dimensions;
    let minZoom = 1 / maxZoom;
    if (d && d.width > 0 && d.height > 0) {
      const vw = window.innerWidth || 1024;
      const vh = window.innerHeight || 768;
      minZoom = Math.min(minZoom, vw / d.width, vh / d.height);
    }
    return {
      min: Math.max(0.05, minZoom),
      max: maxZoom
    };
  }

  /**
   * Smoothly zoom in by a multiplicative factor.
   * @param {number} [factor=1.25]
   */
  async zoomIn(factor = 1.25) {
    if (!canvas?.ready) return;
    const current = canvas.stage?.scale?.x || 1;
    const { min, max } = this.getZoomBounds();
    const targetScale = Math.max(min, Math.min(max, current * factor));
    await canvas.animatePan({ scale: targetScale, duration: 160 });
  }

  /**
   * Smoothly zoom out by a multiplicative factor.
   * @param {number} [factor=1.25]
   */
  async zoomOut(factor = 1.25) {
    if (!canvas?.ready) return;
    const current = canvas.stage?.scale?.x || 1;
    const { min, max } = this.getZoomBounds();
    const targetScale = Math.max(min, Math.min(max, current / factor));
    await canvas.animatePan({ scale: targetScale, duration: 160 });
  }

  /**
   * Fit an arbitrary world rectangle cleanly inside the unobstructed viewport.
   * @param {{ x: number, y: number, width: number, height: number }} worldRect
   * @param {{ margin?: number, duration?: number, maxScale?: number }} [options]
   */
  async fitWorldRect(worldRect, { margin = 20, duration = 320, maxScale = null } = {}) {
    if (!canvas?.ready || !worldRect || worldRect.width <= 0 || worldRect.height <= 0) return;

    const usable = this.getUsableViewportRect();
    const availW = Math.max(120, usable.width - margin * 2);
    const availH = Math.max(120, usable.height - margin * 2);

    const { min, max } = this.getZoomBounds();
    const ceiling = maxScale !== null ? Math.min(max, maxScale) : max;
    const rawScale = Math.min(availW / worldRect.width, availH / worldRect.height);
    const scale = Math.max(min, Math.min(ceiling, rawScale));

    // Compensate camera target so worldRect centers inside the *usable* area (not under sidebar)
    const vw = window.innerWidth || 1024;
    const vh = window.innerHeight || 768;
    const usableCenterX = usable.left + usable.width / 2;
    const usableCenterY = usable.top + usable.height / 2;
    const offsetScreenX = usableCenterX - vw / 2;
    const offsetScreenY = usableCenterY - vh / 2;

    const rectCenterX = worldRect.x + worldRect.width / 2;
    const rectCenterY = worldRect.y + worldRect.height / 2;

    const targetX = rectCenterX - offsetScreenX / scale;
    const targetY = rectCenterY - offsetScreenY / scale;

    await canvas.animatePan({
      x: targetX,
      y: targetY,
      scale,
      duration
    });
  }

  /**
   * Fit the entire active scene artwork cleanly within the tablet's unobstructed frame.
   * @param {{ includePadding?: boolean, margin?: number, duration?: number }} [options]
   */
  async fitSceneToScreen({ includePadding = false, margin = 18, duration = 320 } = {}) {
    if (!canvas?.ready || !canvas.dimensions) {
      ui.notifications?.warn(game.i18n.localize("TABLET_SUPPORT.Notifications.NoScene"));
      return;
    }

    const d = canvas.dimensions;
    let rect;
    if (includePadding) {
      rect = { x: 0, y: 0, width: d.width, height: d.height };
    } else if (d.sceneRect) {
      rect = {
        x: d.sceneRect.x,
        y: d.sceneRect.y,
        width: d.sceneRect.width,
        height: d.sceneRect.height
      };
    } else {
      rect = {
        x: d.sceneX ?? 0,
        y: d.sceneY ?? 0,
        width: d.sceneWidth ?? d.width,
        height: d.sceneHeight ?? d.height
      };
    }

    await this.fitWorldRect(rect, { margin, duration });
  }

  /**
   * Fit all visible PC tokens into the tablet frame with comfortable padding.
   */
  async fitPartyToScreen() {
    if (!canvas?.ready) {
      ui.notifications?.warn(game.i18n.localize("TABLET_SUPPORT.Notifications.NoScene"));
      return;
    }

    const pcs = getScenePCTokens({ includeHidden: false });
    if (pcs.length === 0) {
      // Fall back gracefully to fitting the whole scene
      await this.fitSceneToScreen();
      return;
    }

    const gridSize = canvas.grid?.size || 100;
    const pad = gridSize * 2;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    for (const token of pcs) {
      const tx = token.x ?? token.document?.x ?? 0;
      const ty = token.y ?? token.document?.y ?? 0;
      const tw = token.w ?? gridSize;
      const th = token.h ?? gridSize;
      minX = Math.min(minX, tx);
      minY = Math.min(minY, ty);
      maxX = Math.max(maxX, tx + tw);
      maxY = Math.max(maxY, ty + th);
    }

    const rect = {
      x: minX - pad,
      y: minY - pad,
      width: Math.max(gridSize * 4, (maxX - minX) + pad * 2),
      height: Math.max(gridSize * 4, (maxY - minY) + pad * 2)
    };

    await this.fitWorldRect(rect, { margin: 24, duration: 350, maxScale: 1.2 });
  }

  /**
   * Pan and center onto a specific token (or the user's primary token).
   * @param {Token | null} [token=null]
   */
  async centerOnToken(token = null) {
    if (!canvas?.ready) return;
    const target = token || getPrimaryToken();
    if (!target) {
      ui.notifications?.warn(game.i18n.localize("TABLET_SUPPORT.Notifications.NoTokenControlled"));
      return;
    }

    const center = target.center ?? {
      x: (target.x ?? 0) + (target.w ?? 100) / 2,
      y: (target.y ?? 0) + (target.h ?? 100) / 2
    };
    const scale = Math.max(0.75, canvas.stage?.scale?.x || 1);
    await canvas.animatePan({ x: center.x, y: center.y, scale, duration: 280 });
  }

  /**
   * Check whether browser Fullscreen is currently active.
   * @returns {boolean}
   */
  isFullscreen() {
    return Boolean(document.fullscreenElement || document.webkitFullscreenElement);
  }

  /**
   * Toggle browser Fullscreen mode (supported natively on Android Chrome & Firefox).
   * Must be called from a real user tap/click gesture.
   */
  async toggleFullscreen() {
    try {
      if (this.isFullscreen()) {
        if (document.exitFullscreen) {
          await document.exitFullscreen();
        } else if (document.webkitExitFullscreen) {
          await document.webkitExitFullscreen();
        }
      } else {
        const el = document.documentElement;
        if (el.requestFullscreen) {
          await el.requestFullscreen({ navigationUI: "hide" });
        } else if (el.webkitRequestFullscreen) {
          await el.webkitRequestFullscreen();
        } else {
          ui.notifications?.warn(game.i18n.localize("TABLET_SUPPORT.Notifications.FullscreenUnavailable"));
          return;
        }
      }
    } catch (err) {
      console.warn(`${MODULE_ID} | Fullscreen toggle failed:`, err);
      ui.notifications?.warn(game.i18n.localize("TABLET_SUPPORT.Notifications.FullscreenUnavailable"));
    }
  }

  _syncFullscreenEffects() {
    const fs = this.isFullscreen();
    document.body.classList.toggle("fts-fullscreen-active", fs);

    if (fs && getSetting(SETTINGS.AUTO_COLLAPSE_SIDEBAR, true)) {
      this._setSidebarExpanded(false);
    }

    // Give Android browser a brief tick to settle viewport dimensions, then trigger Foundry resize
    setTimeout(() => {
      window.dispatchEvent(new Event("resize"));
      if (canvas?.ready) {
        try {
          canvas.app?.resize?.();
        } catch {
          // Ignore if renderer handles resize via window event
        }
      }
    }, 180);
  }

  /**
   * Helper to expand/collapse Foundry v14's AppV2 sidebar with v12/legacy fallback.
   * @param {boolean} expanded
   */
  _setSidebarExpanded(expanded) {
    if (!ui?.sidebar) return;
    try {
      if (typeof ui.sidebar.toggleExpanded === "function") {
        ui.sidebar.toggleExpanded(expanded);
      } else if (expanded && typeof ui.sidebar.expand === "function") {
        ui.sidebar.expand();
      } else if (!expanded && typeof ui.sidebar.collapse === "function") {
        ui.sidebar.collapse();
      }
    } catch (err) {
      console.warn(`${MODULE_ID} | Failed to toggle sidebar:`, err);
    }
  }

  _isSidebarExpanded() {
    if (!ui?.sidebar) return false;
    if (typeof ui.sidebar.expanded === "boolean") return ui.sidebar.expanded;
    const el = document.getElementById("sidebar");
    return el ? !el.classList.contains("collapsed") : false;
  }

  /**
   * Toggle Zen / Declutter UI mode (collapses sidebar & hides top nav, hotbar, and player list).
   * @param {boolean} [force]
   */
  toggleDeclutter(force = undefined) {
    const next = typeof force === "boolean" ? force : !this._declutterActive;
    this.setDeclutter(next, { persist: true });
  }

  /**
   * Apply Declutter UI state.
   * @param {boolean} active
   * @param {{ persist?: boolean }} [options]
   */
  setDeclutter(active, { persist = true } = {}) {
    if (active === this._declutterActive) return;
    this._declutterActive = active;

    document.body.classList.toggle("fts-declutter-mode", active);

    if (active) {
      this._sidebarWasExpandedBeforeDeclutter = this._isSidebarExpanded();
      this._setSidebarExpanded(false);
    } else if (this._sidebarWasExpandedBeforeDeclutter === true) {
      this._setSidebarExpanded(true);
      this._sidebarWasExpandedBeforeDeclutter = null;
    }

    if (persist) {
      setSetting(SETTINGS.DECLUTTER_ACTIVE, active);
    }

    // Trigger resize so Foundry recalculates canvas / UI bounds cleanly
    setTimeout(() => window.dispatchEvent(new Event("resize")), 100);
    this._emit();
  }

  isDeclutterActive() {
    return this._declutterActive;
  }
}
