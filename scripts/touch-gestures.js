import { MODULE_ID, SETTINGS, getSetting } from "./settings.js";

/**
 * Direct Canvas Touch Gestures Engine (Android Chrome / Firefox / touch tablets).
 * - Two-finger simultaneous pinch-to-zoom & pan anchored directly under the fingers
 * - One-finger long-press -> right-click (Token HUD, context menus) with visual ring
 * - Optional one-finger pan lock mode for effortless one-handed map navigation
 *
 * Strictly listens to `pointerType === "touch"` on `#board`, leaving desktop mice,
 * our Virtual Trackpad's synthetic mouse events, and scrollable UI sheets completely untouched.
 */
export class CanvasTouchGestures {
  /**
   * @param {import("./modifiers.js").StickyModifierManager} modifiers
   * @param {import("./camera.js").CameraAndViewportController} camera
   */
  constructor(modifiers, camera) {
    this.modifiers = modifiers;
    this.camera = camera;

    this._enabled = false;
    this._boardEl = null;
    this._ringEl = null;
    this._singleFingerPan = false;
    this._listeners = new Set();

    /** @type {Map<number, { x: number, y: number, startX: number, startY: number }>} */
    this._touches = new Map();

    // Pinch-zoom & 2-finger pan state
    this._pinchActive = false;
    this._pinchInitDist = 1;
    this._pinchInitScale = 1;
    this._pinchWorldAnchor = null;
    this._pendingPanFrame = null;
    this._pendingPanTarget = null;
    this._suppressUntil = 0;

    // 1-finger pan state
    this._oneFingerPanStart = null;

    // Long-press right-click state
    this._longPressTimer = null;
    this._longPressPointerId = null;
    this._longPressFired = false;
    this._synthesizingCancel = false;

    this._onPointerDown = this._handlePointerDown.bind(this);
    this._onPointerMove = this._handlePointerMove.bind(this);
    this._onPointerUp = this._handlePointerUp.bind(this);
    this._onContextMenu = this._handleContextMenu.bind(this);
  }

  subscribe(fn) {
    this._listeners.add(fn);
    return () => this._listeners.delete(fn);
  }

  _emit() {
    const state = {
      enabled: this._enabled,
      singleFingerPan: this._singleFingerPan
    };
    for (const fn of this._listeners) {
      try {
        fn(state);
      } catch (err) {
        console.warn(`${MODULE_ID} | Touch gesture subscriber error:`, err);
      }
    }
  }

  isEnabled() {
    return this._enabled;
  }

  isSingleFingerPanActive() {
    return this._singleFingerPan;
  }

  toggleSingleFingerPan(force = undefined) {
    const next = typeof force === "boolean" ? force : !this._singleFingerPan;
    this._singleFingerPan = next;
    document.body.classList.toggle("fts-one-finger-pan", next && this._enabled);
    this._emit();
  }

  enable() {
    if (this._enabled) {
      this.reattachToBoard();
      return;
    }
    this._enabled = true;
    this._ensureRingDOM();
    this.reattachToBoard();
    document.body.classList.toggle("fts-one-finger-pan", this._singleFingerPan);
    this._emit();
  }

  disable() {
    if (!this._enabled) return;
    this._enabled = false;
    this._detachFromBoard();
    this._cancelLongPress();
    this._touches.clear();
    this._pinchActive = false;
    this._oneFingerPanStart = null;
    if (this._pendingPanFrame) {
      cancelAnimationFrame(this._pendingPanFrame);
      this._pendingPanFrame = null;
    }
    this._pendingPanTarget = null;
    this._ringEl?.remove();
    this._ringEl = null;
    document.body.classList.remove("fts-one-finger-pan");
    this._emit();
  }

  /**
   * Attach (or re-attach after scene change) to `#board`.
   */
  reattachToBoard() {
    if (!this._enabled) return;
    const board = canvas?.app?.canvas || canvas?.app?.view || document.getElementById("board");
    if (!board || board === this._boardEl) return;

    this._detachFromBoard();
    this._boardEl = board;
    this._boardEl.style.touchAction = "none";

    // Capture phase so multi-touch & 1-finger pan cleanly intercept before PIXI
    this._boardEl.addEventListener("pointerdown", this._onPointerDown, true);
    window.addEventListener("pointermove", this._onPointerMove, true);
    window.addEventListener("pointerup", this._onPointerUp, true);
    window.addEventListener("pointercancel", this._onPointerUp, true);
    this._boardEl.addEventListener("contextmenu", this._onContextMenu, true);
  }

  _detachFromBoard() {
    if (!this._boardEl) return;
    this._boardEl.style.touchAction = "";
    this._boardEl.removeEventListener("pointerdown", this._onPointerDown, true);
    window.removeEventListener("pointermove", this._onPointerMove, true);
    window.removeEventListener("pointerup", this._onPointerUp, true);
    window.removeEventListener("pointercancel", this._onPointerUp, true);
    this._boardEl.removeEventListener("contextmenu", this._onContextMenu, true);
    this._boardEl = null;
  }

  _ensureRingDOM() {
    if (this._ringEl) return;
    const ring = document.createElement("div");
    ring.id = "fts-longpress-ring";
    ring.className = "fts-ui fts-longpress-ring";
    document.body.appendChild(ring);
    this._ringEl = ring;
  }

  _handleContextMenu(event) {
    // Suppress Android browser's native touch context menu ("Save image") on the WebGL canvas,
    // while allowing our own synthetic mouse contextmenu events to reach Foundry.
    if (event.isTrusted && event.pointerType !== "mouse") {
      event.preventDefault();
    }
  }

  _handlePointerDown(event) {
    if (!this._enabled || event.pointerType !== "touch") return;
    if (!canvas?.ready) return;

    // Ignore touches while Ping Mode is active (let hotkeys handle it)
    if (document.body.classList.contains("fts-ping-mode")) return;

    this._touches.set(event.pointerId, {
      x: event.clientX,
      y: event.clientY,
      startX: event.clientX,
      startY: event.clientY
    });

    // Two or more fingers -> start simultaneous pinch-zoom & pan
    if (this._touches.size >= 2) {
      this._cancelLongPress();
      this._oneFingerPanStart = null;
      this._beginPinchPan();
      event.preventDefault();
      event.stopPropagation();
      return;
    }

    // Brief suppression immediately after finishing a 2-finger pinch
    if (performance.now() < this._suppressUntil) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }

    // Optional 1-Finger Pan Mode
    if (this._singleFingerPan) {
      this._beginOneFingerPan(event.clientX, event.clientY);
      event.preventDefault();
      event.stopPropagation();
      return;
    }

    // Normal 1-finger touch: let PIXI handle tap/drag, while arming long-press right-click
    this._startLongPress(event.pointerId, event.clientX, event.clientY);
  }

  _handlePointerMove(event) {
    if (!this._enabled || event.pointerType !== "touch") return;
    const tracked = this._touches.get(event.pointerId);
    if (!tracked) return;

    tracked.x = event.clientX;
    tracked.y = event.clientY;

    if (this._pinchActive && this._touches.size >= 2) {
      event.preventDefault();
      event.stopPropagation();
      this._updatePinchPan();
      return;
    }

    if (this._singleFingerPan && this._oneFingerPanStart && this._touches.size === 1) {
      event.preventDefault();
      event.stopPropagation();
      this._updateOneFingerPan(event.clientX, event.clientY);
      return;
    }

    if (this._longPressPointerId === event.pointerId) {
      const dist = Math.hypot(event.clientX - tracked.startX, event.clientY - tracked.startY);
      if (dist > 12) {
        this._cancelLongPress();
      }
    }

    if (this._longPressFired) {
      event.preventDefault();
      event.stopPropagation();
    }
  }

  _handlePointerUp(event) {
    if (!this._enabled || event.pointerType !== "touch") return;
    if (this._synthesizingCancel) return;
    if (!this._touches.has(event.pointerId)) return;

    const wasPinching = this._pinchActive;
    const wasOneFingerPan = Boolean(this._oneFingerPanStart);
    const wasLongPressFired = this._longPressFired && this._longPressPointerId === event.pointerId;

    this._touches.delete(event.pointerId);

    if (this._longPressPointerId === event.pointerId) {
      this._cancelLongPress();
    }

    if (wasPinching) {
      event.preventDefault();
      event.stopPropagation();
      if (this._touches.size < 2) {
        this._pinchActive = false;
        this._pinchWorldAnchor = null;
        this._suppressUntil = performance.now() + 240;
      }
      return;
    }

    if (wasOneFingerPan) {
      event.preventDefault();
      event.stopPropagation();
      if (this._touches.size === 0) {
        this._oneFingerPanStart = null;
      }
      return;
    }

    if (wasLongPressFired) {
      this._longPressFired = false;
      event.preventDefault();
      event.stopPropagation();
    }
  }

  _beginPinchPan() {
    const pts = Array.from(this._touches.values());
    if (pts.length < 2 || !canvas?.ready || !this._boardEl) return;

    const p1 = pts[0];
    const p2 = pts[1];
    const midX = (p1.x + p2.x) / 2;
    const midY = (p1.y + p2.y) / 2;
    const dist = Math.max(10, Math.hypot(p2.x - p1.x, p2.y - p1.y));

    let worldAnchor;
    if (typeof canvas.canvasCoordinatesFromClient === "function") {
      worldAnchor = canvas.canvasCoordinatesFromClient({ x: midX, y: midY });
    } else {
      const rect = this._boardEl.getBoundingClientRect();
      worldAnchor = canvas.stage.worldTransform.applyInverse({
        x: midX - rect.left,
        y: midY - rect.top
      });
    }

    this._pinchActive = true;
    this._pinchInitDist = dist;
    this._pinchInitScale = canvas.stage?.scale?.x || 1;
    this._pinchWorldAnchor = { x: worldAnchor.x, y: worldAnchor.y };

    // Cancel any active single-finger PIXI drag using the real first touch pointerId
    // so pinching never drags a token while keeping our own touch Map intact.
    const firstPointerId = this._touches.keys().next().value;
    if (firstPointerId !== undefined) {
      this._synthesizingCancel = true;
      try {
        this._boardEl.dispatchEvent(new PointerEvent("pointercancel", {
          bubbles: true,
          pointerId: firstPointerId,
          pointerType: "touch"
        }));
      } catch {
        // Ignore synthetic cancel issues
      } finally {
        this._synthesizingCancel = false;
      }
    }
  }

  _updatePinchPan() {
    if (!this._pinchActive || !this._pinchWorldAnchor || !this._boardEl || !canvas?.ready) return;
    const pts = Array.from(this._touches.values());
    if (pts.length < 2) return;

    const p1 = pts[0];
    const p2 = pts[1];
    const midX = (p1.x + p2.x) / 2;
    const midY = (p1.y + p2.y) / 2;
    const dist = Math.max(10, Math.hypot(p2.x - p1.x, p2.y - p1.y));

    const { min, max } = this.camera.getZoomBounds();
    const scaleRatio = dist / this._pinchInitDist;
    const newScale = Math.max(min, Math.min(max, this._pinchInitScale * scaleRatio));

    const rect = this._boardEl.getBoundingClientRect();
    const dxScreen = (midX - rect.left) - (rect.width / 2);
    const dyScreen = (midY - rect.top) - (rect.height / 2);

    const targetX = this._pinchWorldAnchor.x - (dxScreen / newScale);
    const targetY = this._pinchWorldAnchor.y - (dyScreen / newScale);

    this._schedulePan({ x: targetX, y: targetY, scale: newScale });
  }

  _beginOneFingerPan(clientX, clientY) {
    if (!canvas?.ready) return;
    const pivot = canvas.stage?.pivot;
    const scale = canvas.stage?.scale?.x || 1;
    this._oneFingerPanStart = {
      clientX,
      clientY,
      worldX: pivot?.x ?? 0,
      worldY: pivot?.y ?? 0,
      scale
    };
  }

  _updateOneFingerPan(clientX, clientY) {
    if (!this._oneFingerPanStart || !canvas?.ready) return;
    const s = this._oneFingerPanStart;
    const dx = (clientX - s.clientX) / s.scale;
    const dy = (clientY - s.clientY) / s.scale;
    this._schedulePan({
      x: s.worldX - dx,
      y: s.worldY - dy,
      scale: s.scale
    });
  }

  _schedulePan(view) {
    this._pendingPanTarget = view;
    if (this._pendingPanFrame) return;
    this._pendingPanFrame = requestAnimationFrame(() => {
      this._pendingPanFrame = null;
      if (this._pendingPanTarget && canvas?.ready) {
        canvas.pan(this._pendingPanTarget);
      }
      this._pendingPanTarget = null;
    });
  }

  _startLongPress(pointerId, clientX, clientY) {
    this._cancelLongPress();
    this._longPressPointerId = pointerId;
    this._longPressFired = false;

    const duration = Math.max(200, Number(getSetting(SETTINGS.LONG_PRESS_DURATION, 450)) || 450);

    // Show radial ring animation at touch point
    if (this._ringEl) {
      this._ringEl.style.left = `${Math.round(clientX)}px`;
      this._ringEl.style.top = `${Math.round(clientY)}px`;
      this._ringEl.style.setProperty("--fts-lp-duration", `${duration}ms`);
      this._ringEl.classList.remove("is-active");
      void this._ringEl.offsetWidth;
      this._ringEl.classList.add("is-active");
    }

    this._longPressTimer = setTimeout(() => {
      this._longPressTimer = null;
      this._hideRing();
      if (!this._touches.has(pointerId) || this._pinchActive) return;

      this._longPressFired = true;
      navigator.vibrate?.(18);
      this._fireRightClickAt(clientX, clientY);
    }, duration);
  }

  _cancelLongPress() {
    if (this._longPressTimer) {
      clearTimeout(this._longPressTimer);
      this._longPressTimer = null;
    }
    this._longPressPointerId = null;
    this._hideRing();
  }

  _hideRing() {
    this._ringEl?.classList.remove("is-active");
  }

  _fireRightClickAt(clientX, clientY) {
    const target = this._boardEl || document.elementFromPoint(clientX, clientY);
    if (!target) return;

    const modFlags = this.modifiers?.getEventFlags() ?? {};
    const common = {
      bubbles: true,
      cancelable: true,
      composed: true,
      view: window,
      clientX,
      clientY,
      screenX: clientX,
      screenY: clientY,
      button: 2,
      pointerId: 1,
      pointerType: "mouse",
      isPrimary: true,
      ...modFlags
    };

    target.dispatchEvent(new PointerEvent("pointerdown", { ...common, buttons: 2 }));
    target.dispatchEvent(new MouseEvent("mousedown", { ...common, buttons: 2 }));
    target.dispatchEvent(new PointerEvent("pointerup", { ...common, buttons: 0 }));
    target.dispatchEvent(new MouseEvent("mouseup", { ...common, buttons: 0 }));
    target.dispatchEvent(new MouseEvent("contextmenu", { ...common, buttons: 0 }));

    this.modifiers?.scheduleConsumeArmed();
  }
}
