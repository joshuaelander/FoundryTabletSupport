# Foundry VTT v14 & PF2e Module Development Reference

> **Target Platform:** Foundry Virtual Tabletop v14+  
> **Target System:** Pathfinder 2e (PF2e)  
> **Module ID:** `pf2e-awesome-gm-utilities`  
> **Scope:** Architecture guidelines, ApplicationV2 best practices, hook signature changes, audio subsystem implementation, and PF2e UI styling.  
> **Supplementary Reference:** See [FOUNDRY_V14_SUPPLEMENTARY_DEV_GUIDE.md](FOUNDRY_V14_SUPPLEMENTARY_DEV_GUIDE.md) for canvas interaction layers, SceneControls architecture, mouse interaction state machines, token hover isolation, map pins/scene links, party placement math, and subsystem tracker rules.

---

## Table of Contents
1. [Foundry v14 ApplicationV2 Architecture](#1-foundry-v14-applicationv2-architecture)
2. [Critical v14 Hook Signature & DOM Changes](#2-critical-v14-hook-signature--dom-changes)
3. [Audio Subsystem Deep Dive](#3-audio-subsystem-deep-dive)
4. [Pathfinder 2e (PF2e) Design & System Integration](#4-pathfinder-2e-pf2e-design--system-integration)
5. [Settings, Persistence, and Macros](#5-settings-persistence-and-macros)
6. [Resilient Component Checklist](#6-resilient-component-checklist)
7. [Scene Management & Navigation in Foundry v14](#7-scene-management--navigation-in-foundry-v14)
8. [Subsystem Trackers, Clocks & Affliction Stages](#8-subsystem-trackers-clocks--affliction-stages)
9. [Supplementary Canvas & UI Reference Guide](FOUNDRY_V14_SUPPLEMENTARY_DEV_GUIDE.md)

---

## 1. Foundry v14 ApplicationV2 Architecture

Foundry v14 shifts the default application framework from legacy `Application` / `FormApplication` to the modern `foundry.applications.api.ApplicationV2` (or `HandlebarsApplicationMixin(ApplicationV2)`).

### 1.1 Base Configuration (`DEFAULT_OPTIONS`)
In ApplicationV2, options are defined via static getters returning deep-merged objects:

```javascript
const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

export class MyCustomApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "my-custom-app",
    tag: "div",
    classes: ["pf2e-gm-utility", "my-app-window"],
    window: {
      title: "PF2E_GM_UTILS.MyTitle",
      icon: "fa-solid fa-toolbox",
      resizable: true,
      controls: []
    },
    position: {
      width: 520,
      height: "auto",
      left: 140,
      top: 100
    },
    actions: {
      myAction: MyCustomApp._onMyAction
    }
  };

  static PARTS = {
    main: {
      template: "modules/pf2e-awesome-gm-utilities/templates/my-app.hbs"
    }
  };
}
```

### 1.2 Data Preparation
- ApplicationV2 replaces `getData()` with `async _prepareContext(options)`.
- Always return a plain JavaScript object containing the variables required by Handlebars templates.
- Ensure all localization strings are passed or translated via the Handlebars `{{localize "KEY"}}` helper.

```javascript
async _prepareContext(options = {}) {
  return {
    items: this.getItems(),
    activeId: this.currentId,
    isGM: game.user.isGM
  };
}
```

### 1.3 ApplicationV2 `render()` Signature Trap
**Pitfall:** In legacy Foundry, calling `this.render(false)` would refresh an open window without forcing re-initialization. In ApplicationV2, `render(options = {})` expects an options object. Calling `this.render(false)` assigns `false` to the `options` parameter, causing internal type errors when Foundry tries to read properties off `options`.

**Solution:** Always normalize incoming arguments or guard the `render` method:

```javascript
render(options = {}, _legacyOptions = {}) {
  // Gracefully handle legacy boolean invocations like this.render(false) or this.render(true)
  if (typeof options === "boolean") {
    options = { force: options };
  }
  return super.render(options, _legacyOptions);
}
```

### 1.4 Native DOM Lifecycle (`_onRender` vs `activateListeners`)
- ApplicationV2 uses `_onRender(context, options)` instead of `activateListeners(html)`.
- The element provided is a **native `HTMLElement`**, not a jQuery wrapper (`$(html)`).
- Clean up any active intervals, timers, or event listeners inside `_onClose(options)` to prevent memory leaks and zombie tickers.

```javascript
_onRender(context, options) {
  super._onRender(context, options);
  const root = this.element;
  if (!root) return;

  // Use native queries
  const buttons = root.querySelectorAll(".action-btn");
  buttons.forEach(btn => {
    btn.addEventListener("click", this._onButtonClick.bind(this));
  });
}

_onClose(options) {
  // Always clear intervals on window close
  if (this._pollingInterval) {
    clearInterval(this._pollingInterval);
    this._pollingInterval = null;
  }
  super._onClose(options);
### 1.5 Window Header Controls, Popouts, and Escape Handling
1. **Native Detach / Popout Button:** In Foundry v14, native window detachment is built into `ApplicationV2`. Never set `controls: []` on `DEFAULT_OPTIONS.window` — doing so overrides Foundry's default controls and removes the native popout button!
2. **Action Listener Hijacking Pitfall:** In `_onRender(context, options)`, calling `root.querySelectorAll("[data-action]")` will match the window header's native `<button data-action="close">` and `<button data-action="popout">`. If your handler calls `event.stopPropagation()`, it will silence the close and detach buttons!
   - **Solution:** Always scope custom action listeners strictly to the inner template container:
     ```javascript
     const container = root.querySelector(".my-app-container") || root;
     container.querySelectorAll("[data-action]").forEach(...);
     ```
3. **Closing on Escape:** Add a window keydown listener during `_onRender` and clean it up in `_onClose`:
   ```javascript
   if (!this._onKeyDownBound) {
     this._onKeyDownBound = (e) => {
       if (e.key === "Escape" && this.rendered) {
         e.preventDefault();
         this.close();
       }
     };
     window.addEventListener("keydown", this._onKeyDownBound);
   }
   ```

---


## 2. Critical v14 Hook Signature & DOM Changes

### 2.1 `getSceneControlButtons` Hook
In Foundry v14 with ApplicationV2 Scene Controls, the `controls` parameter passed to `getSceneControlButtons` is an **`Object` (Record) or `Map`**, NOT an `Array`.

❌ **Broken in v14:**
```javascript
Hooks.on("getSceneControlButtons", (controls) => {
  // Throws: TypeError: controls.find is not a function
  const notes = controls.find(c => c.name === "notes");
  notes.tools.push({ ... });
});
```

✅ **Universal v14 Compatibility Pattern:**
```javascript
Hooks.on("getSceneControlButtons", (controls) => {
  if (!game.user.isGM) return;

  // 1. Helper to find a control regardless of Array, Map, or Object
  const findControl = (name) => {
    if (Array.isArray(controls)) {
      return controls.find(c => c.name === name);
    }
    if (controls instanceof Map) {
      return controls.get(name);
    }
    if (controls && typeof controls === "object") {
      return controls[name] || Object.values(controls).find(c => c.name === name);
    }
    return null;
  };

  const targetControl = findControl("sounds") || findControl("notes") || findControl("token");
  if (!targetControl) return;

  const newTool = {
    name: "pf2e-gm-utility-tool",
    title: "PF2E_GM_UTILS.ToolTitle",
    icon: "fa-solid fa-toolbox",
    button: true,
    visible: true,
    onClick: () => myUtilityApp.toggle()
  };

  // 2. Helper to insert tool regardless of Array, Map, or Object
  if (Array.isArray(targetControl.tools)) {
    targetControl.tools.push(newTool);
  } else if (targetControl.tools instanceof Map) {
    targetControl.tools.set(newTool.name, newTool);
  } else if (targetControl.tools && typeof targetControl.tools === "object") {
    targetControl.tools[newTool.name] = newTool;
  }
});
```

### 2.2 Sidebar & App Render Hooks (`renderPlaylistDirectory`, etc.)
In Foundry v14 ApplicationV2, the `html` argument provided in render hooks is a **native `HTMLElement`**, not a jQuery collection. Calling `.find()` on `html` will crash.

❌ **Broken in v14:**
```javascript
Hooks.on("renderPlaylistDirectory", (app, html) => {
  // Throws: TypeError: html.find is not a function
  const header = html.find(".directory-header");
});
```

✅ **Native DOM Pattern:**
```javascript
Hooks.on("renderPlaylistDirectory", (app, html) => {
  if (!game.user.isGM) return;

  // Support both native HTMLElement and legacy jQuery
  const root = html instanceof HTMLElement ? html : (html?.[0] || document.querySelector("#playlists"));
  if (!root) return;

  // Prevent duplicate insertion
  if (root.querySelector(".my-injected-btn")) return;

  const headerActions = root.querySelector(".header-actions") || root.querySelector(".directory-header");
  if (!headerActions) return;

  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "my-injected-btn";
  btn.innerHTML = `<i class="fa-solid fa-bolt"></i> Quick Tool`;
  btn.addEventListener("click", (e) => {
    e.preventDefault();
    myUtilityApp.toggle();
  });

  headerActions.appendChild(btn);
});
```

---

## 3. Audio Subsystem Deep Dive

### 3.1 Live World Audio vs. Private Auditioning
- **Live World Audio**: Distributed across all connected clients via `PlaylistSound` documents. Synchronized via Foundry's web socket backend and `sound.startTime`.
- **Private Auditioning (Sample Mode)**: Played strictly on the GM's local client using an isolated `foundry.audio.Sound` or HTML5 `AudioContext`. Must never emit socket events or alter `PlaylistSound` document state.

### 3.2 True Pause vs. Stop in Foundry Playlists
Foundry core's `playlist.stopSound(soundDoc)` completely halts playback and resets the track position to `0`. There is no built-in single `playlist.pauseSound()` method in older APIs.

To implement **true pause and resume** without resetting track position:

```javascript
// --- PAUSE ---
async function pausePlaylistSound(playlist, soundDoc) {
  const currentPos = soundDoc.sound?.currentTime || 0;
  
  // 1. Pause the underlying Web Audio / HTML5 audio node directly
  if (soundDoc.sound) {
    soundDoc.sound.pause();
  }

  // 2. Persist the paused timestamp on the document
  await soundDoc.update({
    playing: false,
    pausedTime: currentPos
  });
}

// --- RESUME ---
async function resumePlaylistSound(playlist, soundDoc) {
  // Foundry natively inspects soundDoc.pausedTime when playSound is called
  await playlist.playSound(soundDoc);
}
```

### 3.3 Audio Seeking & Dynamic Timestamp Synchronization
Foundry's `foundry.audio.Sound` calculates `sound.currentTime` dynamically:
$$\text{currentTime} = \text{sound.context.currentTime} - \text{sound.startTime}$$

If you change playback time via `element.currentTime = targetSeconds`, you **must** also synchronize `sound.startTime`. Otherwise, `sound.currentTime` will immediately recalculate back to the desynchronized Web Audio time.

```javascript
function seekLiveSound(soundDoc, targetSeconds) {
  const sound = soundDoc.sound;
  if (!sound) return;

  const duration = sound.duration || 0;
  const clampedTarget = Math.max(0, Math.min(targetSeconds, duration));

  // 1. Update the underlying media element if present
  if (sound.element) {
    sound.element.currentTime = clampedTarget;
  }

  // 2. Synchronize Foundry's internal Web Audio start timestamp
  if (sound.context && typeof sound.context.currentTime === "number") {
    sound.startTime = sound.context.currentTime - clampedTarget;
  }

  // 3. Update paused state offset if track is currently paused
  if (!soundDoc.playing) {
    soundDoc.update({ pausedTime: clampedTarget });
  }
}
```

### 3.4 Rapid Skip & Seeking Debounce Guards
When seeking streaming audio, browsers experience a brief buffering latency where `element.currentTime` may temporarily report `0` or lag behind. If a UI polling loop (e.g., every 250ms) runs concurrently, it will overwrite the user's seek position.

**Architecture for Rapid Skip Buttons (`+10s` / `-10s`):**
1. Maintain an internal target accumulator (`this._targetSeekTime`).
2. When the user rapidly clicks `+10s` multiple times, accumulate on `_targetSeekTime` instead of re-reading `sound.currentTime`.
3. Set an `_isSeeking = true` flag with a debounce timer (e.g., 600ms).
4. Guard UI polling tickers from updating the scrubber slider while `_isSeeking` is active.

### 3.5 Audio Volume Exponential Power Curve
Foundry VTT volume sliders **do not use a linear scale** $[0.0 - 1.0]$. Foundry applies an exponential power curve with exponent $1.5$ (`AudioHelper.inputToVolume`):

$$\text{Volume} = \text{SliderValue}^{1.5}$$
$$\text{SliderValue} = \text{Volume}^{\frac{1}{1.5}} \approx \text{Volume}^{0.6667}$$

**Consequence:** A slider at 50% (`0.5`) without curve conversion maps to a real volume of:
$$0.5^{1.5} \approx 0.3536 \quad (35\%)$$
Conversely, a 50% track volume in Foundry displays as **63%** on a linear slider:
$$0.5^{1/1.5} \approx 0.6299 \quad (63\%)$$

**Universal Volume Conversion Helpers:**
```javascript
export function sliderToVolume(sliderVal) {
  const v = Math.max(0, Math.min(1, Number(sliderVal) || 0));
  if (foundry?.audio?.AudioHelper?.inputToVolume) {
    return foundry.audio.AudioHelper.inputToVolume(v);
  }
  return Math.pow(v, 1.5);
}

export function volumeToSlider(volumeVal) {
  const v = Math.max(0, Math.min(1, Number(volumeVal) || 0));
  if (foundry?.audio?.AudioHelper?.volumeToInput) {
    return foundry.audio.AudioHelper.volumeToInput(v);
  }
  return Math.pow(v, 1 / 1.5);
}
```

### 3.6 Foundry Core Master Volume Binding
- The GM's core playlist master volume setting is:
  ```javascript
  game.settings.get("core", "globalPlaylistVolume"); // Range: 0.0 to 1.0
  ```
- To update it from a custom control:
  ```javascript
  await game.settings.set("core", "globalPlaylistVolume", targetVolume);
  ```
- To listen to external updates (e.g., GM changes volume in Foundry's User Volume Controls panel):
  ```javascript
  Hooks.on("globalPlaylistVolumeChanged", (newVolume) => {
    myCustomApp.updateMasterVolumeSlider(newVolume);
  });
  ```
- Global mute state: `game.audio.globalMute` (boolean).

---

## 4. Pathfinder 2e (PF2e) Design & System Integration

### 4.1 System Identification & Dependency
In `module.json`:
```json
{
  "id": "pf2e-awesome-gm-utilities",
  "title": "PF2e Awesome GM Utilities",
  "compatibility": {
    "minimum": "14",
    "verified": "14"
  },
  "relationships": {
    "systems": [
      {
        "id": "pf2e",
        "type": "system",
        "compatibility": {
          "minimum": "6.0.0"
        }
      }
    ]
  }
}
```

### 4.2 PF2e Theme Palette & Tokens
When styling utilities for PF2e, match the system's dark parchment / dark slate aesthetic:

| Color Role | CSS Hex | Usage |
| :--- | :--- | :--- |
| **Window Background** | `#11141c` | Deep slate base for application containers |
| **Card / Surface** | `#1a1e2b` / `#222738` | Interactive panels, slot cards, dialog boxes |
| **Border / Divider** | `#3b4259` | Subtle borders, separation rules |
| **PF2e Burgundy Primary** | `#8f1d24` to `#5e0000` | Active buttons, headers, accents, play indicators |
| **PF2e Gold / Amber** | `#d4af37` / `#f0b543` | Icons, active highlights, key badges |
| **Primary Text** | `#f0f3fa` | High contrast labels and values |
| **Secondary Text** | `#9aa2bc` | Subtitles, duration counters, hints |

### 4.3 Form Input Color Pitfall in Dark Dialogs
Foundry core and OS defaults can cause text and number inputs in custom dialogs to render with **black text on dark backgrounds**.

Always apply explicit CSS overrides to module dialog inputs:
```css
.pf2e-gm-utility-dialog input[type="text"],
.pf2e-gm-utility-dialog input[type="number"],
.pf2e-gm-utility-dialog select {
  background: #202433 !important;
  color: #ffffff !important;
  border: 1px solid #3d4663 !important;
  border-radius: 4px;
  padding: 6px 10px;
}

.pf2e-gm-utility-dialog input:focus,
.pf2e-gm-utility-dialog select:focus {
  border-color: #d4af37 !important;
  box-shadow: 0 0 6px rgba(212, 175, 55, 0.4) !important;
  outline: none !important;
}
```

---

## 5. Settings, Persistence, and Macros

### 5.1 Registering Configuration Settings
```javascript
export function registerSettings() {
  // World-scoped (GM-shared persistent bank configuration)
  game.settings.register("pf2e-awesome-gm-utilities", "soundPadBanks", {
    name: "Sound Pad Banks",
    hint: "Configured soundboard banks and slot mappings.",
    scope: "world",
    config: false,
    type: Object,
    default: DEFAULT_BANKS
  });

  // Client-scoped (User-specific UI state)
  game.settings.register("pf2e-awesome-gm-utilities", "dockPosition", {
    name: "Dock Position",
    scope: "client",
    config: false,
    type: Object,
    default: { left: 140, top: 100 }
  });
}
```

### 5.2 Auto-Registering Module Macro
To ensure GMs have one-click access via their hotbar, register or verify a macro on `ready`:

```javascript
Hooks.once("ready", async () => {
  if (!game.user.isGM) return;

  const macroName = "PF2e GM Sound Pad";
  let macro = game.macros.find(m => m.name === macroName);
  
  const macroData = {
    name: macroName,
    type: "script",
    img: "icons/svg/sound.svg",
    command: `game.modules.get("pf2e-awesome-gm-utilities")?.api?.soundPad?.toggle();`,
    flags: { "pf2e-awesome-gm-utilities": { isManaged: true } }
  };

  if (!macro) {
    await Macro.create(macroData);
  }
});
```

---

## 6. Resilient Component Checklist

When developing new GM utilities in this suite:
- [ ] **ApplicationV2 Options:** Override `render(options = {})` to handle boolean parameters safely.
- [ ] **Scene Controls Hook:** Handle `controls` as Object, Map, or Array; handle `control.tools` similarly.
- [ ] **Render Hooks:** Treat `html` as native `HTMLElement`; do not assume jQuery (`$(html)`).
- [ ] **Audio Scaling:** Use `AudioHelper.inputToVolume` / `volumeToInput` or $x^{1.5}$ power curves for volume sliders.
- [ ] **Seeking Synchronization:** Set both `element.currentTime` and `sound.startTime = sound.context.currentTime - targetSeconds`.
- [ ] **Input Styles:** Explicitly force `color: #ffffff !important` and dark backgrounds on dialog form fields.
- [ ] **Lifecycle Teardown:** Clear all tickers, intervals, and event handlers in `_onClose()`.
- [ ] **Public API:** Export utility instances under `game.modules.get("pf2e-awesome-gm-utilities").api`.

---

## 7. Scene Management & Navigation in Foundry v14

### 7.1 Pulling Players to Scenes (`Scene#pullUsers` vs. `Scene#activate`)
In Foundry v14, there is a dedicated native method on `Scene` documents used by `SceneNavigation`'s "Pull Everyone" button:
```javascript
// Natively pull all active users to view this scene WITHOUT activating it:
scene.pullUsers(game.users);
```
Under the hood, `scene.pullUsers(users, viewOptions = {})` emits:
```javascript
game.socket.emit("pullToScene", this.id, user.id, viewOptions);
```
**Key Distinctions:**
1. **Pulling Users Without Activating:** Calling `scene.pullUsers(game.users)` brings all connected users to view that scene on their canvas while leaving the active world scene unchanged.
2. **Activating a Scene:** Calling `await scene.activate({ pullUsers: true })` marks the scene as active globally AND pulls all connected players.
3. **Target User ID Required:** If crafting custom socket emissions directly, `game.socket.emit("pullToScene", sceneId, userId)` requires the `userId` parameter; omitting it will prevent client handlers from dispatching. Always prefer the native `scene.pullUsers(game.users)` helper.

### 7.2 Scene Thumbnail Resolution & Core Scene Levels
In Foundry v14, Core Scene Levels can store background images inside embedded `levels` documents rather than just `scene.thumb` or `scene.background.src`. Furthermore, unactivated scenes may have `scene.thumb === null` until a thumbnail is generated.

Always use a cascading thumbnail resolver:
```javascript
export function getSceneThumbnail(scene) {
  if (!scene) return "icons/svg/map.svg";

  // 1. Client getter (resolved by Foundry)
  if (scene.thumbnail) return scene.thumbnail;

  // 2. Direct database thumb
  if (scene.thumb) return scene.thumb;

  // 3. Primary background source
  if (scene.background?.src) return scene.background.src;

  // 4. v14 Core Scene Levels
  if (scene.levels && scene.levels.size > 0) {
    for (const level of scene.levels) {
      if (level.background?.src) return level.background.src;
    }
  }

  // 5. Legacy / Tiles / Fallback
  return scene.img || scene.foreground || "icons/svg/map.svg";
}
```
If `!scene.thumb` and `scene.createThumbnail` is available, trigger background thumbnail creation (`scene.createThumbnail().then(...)`) so subsequent renders use compressed assets.

### 7.3 Responsive Multi-Row Card Layout in ApplicationV2
Floating ApplicationV2 tools (typically 400px–500px wide) will overflow horizontally if multiple action buttons and title text are placed on a single flex line.
- **Pattern:** Use a 2-row card structure:
  - **Row 1:** Thumbnail + Title + Status Badges (`ACTIVE`, `VIEWING`, `NAV`) + Reorder/Remove controls.
  - **Row 2:** Metadata Tags (`Day/Night`, `Tokens`, `Combat`) + Action Buttons (`View`, `Activate`, `Pull`, `Config`).
- Ensure container rules enforce:
  ```css
  .container, .list {
    overflow-x: hidden !important;
    width: 100%;
    box-sizing: border-box;
  }
  ```

---

## 8. Subsystem Trackers, Clocks & Affliction Stages

### 8.1 Radial Segmented SVG Clocks
For Blades-in-the-Dark / PF2e Victory Point clocks (4, 6, 8, 10, 12 segments):
- **Donut Wedge SVG Algorithm:** Generate annular sector paths using outer radius (`r = 42`) and inner hub radius (`innerR = 10`):
  ```javascript
  const startAngle = (i / totalSegments) * 2 * Math.PI - Math.PI / 2;
  const endAngle = ((i + 1) / totalSegments) * 2 * Math.PI - Math.PI / 2;
  const x1 = cx + r * Math.cos(startAngle), y1 = cy + r * Math.sin(startAngle);
  const x2 = cx + r * Math.cos(endAngle), y2 = cy + r * Math.sin(endAngle);
  const ix1 = cx + innerR * Math.cos(startAngle), iy1 = cy + innerR * Math.sin(startAngle);
  const ix2 = cx + innerR * Math.cos(endAngle), iy2 = cy + innerR * Math.sin(endAngle);

  const path = `M ${ix1} ${iy1} L ${x1} ${y1} A ${r} ${r} 0 0 1 ${x2} ${y2} L ${ix2} ${iy2} A ${innerR} ${innerR} 0 0 0 ${ix1} ${iy1} Z`;
  ```
- **Interactive Toggling:** Clicking slice `k` sets the clock to `k`. If the clock is already at `k`, clicking `k` decrements it to `k - 1`.

### 8.2 FilePicker Integration in Dialogs
When allowing GMs to choose custom images or Foundry core icons:
```javascript
const fp = new FilePicker({
  type: "image",
  current: currentPath || "icons/",
  callback: (path) => {
    inputEl.value = path;
    updatePreview(path);
  }
});
fp.browse(currentPath || "icons/");
```

### 8.3 Chat Card Dispatch
Always associate the speaker with the linked actor if present:
```javascript
ChatMessage.create({
  user: game.user.id,
  speaker: actor ? ChatMessage.getSpeaker({ actor }) : ChatMessage.getSpeaker(),
  content: cardHtml
});
```

### 8.4 DialogV2 Element Resolution & Button Form Styling Pitfalls
1. **DialogV2 Callback Signatures:**
   - In `DialogV2.wait`, the `render` hook callback is dispatched as a CustomEvent: `render: (event) => ...`. The second parameter is `undefined`! `event.target` is the `DialogV2` application instance, meaning the DOM root is `event.target.element`.
   - In `buttons[].callback`, the arguments are `(event, button)` where `button` is the `<button>` HTMLElement. The third argument is NOT an HTMLElement!
   - **Solution:** Always implement a universal `_resolveRoot(...candidates)` helper that checks `item instanceof HTMLElement`, `item?.element`, `item?.target?.element`, `item?.form`, and DOM query fallbacks before calling `.querySelector`.
2. **Dialog Button Full-Width Hijacking:**
   - Foundry VTT styles `<button>` tags inside dialogs and forms with default block/flex rules that stretch them to 100% width unless specifically constrained.
   - For icon palettes and toolbars inside modal forms, always declare:
     ```css
     button.quick-icon-pill {
       width: 32px !important;
       height: 32px !important;
       flex: 0 0 32px !important;
       display: inline-flex !important;
     }
     ```

### 8.5 PF2e Affliction Drag-and-Drop & DialogV2 Promise Traps

#### 1. The Nested `<form>` Pitfall in DialogV2
Foundry v14's `DialogV2` renders modal templates inside its own `<form class="standard-form">` ApplicationV2 shell.
- **Trap:** If your Handlebars dialog template begins with `<form class="my-dialog">`, browsers treat this as an illegal nested form. The inner inputs may be detached, excluded from `HTMLFormElement.elements`, or ignored by form serialization.
- **Rule:** Never use `<form>` inside DialogV2 body templates. Use `<div class="standard-form">` or `<div class="resource-config-form">`.

#### 2. DialogV2.wait Promise Resolution Trap
- When calling `await foundry.applications.api.DialogV2.wait({ ... })`, the returned Promise resolves to the **action name** of the clicked button (e.g. `"save"` or `"cancel"`), **NOT** the return value of `button.callback`.
- **Trap:** Writing:
  ```javascript
  const trackerData = await DialogV2.wait({ ... });
  // trackerData is now the literal string "save", overwriting your entire object!
  ```
- **Rule:** Perform persistence or invoke your `onSave(formData)` handler directly inside the button's `callback(event, button)` handler, or store the extracted data in a local variable in the outer closure.

#### 3. PF2e Affliction Item Drag-and-Drop Parsing
PF2e compendiums store Diseases, Poisons, and Curses as `Item` documents with `type: "affliction"` (or containing `system.stages`).
- **Drop Data Extraction:**
  ```javascript
  const raw = event.dataTransfer?.getData("text/plain");
  if (!raw) return;
  const data = JSON.parse(raw);
  if (data.type !== "Item" || !data.uuid) return;
  
  const item = fromUuidSync(data.uuid) || (await fromUuid(data.uuid));
  if (!item) return;
  ```
- **Parsing Affliction System Data:**
  - **Save DC & Type:** `item.system.save?.value` and `item.system.save?.type` (e.g. `DC 15 Fortitude`).
  - **Onset & Max Duration:** `item.system.onset?.value` (e.g. `1 day`), `item.system.duration?.value`.
  - **Stages Array / Object:** `item.system.stages` is an object or array indexed by stage key:
    ```javascript
    const stages = [];
    if (item.system.stages) {
      for (const [key, stageData] of Object.entries(item.system.stages)) {
        // Conditions: e.g. { clumsy: { value: 1 }, sickened: { value: 1 } }
        const condList = [];
        if (stageData.conditions) {
          for (const [condKey, condVal] of Object.entries(stageData.conditions)) {
            const v = condVal?.value ?? condVal;
            condList.push(v ? `${condKey.capitalize()} ${v}` : condKey.capitalize());
          }
        }
        // Damage formulas: e.g. { formula: "1d6", type: "poison" }
        const dmgList = [];
        if (stageData.damage) {
          for (const dmg of Object.values(stageData.damage)) {
            if (dmg.formula) dmgList.push(`${dmg.formula} ${dmg.type || ""}`.trim());
          }
        }
        // Build readable label: e.g. "Clumsy 1, 1d6 poison"
        const stageDesc = [condList.join(", "), dmgList.join(", "), stageData.text]
          .filter(Boolean)
          .join(" | ");
        stages.push(stageDesc);
      }
    }
    ```
- **Drop Target Flexibility:** Supporting drag-and-drop both on the **main resource tracker window** (instantly generating a tracker) and into the **edit dialog** (auto-populating fields and stages) provides a seamless GM experience.

#### 4. Monster Ability & Raw Text Affliction Parsing
In PF2e, many monster diseases and poisons (e.g., Ghast Fever, Ghoul Fever, Mummy Rot) are stored on monster sheets as items of `type: "action"` (or embedded in melee strike traits) where `system.stages` does NOT exist as an object. Instead, the affliction is described in raw HTML within `item.system.description.value`:
- **Inline Enrichment Tags:** PF2e text contains raw tags like `@Check[fortitude|dc:16]`, `@Damage[3d8[void]]`, `@Condition[sickened|value:1]`, and `@UUID[...]`.
  - Always clean/enrich these via regex before display in notes or stage effects:
    ```javascript
    text = text.replace(/@Check\[(?:type:)?([a-zA-Z]+)(?:\|dc:(\d*))?[^\]]*\]/gi, (_, type, dc) => dc ? `DC ${dc} ${type.capitalize()}` : `${type.capitalize()} Save`);
    text = text.replace(/@Damage\[\(?([0-9dD\+\-\s]+)\)?(?:\[([a-zA-Z]+)\])?[^\]]*\]/gi, (_, formula, type) => type ? `${formula} ${type}` : formula);
    text = text.replace(/@Condition\[([a-zA-Z\-]+)(?:\|value:(\d+))?[^\]]*\]/gi, (_, cond, val) => val ? `${cond.capitalize()} ${val}` : cond.capitalize());
    text = text.replace(/@UUID\[[^\]]*\]\{([^}]+)\}/gi, "$1").replace(/@UUID\[[^\]]*\]/gi, "");
    ```
- **Universal Stage Extraction Regex:**
  Extract dynamic stages (supporting 1 to 6+ stages) with:
  ```javascript
  const stageRegex = /Stage\s*(\d+)\s*[:\.\-]?\s*([\s\S]*?)(?=(?:Stage\s*\d+|\bOnset\b|\bMaximum\b|\bSaving Throw\b|$))/gi;
  ```
- **Parentheses Sanitization:** Monster actions often wrap names in parentheses (e.g. `"(Ghast Fever)"`). Always strip surrounding parentheses with `name.replace(/^\s*\(|\)\s*$/g, "").trim()`.




