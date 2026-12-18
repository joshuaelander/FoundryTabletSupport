# Foundry Tablet Support

A **Foundry VTT v14+** module designed to make playing and GMing comfortable on **Android tablets** (Chrome / Firefox) and other touchscreens. System-agnostic out of the box, with built-in **Pathfinder 2e (PF2e)** party roster awareness.

## Features

### Pointer & Canvas Navigation (Configurable per Device)
In **Module Settings → Pointer & Canvas Navigation Mode**, each user chooses what fits their device best:
- **Both (Virtual Trackpad + Touch Gestures)** *(Default)*
- **Virtual Trackpad Only**
- **Direct Canvas Touch Gestures Only**
- **Off (Dock Controls Only)**

#### Virtual Trackpad
- Floating bottom-corner mouse pad (configurable corner, size, and sensitivity, plus draggable anywhere).
- Moves a visible software cursor with velocity acceleration and dispatches real mouse/pointer/wheel events to both the PIXI canvas and ApplicationV2 UI windows — restoring **hover tooltips**, **precise clicks**, **right-click menus**, and **drag-and-drop**.
- **1-finger drag** moves the cursor, **1-finger tap** left-clicks, **double-tap** double-clicks, **2-finger tap** right-clicks, and **2-finger drag** scrolls sheets/chat or zooms the map (or rotates tokens with Shift/Ctrl).
- Dedicated **L-Click**, **Drag Lock** (supports lifting & re-swiping to drag tokens across large maps), **2x**, and **R-Click** buttons.

#### Direct Canvas Touch Gestures
- **Two-finger pinch-to-zoom & pan** anchored smoothly under your fingers.
- **One-finger long-press** triggers a right-click (Token HUD / context menu) with a radial progress indicator.
- **1-Finger Pan toggle** in the dock drawer for one-handed map panning.

### Camera, Fullscreen & UI Declutter
- **Fullscreen Toggle** (Android Chrome & Firefox native Fullscreen API, optional auto-collapse of the sidebar, automatic canvas resize sync).
- **Fit Scene to Frame**: zooms out and centers the active scene artwork inside the *unobstructed* viewport (compensating for open sidebars/toolbars).
- **Zoom In / Zoom Out** buttons and **Fit Party** (frames all PC tokens).
- **Declutter (Zen) Mode**: collapses the sidebar and hides top scene navigation, macro hotbar, and player list in one tap.

### PCs & Targeting Drawer
- Touch-friendly `ApplicationV2` drawer for both GMs and Players without needing `Shift`-click.
- **One-tap Bulk Actions:** Select All PCs, Target All PCs, Target Hostiles, Frame Party, Clear Targets, Deselect All.
- **Per-Token Cards:** Toggle multi-select, toggle multi-target, center camera, or open the actor sheet.
- Automatically reads PF2e's **Party Actor** (`game.actors.party.members`) when Pathfinder 2e is active, and falls back to player-owned / character tokens in any other system.

### Sticky Modifiers, Quick Hotkeys & Window Clamping
- **Sticky `Shift` / `Ctrl` / `Alt`**: tap once to arm for the next click (auto-releases by default), or double-tap to lock on until tapped again. Syncs with Foundry's `KeyboardManager` so `Alt` highlights doors/tokens and `Shift` triggers PF2e quick-rolls & multi-targeting.
- **Quick Hotkeys**: `Esc` (closes topmost window or deselects), `Ruler`, `Ping Map` (GM + Shift = pull-ping), `Rotate ↺/↻` (45° square / 60° hex), `Token HUD`, `Fit Windows`, GM `Pause`, and Combat `End Turn`.
- **Auto-Fit & Clamp Windows**: keeps opened character sheets, journals, and dialogs sized and positioned inside the tablet screen so close buttons are never unreachable, plus suppresses Foundry's minimum-resolution warning banner.

### Low-End Tablet Performance Boost
Automatically enabled in **Balanced** mode whenever Tablet Mode turns on (and cycled anytime from the dock's **Perf** button or **Module Settings → Low-End Tablet Performance Boost**):
- **Balanced (`30 FPS`, default when active):** Caps PIXI framerate to 30 FPS and WebGL renderer resolution to `1.0x` (avoiding 4× high-DPI pixel fill overhead on Android tablets), strips heavy CSS `backdrop-filter: blur(...)` and UI shadows, hides weather particle shaders, lowers blur filter passes, and lowers client-scoped Foundry performance settings.
- **Aggressive (`20 FPS`):** Tightens PIXI framerate to 20 FPS and renderer resolution to `0.75x`, disables decorative UI transitions/animations, and disables client-local light/vision animations.
- **Safe Automatic Restore:** Backs up each user's original client-side Foundry performance settings before modifying them and automatically restores them when Performance Boost or Tablet Mode is turned off.

## Installation (Foundry VTT v14)

### Local / Development Install
Copy or symlink this repository folder into your Foundry VTT user data `modules` directory as:
```text
<FoundryData>/Data/modules/foundry-tablet-support/
```
Restart Foundry VTT (or refresh Setup), then enable **Foundry Tablet Support** in your world's **Manage Modules** menu.

### Quick Activation & Testing on a Desktop PC
- By default (`Auto-Detect Touch / Tablet`), Tablet Mode enables automatically **only** on touch-first tablets (staying completely off for desktop mouse/keyboard users, including touchscreen laptops with a mouse).
- You can force it **Enabled** or **Disabled** per device via the **tablet icon button** in the left **Token Controls** toolbar or in **Module Settings → Foundry Tablet Support**.
- **Tip for testing on a PC:** Open Chrome/Edge DevTools (`F12`) and press `Ctrl+Shift+M` (**Toggle Device Toolbar**) to simulate an Android tablet viewport and touch input right on your desktop.

## Public API & Macro Snippets

Every core action is exposed on `game.modules.get("foundry-tablet-support").api` for hotbar macros:

```js
const fts = game.modules.get("foundry-tablet-support")?.api;

fts?.toggleFullscreen();   // Enter / exit Fullscreen
fts?.fitScene();           // Fit entire scene to tablet frame
fts?.fitParty();           // Frame all PC tokens
fts?.zoomIn();             // Smooth zoom in
fts?.zoomOut();            // Smooth zoom out
fts?.toggleDeclutter();    // Toggle Zen / Declutter UI mode
fts?.toggleTrackpad();     // Show / hide Virtual Trackpad
fts?.togglePartyMenu();    // Open / close PCs & Targeting drawer
fts?.selectAllPCs();       // Select all controllable PC tokens
fts?.targetAllPCs();       // Target all visible PC tokens
fts?.clearTargets();       // Clear all targets
fts?.clampAllWindows();    // Fit all open sheets inside the viewport
fts?.setInputMode("both"); // "both" | "trackpad" | "gestures" | "off"
fts?.setPerformanceBoost("balanced"); // "off" | "balanced" | "aggressive"
fts?.cyclePerformanceBoost();         // Cycle Off -> Balanced -> Aggressive
```
