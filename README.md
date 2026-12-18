# Foundry Tablet Support

A collection of touch controls, canvas navigation helpers, and performance optimizations for playing and GMing Foundry VTT (v14) on tablets—system-agnostic with built-in Pathfinder 2e party awareness.

See [WIKI.md](WIKI.md) for usage guides, tips, settings, and macro snippets.

## Features

- **Per-Device Auto-Detection:** Automatically enables only on touch-first tablets while staying completely off for desktop mouse/keyboard users, with a 1-click toggle button in Token Controls and per-client settings.
- **Floating Tablet Dock:** Compact, collapsible, draggable bottom bar adapting for GMs and Players with quick access to camera controls, targeting, the trackpad, declutter mode, sticky modifiers, and hotkeys.
- **Virtual Trackpad & Software Cursor:** Bottom-corner mouse pad with an on-screen cursor supporting hover tooltips, tap/double-tap clicks, 2-finger scroll/zoom/right-click, and dedicated L-Click, Drag Lock, 2x, and R-Click buttons.
- **Direct Canvas Touch Gestures:** Two-finger pinch-to-zoom and pan anchored under your fingers, one-finger long-press right-click with a progress ring, and an optional 1-Finger Pan mode. Choose **Both**, **Trackpad Only**, **Gestures Only**, or **Off** in settings.
- **Camera, Fullscreen & UI Declutter:** Smooth Zoom `+/-`, **Fit Scene** (frames the map inside the unobstructed viewport around open sidebars), **Fit Party**, native Fullscreen toggle, and 1-tap Declutter (Zen) mode.
- **PCs & Targeting Menu:** Touch-friendly drawer to Select All PCs, Target All PCs, Target Hostiles, multi-select or multi-target individual tokens without `Shift`-click, center the camera, or open sheets (auto-reads PF2e's Party actor when PF2e is active).
- **Sticky Modifiers & Quick Hotkeys:** Tap-to-arm / double-tap-to-lock `Shift`, `Ctrl`, and `Alt` synced with Foundry's keyboard manager, plus quick buttons for `Esc`, `Ruler`, `Ping Map`, `Rotate ↺/↻`, `Token HUD`, `Fit Windows`, GM `Pause`, and Combat `End Turn`.
- **Window Clamping & Touch Boost:** Automatically keeps character sheets, journals, and dialogs sized and positioned inside the tablet screen, enlarges key UI buttons, and dismisses Foundry's minimum-resolution warning banner.
- **Low-End Tablet Performance Boost:** Toggleable **Balanced (30 FPS)** and **Aggressive (20 FPS)** modes that cap FPS and WebGL resolution, remove heavy CSS blur/shadows, hide weather shaders, and safely restore original client graphics settings when disabled.

## Quick Controls

| Control / Gesture | Action | Where |
| :--- | :--- | :--- |
| Token Controls Tablet Icon | Toggle Tablet Mode on/off for this device | Left Controls |
| 1-Finger Drag / Tap / Double-Tap | Move cursor / Left-click / Double-click | Virtual Trackpad |
| 2-Finger Drag / Tap | Scroll or Zoom / Right-click | Virtual Trackpad |
| **Drag** Button | Toggle drag lock (lift & re-swipe to drag across maps) | Virtual Trackpad |
| 2-Finger Pinch & Drag | Simultaneous pinch-to-zoom and pan | Canvas (`#board`) |
| 1-Finger Long-Press | Right-click (Token HUD / context menu) | Canvas (`#board`) |
| Single-Tap / Double-Tap `Shift`, `Ctrl`, `Alt` | Arm for next click / Lock on until tapped again | Dock Drawer |
| Double-Tap Drag Grip | Snap Dock or Trackpad back to default position | Dock / Trackpad |

## Info & Support

- **Foundry VTT:** v14+
- **System:** System-agnostic (with built-in Pathfinder 2e support)
- **Author:** Aeneas (Joshua Elander)
- **Patreon:** https://patreon.com/AeneasPF2e
- **Ko-fi:** [https://ko-fi.com/aeneas_](https://ko-fi.com/aeneas_)
