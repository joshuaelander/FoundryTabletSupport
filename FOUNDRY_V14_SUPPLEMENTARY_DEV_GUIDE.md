# Foundry VTT v14 & PF2e Supplementary Development Reference

> **Companion Document to:** [FOUNDRY_V14_PF2E_DEVELOPMENT_REFERENCE.md](FOUNDRY_V14_PF2E_DEVELOPMENT_REFERENCE.md)  
> **Target Platform:** Foundry Virtual Tabletop v14+ (ApplicationV2 & PIXI Events Architecture)  
> **Target System:** Pathfinder 2e (PF2e)  
> **Scope:** Canvas interaction pipelines, SceneControls architecture, mouse interaction manager state machine, Token hover/highlight isolation, map pins & scene links, party placement math, and PF2e subsystem tracker rules.

---

## Table of Contents
1. [Foundry v14 SceneControls Deep Dive](#1-foundry-v14-scenecontrols-deep-dive)
2. [Canvas InteractionLayer & Mouse Pipeline](#2-canvas-interactionlayer--mouse-pipeline)
3. [The Multi-Token Sticky Hover Pathology & Scoped Fix](#3-the-multi-token-sticky-hover-pathology--scoped-fix)
4. [Scene Links, Map Pins & Double-Click Navigation](#4-scene-links-map-pins--double-click-navigation)
5. [Party Placement Mathematics & Grid Alignment](#5-party-placement-mathematics--grid-alignment)
6. [PF2e Subsystem Trackers: Reputation, Attitude & Research](#6-pf2e-subsystem-trackers-reputation-attitude--research)
7. [ProseMirror Extensions & Advanced Journal Editor Architecture](#7-prosemirror-extensions--advanced-journal-editor-architecture)
8. [Antigravity Workflow & Skill Integration](#8-antigravity-workflow--skill-integration)

---

## 1. Foundry v14 SceneControls Deep Dive

In Foundry v14, `SceneControls` is implemented as an `ApplicationV2` component (`foundry.applications.ui.SceneControls`) utilizing Handlebars template parts (`layers` and `tools`).

### 1.1 Control Group Registration (`getSceneControlButtons`)
When adding a custom module control group to the left sidebar via `Hooks.on("getSceneControlButtons", (controls) => ...)`:
- In v14, `controls` can be passed as an `Array`, `Map`, or standard `Object` depending on hook order and compatibility wrappers.
- Always support all three container forms:

```javascript
const insertTool = (ctrl, tool) => {
  if (!ctrl) return;
  if (Array.isArray(ctrl.tools)) {
    const idx = ctrl.tools.findIndex(t => t?.name === tool.name);
    if (idx >= 0) ctrl.tools[idx] = tool;
    else ctrl.tools.push(tool);
  } else if (ctrl.tools instanceof Map || typeof ctrl.tools?.set === "function") {
    ctrl.tools.set(tool.name, tool);
  } else if (ctrl.tools && typeof ctrl.tools === "object") {
    ctrl.tools[tool.name] = tool;
  }
};
```

### 1.2 The Custom Control Group `layer` Trap
A critical pitfall in v14:
- Control groups representing actual canvas placeable layers (e.g. `tokens`, `walls`, `lighting`) specify `layer: "tokens"`.
- If a custom utility menu (like a GM toolbox containing dialog action buttons) specifies `layer: "tokens"`, Foundry associates that group with `canvas.tokens`.
- **The Trap:** When all tools in the group have `button: true` (action buttons, not persistent tools):
  - `this.#tools[control.name]` resolves to `null`.
  - `game.activeTool` resolves to `null` (`ui.controls?.tool?.name ?? null`).
  - If `canvas.tokens` is left active, tokens remain interactive (`canvas.tokens.interactiveChildren = true`), but without an active tool (such as `"select"`), interaction handlers and third-party modules (e.g. Health Estimate, PF2e Perception, Token Tooltip Alt) receive unexpected states, leading to sticky or multi-token hover highlights.
- **Rule:** Do NOT force `canvas.tokens.activate()` when entering a button-only utility palette. Ensure token hovering is explicitly suppressed while in utility mode.

### 1.3 Modern API Properties vs Deprecated Getters
- In v14+, `ui.controls.activeControl` is **deprecated** in favor of `ui.controls.control?.name`.
- Always check modern properties first with a backwards-compatible fallback:

```javascript
function isGmUtilitiesActive() {
  return ui.controls?.control?.name === "pf2e-gm-utilities" || ui.controls?.activeControl === "pf2e-gm-utilities";
}
```

---

## 2. Canvas InteractionLayer & Mouse Pipeline

### 2.1 InteractionLayer Activation & Interactivity
Canvas layers inheriting from `InteractionLayer` (such as `PlaceablesLayer` and `TokenLayer`):
- When active:
  ```javascript
  this.eventMode = "static";
  this.interactiveChildren = true;
  ```
- When deactivated:
  ```javascript
  this.eventMode = "passive";
  this.interactiveChildren = false;
  this.releaseAll();
  ```
- Setting `interactiveChildren = false` prevents PIXI from propagating mouse and touch pointer events to child placeables on that layer.

### 2.2 MouseInteractionManager State Machine
Every interactive placeable object (e.g. `Token`, `Note`, `Tile`) uses a `MouseInteractionManager` (`foundry.canvas.interaction.MouseInteractionManager`).

The manager operates through a strict state machine:
- `0: NONE` — Default quiescent state.
- `1: HOVER` — Pointer is over the object (`#handlePointerOver`).
- `2: CLICKED` — Pointer went down, awaiting drag threshold or release (`#handleClickLeft`).
- `3: GRABBED` — Drag threshold met, preparing movement.
- `4: DRAG` — Pointer moving with object payload (`#handleDragMove`).
- `5: DROP` — Pointer released over valid target (`#handleDragDrop`).

### 2.3 The PointerOut & HoverOut Mechanics
```javascript
#handlePointerOut(event) {
  if ( event.pointerType === "touch" ) return;
  const action = "hoverOut";
  if ( !this.state.between(this.states.HOVER, this.states.CLICKED)
    || (event.nativeEvent && (event.nativeEvent.target.id !== this.viewId) ) ) {
    return this.#debug(action, event, this.handlerOutcomes.SKIPPED);
  }
  if ( !this.can(action, event) ) return this.#debug(action, event, this.handlerOutcomes.DISALLOWED);
  ...
}
```
- `#handlePointerOver` checks `this.can("hoverIn", event)`, which evaluates `PlaceableObject.prototype._canHover(user, event)`.
- If `_canHover` returns `false`, the hover workflow is **DISALLOWED** at the root, completely preventing the object from ever entering `state: HOVER`.

---

## 3. The Multi-Token Sticky Hover Pathology & Scoped Fix

### 3.1 The Problem
When navigating a utility menu (e.g. `pf2e-gm-utilities`), hovering over tokens on the canvas caused them to highlight (green border, nameplates, health estimation tags) and **never unhover**, causing multiple tokens to simultaneously stay highlighted as the cursor crossed them.

### 3.2 Root Causes
1. **Unassigned Tool State:** Utility control groups contain buttons, not tools. With `game.activeTool === null`, standard `TokenLayer` tool-dependent deselect routines are bypassed.
2. **Third-Party Module Hover Handlers:** Modules like *Health Estimate* attach directly to `Hooks.on("hoverToken", ...)`. If a token enters hover state even for a single frame, overlays are attached to DOM or PIXI containers that expect standard `select` tool cycles to unmount.
3. **Subclass Polymorphism:** In the PF2e system, `CONFIG.Token.objectClass` is `TokenPF2e` (a subclass of `foundry.canvas.placeables.Token`). Patching only base `Token` or only `TokenPF2e` can fail if prototype chains differ or if methods are overridden.

### 3.3 The Comprehensive Solution
The solution consists of three coordinated safeguards:

```javascript
function isGmUtilitiesActive() {
  return ui.controls?.control?.name === "pf2e-gm-utilities" || ui.controls?.activeControl === "pf2e-gm-utilities";
}

function patchClassHover(cls) {
  if (!cls?.prototype || cls.prototype._gmUtilitiesHoverPatched) return;
  cls.prototype._gmUtilitiesHoverPatched = true;

  // 1. Prevent MouseInteractionManager from initiating hover
  if (typeof cls.prototype._canHover === "function") {
    const origCanHover = cls.prototype._canHover;
    cls.prototype._canHover = function (user, event) {
      if (isGmUtilitiesActive()) return false;
      return origCanHover.call(this, user, event);
    };
  }

  // 2. Prevent direct programmatic invocations of _onHoverIn
  if (typeof cls.prototype._onHoverIn === "function") {
    const origOnHoverIn = cls.prototype._onHoverIn;
    cls.prototype._onHoverIn = function (event, options) {
      if (isGmUtilitiesActive()) return false;
      return origOnHoverIn.call(this, event, options);
    };
  }
}

export function patchTokenHover() {
  if (typeof Token !== "undefined") patchClassHover(Token);
  if (CONFIG.Token?.objectClass) patchClassHover(CONFIG.Token.objectClass);
}
```

And in lifecycle hooks:
- **`init` & `ready`:** Execute `patchTokenHover()`.
- **`hoverToken` Hook:** If any hover event slips through while `isGmUtilitiesActive()`, immediately force `token._onHoverOut()`.
- **`onChange` in Control Definition:**
  ```javascript
  onChange: (event, active) => {
    if (active && canvas?.ready && canvas.tokens) {
      for (const token of canvas.tokens.placeables) {
        if (token.hover) token._onHoverOut(event);
      }
    }
  }
  ```

---

## 4. Scene Links, Map Pins & Double-Click Navigation

### 4.1 Architecture
A common GM need is placing a clickable pin on a world or regional map (e.g. over a town or dungeon) that links directly to another scene.

Foundry v14 provides `Note` placeables (`canvas.notes`) that natively represent Journal Entries.

### 4.2 Handling Interaction: Intercepting `Note.prototype._onClickLeft2` & `_onClickLeft`
By default, double-clicking a Note opens its associated `JournalEntry`. For Scene Links:
1. Store target scene metadata in `flags["pf2e-awesome-gm-utilities"].sceneLink = { sceneId, activate }`.
2. Wrap `_onClickLeft2` and `_onClickLeft` cooperatively via `libWrapper` if available (e.g., when Monk's Active Tile Triggers is active) with a fallback to prototype monkey-patching:

```javascript
const onClickLeft2Wrapper = async function (wrapped, event) {
  const linkFlag = this.document?.flags?.[MODULE_ID]?.sceneLink;
  if (linkFlag?.sceneId && game.user?.isGM) {
    event.stopPropagation();
    SceneLinks.handleNoteActivate(this.document, event);
    return;
  }
  return wrapped(event);
};

if (globalThis.libWrapper?.register) {
  libWrapper.register(MODULE_ID, "foundry.canvas.placeables.Note.prototype._onClickLeft2", onClickLeft2Wrapper, "MIXED");
} else {
  const NoteClass = CONFIG.Note?.objectClass || foundry.canvas?.placeables?.Note;
  const origClick2 = NoteClass.prototype._onClickLeft2;
  NoteClass.prototype._onClickLeft2 = function (event) {
    return onClickLeft2Wrapper.call(this, origClick2.bind(this), event);
  };
}
```

### 4.3 Drag-and-Drop Scene Creation on Canvas
Listen to `dropCanvasData` to detect when a Scene document is dragged from the sidebar onto the map:
```javascript
Hooks.on("dropCanvasData", async (canvas, data) => {
  if (data.type !== "Scene" || !data.uuid) return true;
  const scene = await fromUuid(data.uuid);
  if (!scene) return true;

  // Prompt GM: Create Scene Link Pin at cursor coordinates
  SceneLinks.createPinAt(scene, { x: data.x, y: data.y });
  return false; // Handled
});
```

---

## 5. Party Placement Mathematics & Grid Alignment

### 5.1 Centered Multi-Token Formation
When placing the entire player party (typically 3–6 PC tokens) at a designated click location:
1. Arrange tokens in a neat **2-column grid** centered horizontally and vertically around the cursor `{x, y}`.
2. Calculate rows: `Math.ceil(tokens.length / 2)`.
3. Compute bounding dimensions using grid unit distance (`gridSize = canvas.grid.size`):
   ```javascript
   const colWidth = canvas.grid.sizeX || canvas.grid.size;
   const rowHeight = canvas.grid.sizeY || canvas.grid.size;
   const totalCols = Math.min(actors.length, 2);
   const totalRows = Math.ceil(actors.length / 2);
   
   const startX = centerCoord.x - (totalCols * colWidth) / 2;
   const startY = centerCoord.y - (totalRows * rowHeight) / 2;
   ```
4. Snap each destination coordinate using `canvas.grid.getSnappedPoint({ x, y }, { mode: CONST.GRID_SNAPPING_MODES.CENTER })`.

### 5.2 Existing Tokens vs New Spawns
- Check `canvas.scene.tokens.find(t => t.actorId === actor.id)`.
- **Existing Token:** Animate movement to the new position (`token.document.update({ x, y }, { animate: true })`).
- **Missing Token:** Spawn new token via `actor.getTokenDocument({ x, y })` and `canvas.scene.createEmbeddedDocuments("Token", [tokenData])`.

---

## 6. PF2e Subsystem Trackers: Reputation, Attitude & Research

Foundry PF2e implements the official *Gamemastery Guide* subsystems (Victory Points).

### 6.1 Reputation Subsystem (Rule Reference: GMG / Remaster)
- **Scale:** Value ranges from `-50` (Extreme Disfavor) to `+50` (Paragon).
- **Tiers & Thresholds:**
  - `+30 to +50`: **Revered** (Unconditional support, significant boons)
  - `+15 to +29`: **Admired** (Favored allies, access to rare resources)
  - `+5 to +14`: **Liked** (Helpful assistance, standard discounts)
  - `-4 to +4`: **Ignored** (Neutral / Unknown)
  - `-14 to -5`: **Disliked** (Suspicious, uncooperative)
  - `-29 to -15`: **Hated** (Hostile intent, active interference)
  - `-50 to -30`: **Hunted** (Kill on sight, lethal pursuit)

### 6.2 NPC Attitude Trackers
Standard PF2e social attitudes and their gameplay effects:
- **Helpful:** Willingly aids and takes moderate risks for the party.
- **Friendly:** Positive disposition; assists if not overly dangerous or costly.
- **Indifferent:** Neutral starting stance for most NPCs; requires Make an Impression or Request.
- **Unfriendly:** Suspicious and uncooperative; requests suffer penalties.
- **Hostile:** Openly antagonistic; will actively work against the party or attack.

### 6.3 Research Subsystem
- **Mechanics:** Tracking cumulative Research Points (RP) across research intervals in a library, archive, or study site.
- **Milestones:** Pre-defined RP thresholds reveal specific pieces of lore, unlock hidden sections, or trigger encounters.
- **Maximum RP:** Fixed ceiling based on the library's depth.

---

## 7. ProseMirror Extensions & Advanced Journal Editor Architecture

Foundry v14 uses ProseMirror as its primary rich-text editor for Journal Entries, Sheets, and Item descriptions.

### 7.1 Native ProseMirror Inserts (`CONFIG.TextEditor.inserts`)
Foundry v14 includes a built-in custom inserts pipeline. Entries registered into `CONFIG.TextEditor.inserts` automatically appear in the native ProseMirror format/inserts dropdown (the magic wand icon):

```javascript
CONFIG.TextEditor.inserts.push({
  action: "pf2e-ap-templates-group",
  title: "PF2e AP Adventure Templates",
  children: [
    {
      action: "pf2e-read-aloud",
      title: "Read-Aloud (Boxed Text)",
      html: `<aside class="pf2e-ap-card pf2e-read-aloud">
        <div class="pf2e-read-aloud-header"><i class="fa-solid fa-feather-pointed"></i><span>Read Aloud</span></div>
        <div class="pf2e-read-aloud-body"><p><em><selection>Narrative text here...</selection></em></p></div>
      </aside>`
    }
  ]
});
```

- **The `<selection>` tag:** Foundry automatically replaces `<selection>...</selection>` with the user's currently highlighted text in ProseMirror.

### 7.2 Custom Toolbar Buttons (`getProseMirrorMenuItems`) & Menu Item Scopes
To provide direct toolbar access in Foundry v14:
- **The Scope Gotcha:** In Foundry v14, `ProseMirrorMenu._MENU_ITEM_SCOPES` defines `{ BOTH: "", TEXT: "text", HTML: "html" }`.
- In `ProseMirrorMenu.prototype.render()`, buttons are filtered with:
  `if ( ![scopes.BOTH, scopes[scopeKey]].includes(item.scope) ) return buttons;`
- **Crucial Rule:** If `item.scope` is set to an arbitrary value (e.g. numeric `3` or missing), Foundry silently discards the menu item from the DOM. Always query `menu.constructor._MENU_ITEM_SCOPES?.TEXT ?? "text"` or `""`:

```javascript
Hooks.on("getProseMirrorMenuItems", (menu, items) => {
  if (items.some(i => i.action === "pf2e-ap-templates")) return;
  const scopes = menu?.constructor?._MENU_ITEM_SCOPES || { BOTH: "", TEXT: "text", HTML: "html" };
  items.push({
    action: "pf2e-ap-templates",
    title: "PF2e AP Styles & Entity Linker",
    icon: '<i class="fa-solid fa-feather-pointed fa-fw"></i>',
    scope: scopes.TEXT,
    weight: 450,
    cmd: (state, dispatch, view) => {
      const activeView = view || menu?.view;
      if (activeView) JournalEditor.registerEditorView(activeView);
      JournalTemplateDialog.open({ menu, view: activeView });
    }
  });

  if (menu?.view) {
    JournalEditor.registerEditorView(menu.view);
  }
});
```

### 7.3 Tracking Open Editors & Slice-Based HTML Insertion
In Foundry v14, `foundry.applications.ux.ProseMirrorEditor.#editors` is a **private field**, meaning external code cannot query `ProseMirrorEditor._editors`.
To reliably track active editor views across dialogs opened from sidebars or hotkeys:
1. Register a tracker plugin via `Hooks.on("createProseMirrorEditor", (uuid, plugins, options) => ...)`:
   ```javascript
   plugins.myTracker = new pm.Plugin({
     view(editorView) {
       JournalEditor.registerEditorView(editorView);
       return {
         destroy() {
           JournalEditor.unregisterEditorView(editorView);
         }
       };
     }
   });
   ```
2. Attach `dom.__pmView = view` and track on focus/pointerdown.
3. **Multi-Node Slice Insertion:** Instead of taking only the first child node, use `DOMParser.fromSchema(state.schema).parseSlice(template.content)` and `replaceSelection(slice)`:

```javascript
function insertHtmlIntoEditorView(view, html) {
  const { state } = view;
  const pm = globalThis.ProseMirror || foundry?.prosemirror;
  const parserClass = pm?.DOMParser || foundry?.prosemirror?.DOMParser;

  const template = document.createElement("template");
  template.innerHTML = html;

  if (parserClass && state.schema) {
    const parser = parserClass.fromSchema(state.schema);
    const slice = parser.parseSlice(template.content);
    let tr = state.tr.replaceSelection(slice);
    view.dispatch(tr.scrollIntoView());
    view.focus();
    return true;
  }
}
```

### 7.4 Native Drag-and-Drop into ProseMirror Editors
ProseMirror includes built-in HTML drop support via its DOM parser:
- Setting `event.dataTransfer.setData("text/html", html)` and `event.dataTransfer.setData("text/plain", html)` with `event.dataTransfer.effectAllowed = "copy"` allows dragging cards directly from utility dialogs into open journal editors at the exact drop location.
- **Do NOT set `data.type`** on the drag payload: Foundry's `ProseMirrorContentLinkPlugin` intercepts drag events that contain `data.type` and converts them into simple `@UUID[...]` links instead of parsing the full HTML layout.

### 7.5 Journal Scene Cards & Document Link Interception
While HTML `<button>` elements can theoretically be embedded in journals, Foundry's ProseMirror sheet wrappers and contenteditable listeners often intercept or suppress pointer events on child buttons.
Instead, using native enriched `@UUID[Scene.uuid]{Name}` links inside the card title leverages Foundry's global `TextEditor` document link pipeline:
- Foundry reliably fires `_onClickDocumentLink(event)`.
- By intercepting document links for `Scene` documents via `SceneLinks._patchDocumentLinkListener()`, clicking the map title in any journal card instantly opens the comprehensive **Scene Transition Dialog** (View Scene, Activate Scene, Activate & Place Party, and Scene Configuration).
- This provides a cleaner UI without redundant button rows.

---

## 8. Antigravity Workflow & Skill Integration

### 8.1 Preserving Context Across Compactions
- Always maintain clear documentation files in the repository root.
- Cross-link related documentation so that any restarted or resumed agent instance can immediately load technical findings.
- Use explicit Git commits or file versions (`module.json`) to track working milestones.

### 8.2 Workspace Customization Structure
Antigravity discovers workspace customizations located in `.agents/`:
- `.agents/skills/<skill_name>/SKILL.md`: Cheatsheets and actionable workflows loaded on demand.
- `.agents/rules/*.md`: Behavioral constraints and code style guidelines.
