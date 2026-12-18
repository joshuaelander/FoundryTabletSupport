import { MODULE_ID, SETTINGS, getSetting, setSetting } from "./settings.js";

/**
 * Floating bottom-corner Virtual Mouse Trackpad + visible software cursor.
 * Translates relative finger movement, taps, two-finger scroll/right-click,
 * and dedicated L/R/2x/Drag buttons into real mouse/pointer/wheel events
 * compatible with Foundry v14's PIXI canvas and ApplicationV2 DOM UI.
 */
export class VirtualTrackpad {
  /**
   * @param {import("./modifiers.js").StickyModifierManager} modifiers
   */
  constructor(modifiers) {
    this.modifiers = modifiers;
    this._enabled = false;
    this._open = false;

    // Software cursor screen coordinates
    this.cursorX = Math.round((window.innerWidth || 1024) * 0.45);
    this.cursorY = Math.round((window.innerHeight || 768) * 0.45);

    // Tracked hover / drag state
    this._lastHoverEl = null;
    this._dragLocked = false;
    this._dragDownTarget = null;
    this._mouseHoldButton = null; // 0 or 2 while holding dedicated L/R button

    // Surface touch tracking
    /** @type {Map<number, { x: number, y: number, startX: number, startY: number, startTime: number }>} */
    this._padPointers = new Map();
    this._padGestureMoved = false;
    this._padMaxTouchCount = 0;
    this._lastSingleTapTime = 0;
    this._twoFingerPrevMid = null;

    // Widget dragging
    this._widgetDrag = null;

    // DOM refs
    this._cursorEl = null;
    this._cursorModsEl = null;
    this._cursorRippleEl = null;
    this._widgetEl = null;
    this._surfaceEl = null;
    this._dragBtnEl = null;

    this._listeners = new Set();
    this._unsubModifiers = null;

    this._onResize = () => {
      this._clampCursor();
      this._renderCursor();
      this._clampWidgetToViewport();
    };
  }

  subscribe(fn) {
    this._listeners.add(fn);
    return () => this._listeners.delete(fn);
  }

  _emit() {
    const state = {
      enabled: this._enabled,
      open: this._open,
      dragLocked: this._dragLocked
    };
    for (const fn of this._listeners) {
      try {
        fn(state);
      } catch (err) {
        console.warn(`${MODULE_ID} | Trackpad subscriber error:`, err);
      }
    }
  }

  isEnabled() {
    return this._enabled;
  }

  isOpen() {
    return this._enabled && this._open;
  }

  enable() {
    if (this._enabled) return;
    this._enabled = true;
    this._ensureDOM();
    window.addEventListener("resize", this._onResize);
    this._unsubModifiers = this.modifiers?.subscribe(() => this._updateCursorModifierBadges());
    this.applySettings();

    if (getSetting(SETTINGS.TRACKPAD_OPEN, false)) {
      this.open({ persist: false });
    } else {
      this._emit();
    }
  }

  disable() {
    if (!this._enabled) return;
    this.close({ persist: false });
    this._enabled = false;
    window.removeEventListener("resize", this._onResize);
    this._unsubModifiers?.();
    this._unsubModifiers = null;
    this._destroyDOM();
    this._emit();
  }

  open({ persist = true } = {}) {
    if (!this._enabled) return;
    this._ensureDOM();
    this._open = true;
    this._clampCursor();
    this._renderCursor();
    this._updateCursorModifierBadges();
    this._widgetEl.classList.add("is-open");
    this._cursorEl.classList.add("is-visible");
    this._clampWidgetToViewport();
    if (persist) setSetting(SETTINGS.TRACKPAD_OPEN, true);
    this._emit();
  }

  close({ persist = true } = {}) {
    if (this._dragLocked) {
      this._releaseDragLock();
    }
    this._clearHoverTarget();
    this._open = false;
    this._padPointers.clear();
    this._widgetEl?.classList.remove("is-open");
    this._cursorEl?.classList.remove("is-visible");
    if (persist) setSetting(SETTINGS.TRACKPAD_OPEN, false);
    this._emit();
  }

  toggle() {
    if (this._open) this.close();
    else this.open();
  }

  centerCursor() {
    const vw = window.innerWidth || 1024;
    const vh = window.innerHeight || 768;
    this.cursorX = Math.round(vw * 0.45);
    this.cursorY = Math.round(vh * 0.45);
    this._renderCursor();
    this._dispatchMove();
  }

  applySettings() {
    if (!this._widgetEl) return;
    const pos = getSetting(SETTINGS.TRACKPAD_POSITION, "bottom-right");
    const size = getSetting(SETTINGS.TRACKPAD_SIZE, "medium");

    this._widgetEl.dataset.corner = pos;
    this._widgetEl.dataset.size = size;

    const customPos = getSetting(SETTINGS.TRACKPAD_CUSTOM_POS, null);
    if (customPos && typeof customPos.left === "number" && typeof customPos.top === "number") {
      this._widgetEl.style.left = `${customPos.left}px`;
      this._widgetEl.style.top = `${customPos.top}px`;
      this._widgetEl.style.right = "auto";
      this._widgetEl.style.bottom = "auto";
    } else {
      this._widgetEl.style.left = "";
      this._widgetEl.style.top = "";
      this._widgetEl.style.right = "";
      this._widgetEl.style.bottom = "";
    }
    this._clampWidgetToViewport();
  }

  _ensureDOM() {
    if (this._widgetEl && this._cursorEl) return;

    // 1. Software Cursor Overlay
    const cursor = document.createElement("div");
    cursor.id = "fts-virtual-cursor";
    cursor.className = "fts-ui fts-virtual-cursor";
    cursor.innerHTML = `
      <div class="fts-cursor-ripple"></div>
      <svg class="fts-cursor-svg" viewBox="0 0 28 28" width="28" height="28" aria-hidden="true">
        <path class="fts-cursor-outline" d="M3 2 L3 23 L8.8 17.6 L13.2 25.5 L16.7 23.6 L12.3 15.8 L20.5 15.8 Z" />
        <path class="fts-cursor-fill" d="M4.5 4.2 L4.5 20.4 L8.9 16.3 L13.5 24 L15.3 23 L10.7 15.2 L18 15.2 Z" />
      </svg>
      <div class="fts-cursor-drag-badge" title="Dragging">DRAG</div>
      <div class="fts-cursor-mods"></div>
    `;
    document.body.appendChild(cursor);
    this._cursorEl = cursor;
    this._cursorModsEl = cursor.querySelector(".fts-cursor-mods");
    this._cursorRippleEl = cursor.querySelector(".fts-cursor-ripple");

    // 2. Floating Bottom-Corner Trackpad Panel
    const widget = document.createElement("section");
    widget.id = "fts-virtual-trackpad";
    widget.className = "fts-ui fts-virtual-trackpad";
    widget.setAttribute("aria-label", game.i18n.localize("TABLET_SUPPORT.Trackpad.Title"));
    widget.innerHTML = `
      <header class="fts-tp-header">
        <span class="fts-tp-grip" title="${game.i18n.localize("TABLET_SUPPORT.Dock.DragHandle")}">
          <i class="fa-solid fa-grip-vertical"></i>
          <span>${game.i18n.localize("TABLET_SUPPORT.Trackpad.Title")}</span>
        </span>
        <div class="fts-tp-header-actions">
          <button type="button" class="fts-tp-icon-btn" data-tp-action="center" title="${game.i18n.localize("TABLET_SUPPORT.Trackpad.CenterCursor")}">
            <i class="fa-solid fa-crosshairs"></i>
          </button>
          <button type="button" class="fts-tp-icon-btn" data-tp-action="close" title="${game.i18n.localize("TABLET_SUPPORT.Trackpad.Close")}">
            <i class="fa-solid fa-xmark"></i>
          </button>
        </div>
      </header>
      <div class="fts-tp-surface" role="application" aria-label="Touchpad surface">
        <span class="fts-tp-hint">${game.i18n.localize("TABLET_SUPPORT.Trackpad.SurfaceHint")}</span>
      </div>
      <div class="fts-tp-buttons">
        <button type="button" class="fts-tp-btn fts-tp-btn-left" data-tp-btn="left">
          <i class="fa-solid fa-computer-mouse"></i>
          <span>${game.i18n.localize("TABLET_SUPPORT.Trackpad.LeftClick")}</span>
        </button>
        <button type="button" class="fts-tp-btn fts-tp-btn-drag" data-tp-btn="drag">
          <i class="fa-solid fa-hand"></i>
          <span>${game.i18n.localize("TABLET_SUPPORT.Trackpad.DragLock")}</span>
        </button>
        <button type="button" class="fts-tp-btn fts-tp-btn-dbl" data-tp-btn="dbl">
          <span>${game.i18n.localize("TABLET_SUPPORT.Trackpad.DoubleClick")}</span>
        </button>
        <button type="button" class="fts-tp-btn fts-tp-btn-right" data-tp-btn="right">
          <span>${game.i18n.localize("TABLET_SUPPORT.Trackpad.RightClick")}</span>
        </button>
      </div>
    `;
    document.body.appendChild(widget);
    this._widgetEl = widget;
    this._surfaceEl = widget.querySelector(".fts-tp-surface");
    this._dragBtnEl = widget.querySelector("[data-tp-btn='drag']");

    this._bindWidgetEvents();
    this._renderCursor();
  }

  _destroyDOM() {
    this._cursorEl?.remove();
    this._widgetEl?.remove();
    this._cursorEl = null;
    this._cursorModsEl = null;
    this._cursorRippleEl = null;
    this._widgetEl = null;
    this._surfaceEl = null;
    this._dragBtnEl = null;
  }

  _bindWidgetEvents() {
    const widget = this._widgetEl;
    const surface = this._surfaceEl;
    const header = widget.querySelector(".fts-tp-header");

    // Prevent browser native context menu on our pad
    widget.addEventListener("contextmenu", (e) => e.preventDefault());

    // Header actions
    widget.querySelector("[data-tp-action='center']")?.addEventListener("click", (e) => {
      e.stopPropagation();
      this.centerCursor();
    });
    widget.querySelector("[data-tp-action='close']")?.addEventListener("click", (e) => {
      e.stopPropagation();
      this.close();
    });

    // Header drag to reposition the trackpad (double-tap resets to default corner, works on touch & mouse)
    let lastHeaderTapTime = 0;
    header.addEventListener("pointerdown", (e) => {
      if (e.target.closest("button")) return;
      e.preventDefault();
      header.setPointerCapture?.(e.pointerId);
      const rect = widget.getBoundingClientRect();
      this._widgetDrag = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        offsetX: e.clientX - rect.left,
        offsetY: e.clientY - rect.top,
        moved: false
      };
    });
    header.addEventListener("pointermove", (e) => {
      if (!this._widgetDrag || e.pointerId !== this._widgetDrag.pointerId) return;
      e.preventDefault();
      if (Math.hypot(e.clientX - this._widgetDrag.startX, e.clientY - this._widgetDrag.startY) > 6) {
        this._widgetDrag.moved = true;
      }
      if (!this._widgetDrag.moved) return;
      const left = e.clientX - this._widgetDrag.offsetX;
      const top = e.clientY - this._widgetDrag.offsetY;
      widget.style.left = `${left}px`;
      widget.style.top = `${top}px`;
      widget.style.right = "auto";
      widget.style.bottom = "auto";
      this._clampWidgetToViewport();
    });
    const finishHeaderDrag = (e) => {
      if (!this._widgetDrag || e.pointerId !== this._widgetDrag.pointerId) return;
      const drag = this._widgetDrag;
      this._widgetDrag = null;
      if (!drag.moved) {
        const now = performance.now();
        if ((now - lastHeaderTapTime) < 380) {
          lastHeaderTapTime = 0;
          setSetting(SETTINGS.TRACKPAD_CUSTOM_POS, null).then(() => this.applySettings());
        } else {
          lastHeaderTapTime = now;
        }
        return;
      }
      const rect = widget.getBoundingClientRect();
      setSetting(SETTINGS.TRACKPAD_CUSTOM_POS, {
        left: Math.round(rect.left),
        top: Math.round(rect.top)
      });
    };
    header.addEventListener("pointerup", finishHeaderDrag);
    header.addEventListener("pointercancel", finishHeaderDrag);

    // Dedicated mouse buttons
    const leftBtn = widget.querySelector("[data-tp-btn='left']");
    leftBtn?.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      leftBtn.setPointerCapture?.(e.pointerId);
      leftBtn.classList.add("is-pressed");
      if (this._dragLocked) {
        this._releaseDragLock();
        return;
      }
      this._mouseHoldButton = 0;
      this._dispatchButtonDown(0);
    });
    const releaseLeftBtn = (e) => {
      if (!leftBtn.classList.contains("is-pressed")) return;
      e.preventDefault();
      leftBtn.classList.remove("is-pressed");
      if (this._mouseHoldButton === 0) {
        this._mouseHoldButton = null;
        this._dispatchButtonUp(0, { emitClick: true });
      }
    };
    leftBtn?.addEventListener("pointerup", releaseLeftBtn);
    leftBtn?.addEventListener("pointercancel", releaseLeftBtn);

    const rightBtn = widget.querySelector("[data-tp-btn='right']");
    rightBtn?.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      rightBtn.setPointerCapture?.(e.pointerId);
      rightBtn.classList.add("is-pressed");
      if (this._dragLocked) {
        this._releaseDragLock();
      }
      this._mouseHoldButton = 2;
      this._dispatchButtonDown(2);
    });
    const releaseRightBtn = (e) => {
      if (!rightBtn.classList.contains("is-pressed")) return;
      e.preventDefault();
      rightBtn.classList.remove("is-pressed");
      if (this._mouseHoldButton === 2) {
        this._mouseHoldButton = null;
        this._dispatchButtonUp(2, { emitClick: true });
      }
    };
    rightBtn?.addEventListener("pointerup", releaseRightBtn);
    rightBtn?.addEventListener("pointercancel", releaseRightBtn);

    const dblBtn = widget.querySelector("[data-tp-btn='dbl']");
    dblBtn?.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      dblBtn.classList.add("is-pressed");
      this.performDoubleClick();
    });
    const releaseDblBtn = () => dblBtn?.classList.remove("is-pressed");
    dblBtn?.addEventListener("pointerup", releaseDblBtn);
    dblBtn?.addEventListener("pointercancel", releaseDblBtn);

    const dragBtn = this._dragBtnEl;
    dragBtn?.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.toggleDragLock();
    });

    // Touchpad surface pointer tracking (1-finger move/tap/dbltap, 2-finger scroll/right-click)
    surface.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      surface.setPointerCapture?.(e.pointerId);

      if (this._padPointers.size === 0) {
        this._padGestureMoved = false;
        this._padMaxTouchCount = 0;
        this._twoFingerPrevMid = null;
      }

      this._padPointers.set(e.pointerId, {
        x: e.clientX,
        y: e.clientY,
        startX: e.clientX,
        startY: e.clientY,
        startTime: performance.now()
      });

      this._padMaxTouchCount = Math.max(this._padMaxTouchCount, this._padPointers.size);
      if (this._padPointers.size === 2) {
        this._twoFingerPrevMid = this._getTwoFingerMidpoint();
      }
      surface.classList.add("is-touching");
    });

    surface.addEventListener("pointermove", (e) => {
      const tracked = this._padPointers.get(e.pointerId);
      if (!tracked) return;
      e.preventDefault();
      e.stopPropagation();

      const dx = e.clientX - tracked.x;
      const dy = e.clientY - tracked.y;
      tracked.x = e.clientX;
      tracked.y = e.clientY;

      const totalDist = Math.hypot(e.clientX - tracked.startX, e.clientY - tracked.startY);
      if (totalDist > 7) {
        this._padGestureMoved = true;
      }

      if (this._padPointers.size === 1 && this._padMaxTouchCount === 1) {
        // Relative cursor move with gentle acceleration curve
        const sensitivity = Number(getSetting(SETTINGS.TRACKPAD_SENSITIVITY, 1.6)) || 1.6;
        const speed = Math.hypot(dx, dy);
        const accel = 1 + Math.min(1.4, speed / 18);
        this.cursorX += dx * sensitivity * accel;
        this.cursorY += dy * sensitivity * accel;
        this._clampCursor();
        this._renderCursor();
        this._dispatchMove();
      } else if (this._padPointers.size >= 2) {
        // Two-finger scroll / canvas zoom / token rotate (with Shift/Ctrl)
        const mid = this._getTwoFingerMidpoint();
        if (mid && this._twoFingerPrevMid) {
          const sdx = mid.x - this._twoFingerPrevMid.x;
          const sdy = mid.y - this._twoFingerPrevMid.y;
          if (Math.abs(sdy) > 0.5 || Math.abs(sdx) > 0.5) {
            this._padGestureMoved = true;
            // Natural scroll direction: drag down scrolls up / zooms in, drag up scrolls down / zooms out
            this._dispatchWheel(-sdx * 2.2, -sdy * 2.8);
          }
        }
        this._twoFingerPrevMid = mid;
      }
    });

    const handleSurfaceUp = (e) => {
      const tracked = this._padPointers.get(e.pointerId);
      if (!tracked) return;
      e.preventDefault();
      e.stopPropagation();
      this._padPointers.delete(e.pointerId);

      if (this._padPointers.size < 2) {
        this._twoFingerPrevMid = null;
      }

      if (this._padPointers.size === 0) {
        surface.classList.remove("is-touching");
        const duration = performance.now() - tracked.startTime;
        if (!this._padGestureMoved && duration < 280) {
          if (this._padMaxTouchCount >= 2) {
            // 2-finger tap -> Right Click
            this.performRightClick();
          } else {
            // 1-finger tap -> Left Click or Double-Click
            const now = performance.now();
            if (this._dragLocked) {
              this._releaseDragLock();
            } else if ((now - this._lastSingleTapTime) < 310) {
              this._lastSingleTapTime = 0;
              this.performDoubleClick();
            } else {
              this._lastSingleTapTime = now;
              this.performLeftClick();
            }
          }
        }
        this._padMaxTouchCount = 0;
      }
    };

    surface.addEventListener("pointerup", handleSurfaceUp);
    surface.addEventListener("pointercancel", handleSurfaceUp);
  }

  _getTwoFingerMidpoint() {
    const pts = Array.from(this._padPointers.values());
    if (pts.length < 2) return null;
    return {
      x: (pts[0].x + pts[1].x) / 2,
      y: (pts[0].y + pts[1].y) / 2
    };
  }

  _clampCursor() {
    const vw = window.innerWidth || 1024;
    const vh = window.innerHeight || 768;
    this.cursorX = Math.max(2, Math.min(vw - 2, this.cursorX));
    this.cursorY = Math.max(2, Math.min(vh - 2, this.cursorY));
  }

  _renderCursor() {
    if (!this._cursorEl) return;
    this._cursorEl.style.transform = `translate3d(${Math.round(this.cursorX)}px, ${Math.round(this.cursorY)}px, 0)`;
  }

  _updateCursorModifierBadges() {
    if (!this._cursorModsEl || !this.modifiers) return;
    const chips = [];
    if (this.modifiers.isActive("shift")) chips.push(`<span>S</span>`);
    if (this.modifiers.isActive("ctrl")) chips.push(`<span>C</span>`);
    if (this.modifiers.isActive("alt")) chips.push(`<span>A</span>`);
    this._cursorModsEl.innerHTML = chips.join("");
  }

  _clampWidgetToViewport() {
    if (!this._widgetEl || !this._open) return;
    const hasCustom = this._widgetEl.style.left && this._widgetEl.style.left !== "";
    if (!hasCustom) return;
    const vw = window.innerWidth || 1024;
    const vh = window.innerHeight || 768;
    const rect = this._widgetEl.getBoundingClientRect();
    const maxLeft = Math.max(8, vw - rect.width - 8);
    const maxTop = Math.max(8, vh - rect.height - 8);
    const clampedLeft = Math.max(8, Math.min(maxLeft, rect.left));
    const clampedTop = Math.max(8, Math.min(maxTop, rect.top));
    this._widgetEl.style.left = `${Math.round(clampedLeft)}px`;
    this._widgetEl.style.top = `${Math.round(clampedTop)}px`;
  }

  _pulseRipple(variant = "left") {
    if (!this._cursorRippleEl) return;
    this._cursorRippleEl.classList.remove("is-left", "is-right", "is-active");
    // Force reflow to restart animation
    void this._cursorRippleEl.offsetWidth;
    this._cursorRippleEl.classList.add(variant === "right" ? "is-right" : "is-left", "is-active");
  }

  /**
   * Resolve the real DOM element beneath the virtual cursor tip,
   * piercing through our own cursor and trackpad overlay elements.
   * @returns {Element | null}
   */
  _getElementUnderCursor() {
    const stack = document.elementsFromPoint?.(this.cursorX, this.cursorY) ?? [];
    for (const el of stack) {
      if (!el.closest("#fts-virtual-cursor") && !el.closest("#fts-virtual-trackpad")) {
        return el;
      }
    }
    return document.getElementById("board") || document.body;
  }

  _buildEventInit(button = 0, buttons = 0, extra = {}) {
    const modFlags = this.modifiers?.getEventFlags() ?? {
      shiftKey: false,
      ctrlKey: false,
      altKey: false,
      metaKey: false
    };
    return {
      bubbles: true,
      cancelable: true,
      composed: true,
      view: window,
      clientX: this.cursorX,
      clientY: this.cursorY,
      screenX: this.cursorX,
      screenY: this.cursorY,
      button,
      buttons,
      pointerId: 1,
      pointerType: "mouse",
      isPrimary: true,
      width: 1,
      height: 1,
      pressure: buttons > 0 ? 0.5 : 0,
      ...modFlags,
      ...extra
    };
  }

  _currentButtonsMask() {
    if (this._dragLocked || this._mouseHoldButton === 0) return 1;
    if (this._mouseHoldButton === 2) return 2;
    return 0;
  }

  _clearHoverTarget() {
    if (!this._lastHoverEl) return;
    const prev = this._lastHoverEl;
    this._lastHoverEl = null;
    if (prev.isConnected) {
      const init = this._buildEventInit(0, 0);
      prev.dispatchEvent(new PointerEvent("pointerout", init));
      prev.dispatchEvent(new PointerEvent("pointerleave", { ...init, bubbles: false }));
      prev.dispatchEvent(new MouseEvent("mouseout", init));
      prev.dispatchEvent(new MouseEvent("mouseleave", { ...init, bubbles: false }));
    }
  }

  _dispatchMove() {
    const target = this._getElementUnderCursor();
    if (!target) return;

    const buttons = this._currentButtonsMask();
    const init = this._buildEventInit(0, buttons);

    // Handle hover enter/leave transitions cleanly
    if (target !== this._lastHoverEl) {
      if (this._lastHoverEl && this._lastHoverEl.isConnected) {
        this._lastHoverEl.dispatchEvent(new PointerEvent("pointerout", { ...init, relatedTarget: target }));
        this._lastHoverEl.dispatchEvent(new PointerEvent("pointerleave", { ...init, bubbles: false, relatedTarget: target }));
        this._lastHoverEl.dispatchEvent(new MouseEvent("mouseout", { ...init, relatedTarget: target }));
        this._lastHoverEl.dispatchEvent(new MouseEvent("mouseleave", { ...init, bubbles: false, relatedTarget: target }));
      }
      target.dispatchEvent(new PointerEvent("pointerover", { ...init, relatedTarget: this._lastHoverEl }));
      target.dispatchEvent(new PointerEvent("pointerenter", { ...init, bubbles: false, relatedTarget: this._lastHoverEl }));
      target.dispatchEvent(new MouseEvent("mouseover", { ...init, relatedTarget: this._lastHoverEl }));
      target.dispatchEvent(new MouseEvent("mouseenter", { ...init, bubbles: false, relatedTarget: this._lastHoverEl }));
      this._lastHoverEl = target;
    }

    // During active drag, dispatch on the originating target (if connected) or current target so PIXI & window drags stay locked
    const moveTarget = (buttons > 0 && this._dragDownTarget?.isConnected) ? this._dragDownTarget : target;
    moveTarget.dispatchEvent(new PointerEvent("pointermove", init));
    moveTarget.dispatchEvent(new MouseEvent("mousemove", init));
  }

  _dispatchButtonDown(button = 0) {
    const target = this._getElementUnderCursor();
    if (!target) return;
    this._dragDownTarget = target;
    const buttons = button === 2 ? 2 : 1;
    const init = this._buildEventInit(button, buttons, { detail: 1 });

    this._pulseRipple(button === 2 ? "right" : "left");
    target.dispatchEvent(new PointerEvent("pointerdown", init));
    target.dispatchEvent(new MouseEvent("mousedown", init));

    // Focus form inputs on left-click so Android soft keyboard opens naturally
    if (button === 0 && target instanceof HTMLElement) {
      const focusable = target.closest("input, textarea, select, [contenteditable='true']");
      if (focusable instanceof HTMLElement) {
        focusable.focus({ preventScroll: true });
      }
    }
  }

  _dispatchButtonUp(button = 0, { emitClick = true } = {}) {
    const underCursor = this._getElementUnderCursor();
    const downTarget = this._dragDownTarget?.isConnected ? this._dragDownTarget : underCursor;
    this._dragDownTarget = null;
    if (!downTarget) return;

    const init = this._buildEventInit(button, 0, { detail: 1 });
    downTarget.dispatchEvent(new PointerEvent("pointerup", init));
    downTarget.dispatchEvent(new MouseEvent("mouseup", init));

    if (emitClick) {
      const clickTarget = underCursor || downTarget;
      if (button === 0) {
        clickTarget.dispatchEvent(new MouseEvent("click", init));
      } else if (button === 2) {
        clickTarget.dispatchEvent(new MouseEvent("contextmenu", init));
      }
    }

    this.modifiers?.scheduleConsumeArmed();
  }

  performLeftClick() {
    this._dispatchButtonDown(0);
    this._dispatchButtonUp(0, { emitClick: true });
  }

  performRightClick() {
    this._dispatchButtonDown(2);
    this._dispatchButtonUp(2, { emitClick: true });
  }

  performDoubleClick() {
    const target = this._getElementUnderCursor();
    if (!target) return;
    this._pulseRipple("left");
    const down1 = this._buildEventInit(0, 1, { detail: 1 });
    const up1 = this._buildEventInit(0, 0, { detail: 1 });
    const down2 = this._buildEventInit(0, 1, { detail: 2 });
    const up2 = this._buildEventInit(0, 0, { detail: 2 });

    target.dispatchEvent(new PointerEvent("pointerdown", down1));
    target.dispatchEvent(new MouseEvent("mousedown", down1));
    target.dispatchEvent(new PointerEvent("pointerup", up1));
    target.dispatchEvent(new MouseEvent("mouseup", up1));
    target.dispatchEvent(new MouseEvent("click", up1));

    target.dispatchEvent(new PointerEvent("pointerdown", down2));
    target.dispatchEvent(new MouseEvent("mousedown", down2));
    target.dispatchEvent(new PointerEvent("pointerup", up2));
    target.dispatchEvent(new MouseEvent("mouseup", up2));
    target.dispatchEvent(new MouseEvent("click", up2));
    target.dispatchEvent(new MouseEvent("dblclick", up2));

    this.modifiers?.scheduleConsumeArmed();
  }

  toggleDragLock() {
    if (this._dragLocked) {
      this._releaseDragLock();
    } else {
      this._dragLocked = true;
      this._dragBtnEl?.classList.add("is-active");
      this._cursorEl?.classList.add("is-dragging");
      this._dispatchButtonDown(0);
      this._emit();
    }
  }

  _releaseDragLock() {
    if (!this._dragLocked) return;
    this._dragLocked = false;
    this._dragBtnEl?.classList.remove("is-active");
    this._cursorEl?.classList.remove("is-dragging");
    this._dispatchButtonUp(0, { emitClick: false });
    this._emit();
  }

  /**
   * Dispatch a smooth wheel event under the virtual cursor AND manually scroll
   * scrollable DOM ancestors (since browsers don't natively scroll DOM elements from synthetic WheelEvents).
   * @param {number} deltaX
   * @param {number} deltaY
   */
  _dispatchWheel(deltaX, deltaY) {
    const target = this._getElementUnderCursor();
    if (!target) return;

    const modFlags = this.modifiers?.getEventFlags() ?? {};
    const wheelEvt = new WheelEvent("wheel", {
      bubbles: true,
      cancelable: true,
      composed: true,
      view: window,
      clientX: this.cursorX,
      clientY: this.cursorY,
      deltaX,
      deltaY,
      deltaMode: WheelEvent.DOM_DELTA_PIXEL,
      ...modFlags
    });
    target.dispatchEvent(wheelEvt);

    // If over a scrollable DOM container (sheets, journals, chat log), scroll it directly
    if (target.id !== "board") {
      let node = target;
      while (node && node !== document.body && node !== document.documentElement) {
        if (node instanceof HTMLElement) {
          const style = window.getComputedStyle(node);
          const canScrollY = (style.overflowY === "auto" || style.overflowY === "scroll") && node.scrollHeight > node.clientHeight;
          const canScrollX = (style.overflowX === "auto" || style.overflowX === "scroll") && node.scrollWidth > node.clientWidth;
          if (canScrollY || canScrollX) {
            if (canScrollY) node.scrollTop += deltaY;
            if (canScrollX) node.scrollLeft += deltaX;
            break;
          }
        }
        node = node.parentElement;
      }
    }
  }
}
