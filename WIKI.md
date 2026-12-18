# Foundry Tablet Support — Wiki

A quick, practical guide to each feature, control, setting, and macro helper in **Foundry Tablet Support**.

Every setting is **per-device (client-scoped)** so desktop players in the same Foundry game are never affected. By default, Tablet Mode activates automatically on touch-first tablets (including Android Chrome/Firefox even with "Desktop site" checked) and stays off on desktop mouse/keyboard PCs. You can also toggle it on or off anytime from the tablet icon in **Token Controls** or in Module Settings.

---

## Contents

**Getting Started & Navigation**
1. [Installation & Activation](#1-installation--activation)
2. [Floating Tablet Dock](#2-floating-tablet-dock)
3. [Virtual Trackpad & Software Cursor](#3-virtual-trackpad--software-cursor)
4. [Direct Canvas Touch Gestures](#4-direct-canvas-touch-gestures)

**Canvas, Targeting & Tablet QoL**
5. [Camera, Fullscreen & UI Declutter](#5-camera-fullscreen--ui-declutter)
6. [PCs & Targeting Menu](#6-pcs--targeting-menu)
7. [Sticky Modifiers & Quick Hotkeys](#7-sticky-modifiers--quick-hotkeys)
8. [Window Clamping & Touch Target Boost](#8-window-clamping--touch-target-boost)

**Performance & Reference**
9. [Low-End Tablet Performance Boost](#9-low-end-tablet-performance-boost)
10. [Module Settings](#10-module-settings)
11. [Public API & Macro Snippets](#11-public-api--macro-snippets)

---

## 1. Installation & Activation

- **Local / Development Install:** Copy or symlink this repository folder into your Foundry VTT user data folder as `<FoundryData>/Data/modules/foundry-tablet-support/`, restart Foundry, and enable **Foundry Tablet Support** in **Manage Modules**.
- **Activation Mode:** Defaults to **Auto-Detect Touch / Tablet**, which turns on automatically for Android tablets and touch-first devices while leaving desktop PCs (and mouse-equipped touchscreen laptops) untouched.
- **Manual Toggle:** Click the **tablet icon** in the left **Token Controls** bar, or set **Tablet Mode Activation** to **Always Enabled** or **Disabled** in Module Settings.
- **Testing on a Desktop PC:** Click the Token Controls tablet icon to preview with a mouse, or open Chrome/Edge DevTools (`F12`) and press `Ctrl + Shift + M` (**Toggle Device Toolbar**) to simulate an Android tablet screen and touch events.

---

## 2. Floating Tablet Dock

Appears centered at the bottom of the screen whenever Tablet Mode is active, adapting automatically for both GMs and Players.

- **Primary Bar:** Gives 1-tap access to **Fullscreen**, **Fit Scene**, **Zoom `−` / `+`**, **PCs & Targets** (with live selected/targeted counts), **Trackpad** toggle, **Declutter UI**, **Tools & Keys** drawer, and **Collapse**.
- **Expandable Drawer (`Tools & Keys`):** Opens directly above the dock with Sticky Modifiers (`Shift`, `Ctrl`, `Alt`), Quick Hotkeys, **Perf Boost** switcher, and a shortcut straight to Module Settings. A small amber dot on the drawer icon shows whenever a modifier, ruler, ping mode, or 1-finger pan is active.
- **Move & Collapse:** Drag the left grip handle to reposition the dock anywhere on screen (double-tap the grip to snap back to bottom-center), or tap the chevron button to fold the dock into a small floating circular pill.

---

## 3. Virtual Trackpad & Software Cursor

Toggle from the dock's **Trackpad** button (available when **Pointer & Canvas Navigation Mode** is set to **Both** or **Virtual Trackpad Only**).

- **Why Use It:** Dispatches real mouse/pointer events to both Foundry's WebGL canvas and ApplicationV2 windows, restoring **hover tooltips**, **precise small-button clicks**, **right-click context menus**, and **drag-and-drop**.
- **Touchpad Gestures:**
  - **1-Finger Drag:** Moves the software cursor with velocity acceleration (slow drags for pinpoint accuracy, fast swipes to cross the screen).
  - **1-Finger Tap / Double-Tap:** Left-click / Double-click at the cursor tip.
  - **2-Finger Drag:** Dispatches smooth wheel events—zooms the map over the canvas (or rotates tokens with Sticky `Shift`/`Ctrl`) and scrolls character sheets, journals, and chat logs.
  - **2-Finger Tap:** Right-click at the cursor tip.
- **Dedicated Mouse Buttons:**
  - **L-Click / R-Click:** Standard left and right mouse buttons (hold `L-Click` while sliding on the pad for two-finger dragging).
  - **Drag (Lock):** Holds left mouse button down across finger lifts so you can swipe, lift, and re-swipe to drag tokens or selection boxes all the way across large maps. Tap **Drag** or **L-Click** again to drop.
  - **2x:** Instant double-click at the cursor position.
- **Reposition & Customize:** Drag the trackpad header to move it anywhere, double-tap the header to snap back to its configured corner, or tap the crosshair button to re-center the cursor. Adjust corner (`Bottom Right` / `Bottom Left`), size (`Compact` / `Medium` / `Large`), and sensitivity in Module Settings.

---

## 4. Direct Canvas Touch Gestures

Active directly on the map canvas (`#board`) when **Pointer & Canvas Navigation Mode** is set to **Both** or **Direct Canvas Touch Gestures Only**. Scrollable character sheets, chat logs, and dialogs are left untouched.

- **Two-Finger Pinch & Pan:** Simultaneously pinch to zoom in/out and drag to pan while keeping the map anchored directly under your fingers.
- **One-Finger Long-Press:** Hold one finger still on the canvas (default `450ms`, configurable in settings) to trigger a right-click—opening Token HUDs or context menus—with a radial progress ring and subtle haptic pulse on supported Android devices.
- **1-Finger Pan Mode:** Toggle **1-Finger Pan** in the dock's `Tools & Keys` drawer to pan the map one-handed with a single thumb without accidentally dragging tokens.
- **Mix or Disable:** Switch **Pointer & Canvas Navigation Mode** in Module Settings anytime between **Both**, **Virtual Trackpad Only**, **Direct Canvas Touch Gestures Only**, or **Off (Dock Controls Only)**.

---

## 5. Camera, Fullscreen & UI Declutter

- **Zoom `−` / `+`:** Smoothly zooms the canvas in and out within Foundry's safe zoom bounds.
- **Fit Scene:** Zooms out and centers the entire active scene artwork (`sceneRect`) inside the *unobstructed* tablet frame, automatically compensating for an expanded right sidebar, left controls, top navigation, or the bottom dock.
- **Fit Party:** Frames all visible PC tokens on the current scene with comfortable padding (falls back to Fit Scene if no PCs are placed).
- **Fullscreen:** Uses Android Chrome/Firefox's native Fullscreen API, automatically resizes the WebGL canvas after transition, and optionally collapses the right sidebar to maximize map space.
- **Declutter UI (Zen Mode):** Collapses the sidebar and hides top scene navigation, the macro hotbar, and the player list in one tap while keeping the Tablet Dock accessible. Tap again to restore.

---

## 6. PCs & Targeting Menu

Open from the dock's **PCs & Targets** button. Built as a touch-friendly `ApplicationV2` drawer that updates live as tokens move, take damage, or change selection/target states.

- **Smart Token Discovery:** When **Pathfinder 2e** is active, PCs are pulled directly from the PF2e Party actor (`game.actors.party.members`) alongside player-owned character tokens. In any other game system, it falls back cleanly to player-owned and character tokens.
- **Bulk Actions:**
  - **Select All PCs:** Selects every controllable PC token on the scene without needing `Shift`-click or box selection.
  - **Target All PCs / Target Hostiles:** Instantly targets all visible PCs or hostile tokens (great for AoE buffs, heals, and spells).
  - **Frame Party / Clear Targets / Deselect All:** Quick cleanup and framing buttons.
- **Multi-Select & GM Controls:** Leave **Multi-Select** enabled to toggle individual tokens in and out of your selection with single taps. GMs also get a **Show Hidden** toggle.
- **Per-Token Cards:** Switch between **PCs / Party** and **Other Tokens** to view portraits, HP bars (respecting player permissions), and tap **Select**, **Target** (multi-target friendly), **Center**, or **Sheet**.

---

## 7. Sticky Modifiers & Quick Hotkeys

Located in the dock's expandable `Tools & Keys` drawer:

- **Sticky `Shift`, `Ctrl`, and `Alt`:**
  - **Single-tap** arms a modifier for your next click (amber highlight; auto-releases after the click by default).
  - **Double-tap** locks a modifier on (burgundy/gold highlight) until tapped again.
  - Syncs with both synthetic pointer events and Foundry's `KeyboardManager`, so `Alt` highlights doors/tokens on the map and `Shift` triggers PF2e quick-rolls and multi-targeting. Active modifier badges (`S`, `C`, `A`) also appear beside the Virtual Trackpad cursor.
- **Quick Hotkeys:**
  - **Esc:** Cancels Ping Mode, closes the topmost open window, closes Token HUD, or releases selected tokens.
  - **Ruler:** Toggles Foundry's distance ruler tool on/off.
  - **Ping Map:** Arms one-shot ping mode—your next tap on the canvas pings that location (GMs with Sticky `Shift` armed send a pull-ping). Automatically cancels if you switch scenes.
  - **Rotate `↺` / `↻`:** Rotates selected tokens in `45°` increments on square/gridless maps or `60°` increments on hex grids.
  - **Token HUD:** Opens or closes the Token HUD on your selected (or primary owned) token.
  - **Fit Windows:** Immediately clamps every open window inside the viewport.
  - **Pause (GM Only):** Pauses or resumes the game.
  - **End Turn:** Shown during active combat and highlighted green whenever it is your turn (or for GMs).

---

## 8. Window Clamping & Touch Target Boost

- **Auto-Fit & Clamp Windows:** Watches newly rendered `ApplicationV2` and legacy windows (character sheets, journals, dialogs) and clamps their width, height, and position inside the tablet viewport—including across portrait/landscape orientation changes—so title bars and close (`×`) buttons never go off-screen. Full-width Foundry overlays (like `#pause` and HUDs) are excluded so they are never clipped.
- **Touch Target Boost:** Slightly enlarges window header controls, left Scene Controls buttons, and Token HUD icons while Tablet Mode is active.
- **Suppress Low-Resolution Warning:** Automatically dismisses Foundry's `"minimum screen resolution of 1024px"` notification banner while Tablet Mode is active.

---

## 9. Low-End Tablet Performance Boost

Designed for budget and older Android tablets. Only active while Tablet Mode is turned on, and can be cycled anytime via the **Perf** button in the dock drawer or in Module Settings.

- **Balanced (`30 FPS`, default while Tablet Mode is active):**
  - Caps PIXI `ticker.maxFPS` to **30 FPS** and WebGL `renderer.resolution` to **`1.0x`** (cutting high-DPI pixel fill load by up to 4× immediately without reloading).
  - Strips GPU-heavy CSS `backdrop-filter: blur(...)` and heavy UI box-shadows across Foundry windows, sidebar, chat, and our widgets.
  - Hides the local weather particle shader layer (`canvas.weather`) and lowers blur filter pass quality (`quality = 1`) while keeping fog-of-war intact.
  - Lowers client-scoped Foundry core graphics settings (`performanceMode`, `maxFPS`, `pixelRatioResolutionScaling`, `softShadows`, `noBlur`).
- **Aggressive (`20 FPS`):**
  - Tightens PIXI cap to **20 FPS** and WebGL renderer resolution to **`0.75x`** (with immediate synchronous repaint to avoid resize flicker).
  - Stops decorative CSS transitions and infinite animations cleanly (preventing idle spin/pulse overhead).
  - Also disables client-side `lightAnimation`, `visionAnimation`, and `chatBubblesPan`.
- **Automatic Restore & Browser Storage:** Original client-side Foundry settings are backed up locally before any change and automatically restored whenever you step down a tier, switch Performance Boost to **Off**, or disable Tablet Mode (including recovery on next load if a tab was closed mid-session). Clearing browser **Site Data / Cookies** resets all client settings to Foundry defaults; clearing **Cached Images/Files** alone preserves them.

---

## 10. Module Settings

Found under **Game Settings → Configure Settings → Foundry Tablet Support**. All settings are **client-scoped (per device)** and take effect immediately without refreshing.

| Section | Setting | Default | What It Does |
| :--- | :--- | :--- | :--- |
| **Activation** | Tablet Mode Activation | Auto-Detect | Choose **Auto-Detect Touch / Tablet**, **Always Enabled**, or **Disabled** for this device. |
| **Performance** | Low-End Tablet Performance Boost | Balanced | Choose **Off**, **Balanced (30 FPS, 1x Res, No Blur/Weather)**, or **Aggressive (20 FPS, 0.75x Res, Minimal FX)** while Tablet Mode is active. |
| **Navigation** | Pointer & Canvas Navigation Mode | Both | Choose **Both (Trackpad + Gestures)**, **Virtual Trackpad Only**, **Direct Canvas Touch Gestures Only**, or **Off (Dock Controls Only)**. |
| **Trackpad** | Virtual Trackpad Sensitivity | `1.6` | Adjusts virtual cursor movement speed (`0.5`–`3.5`). |
| **Trackpad** | Virtual Trackpad Corner | Bottom Right | Sets default anchor corner (**Bottom Right** or **Bottom Left**; resets custom drag position when changed). |
| **Trackpad** | Virtual Trackpad Size | Medium | Sets touch surface size (**Compact**, **Medium**, or **Large**). |
| **Gestures** | Long-Press Right-Click Delay (ms) | `450ms` | Hold time (`250`–`900ms`) for 1-finger canvas right-click. |
| **Windows & UI** | Auto-Fit & Clamp Windows to Screen | On | Keeps opened sheets, journals, and dialogs sized and positioned inside the tablet viewport. |
| **Windows & UI** | Suppress Low-Resolution Warning | On | Dismisses Foundry's minimum screen resolution warning banner in Tablet Mode. |
| **Windows & UI** | Auto-Collapse Sidebar in Fullscreen | On | Collapses the right sidebar automatically when entering Fullscreen mode. |
| **Windows & UI** | Enlarge Touch Targets | On | Enlarges window header buttons, Scene Controls, and Token HUD icons while Tablet Mode is active. |
| **Modifiers** | Auto-Release Sticky Modifiers After Click | On | Single-tap arms `Shift`/`Ctrl`/`Alt` for one click; double-tap locks on until tapped again. |

---

## 11. Public API & Macro Snippets

Every core action is exposed on `game.modules.get("foundry-tablet-support")?.api` for custom hotbar macros or third-party integrations:

```js
const fts = game.modules.get("foundry-tablet-support")?.api;

// Activation, Input & Performance
fts?.toggleTabletMode();                  // Toggle Tablet Mode on/off for this device
fts?.setInputMode("both");                // "both" | "trackpad" | "gestures" | "off"
fts?.setPerformanceBoost("balanced");     // "off" | "balanced" | "aggressive"
fts?.cyclePerformanceBoost();             // Cycle Off -> Balanced -> Aggressive

// Camera, Fullscreen & UI
fts?.toggleFullscreen();                  // Enter / exit Fullscreen
fts?.toggleDeclutter();                   // Toggle Zen / Declutter UI mode
fts?.fitScene();                          // Fit entire scene to unobstructed tablet frame
fts?.fitParty();                          // Frame all visible PC tokens
fts?.centerOnToken();                     // Center camera on primary/controlled token
fts?.zoomIn();                            // Smooth zoom in
fts?.zoomOut();                           // Smooth zoom out
fts?.clampAllWindows();                   // Clamp all open windows into the viewport

// Trackpad, Gestures & Hotkeys
fts?.toggleTrackpad();                    // Show / hide Virtual Trackpad
fts?.toggleSingleFingerPan();             // Toggle 1-Finger Pan mode
fts?.toggleRuler();                       // Toggle Foundry Ruler tool
fts?.togglePingMode();                    // Arm / cancel one-shot Map Ping
fts?.rotateTokens(45);                    // Rotate controlled tokens (+45° / -45°, auto-60° on hex)
fts?.openTokenHUD();                      // Toggle Token HUD on selected token
fts?.triggerEscape();                     // Close topmost window or deselect
fts?.toggleModifier("shift");             // "shift" | "ctrl" | "alt"
fts?.clearModifiers();                    // Release all sticky modifiers

// PCs & Targeting
fts?.togglePartyMenu();                   // Open / close PCs & Targeting drawer
fts?.selectAllPCs();                      // Select all controllable PC tokens
fts?.targetAllPCs();                      // Target all visible PC tokens
fts?.targetHostiles();                    // Target all visible hostile tokens
fts?.clearTargets();                      // Clear all targets
```
