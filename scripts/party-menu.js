import { MODULE_ID } from "./settings.js";
import {
  getScenePCTokens,
  getSceneOtherTokens,
  getTokenHPInfo,
  selectAllPCs,
  targetAllPCs,
  targetHostileTokens,
  clearAllTargets,
  toggleTokenTarget
} from "./tokens.js";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

/**
 * Touch-friendly ApplicationV2 drawer for selecting and targeting PCs and scene tokens
 * without needing Shift-click or box selection.
 */
export class TabletPartyMenu extends HandlebarsApplicationMixin(ApplicationV2) {
  /**
   * @param {import("./camera.js").CameraAndViewportController} camera
   * @param {object} [options]
   */
  constructor(camera, options = {}) {
    super(options);
    this.camera = camera;
    this.activeTab = "party";
    this.multiSelect = true;
    this.includeHidden = false;
    this._hookIds = [];
    this._refreshTimer = null;
  }

  static DEFAULT_OPTIONS = {
    id: "fts-party-menu",
    tag: "div",
    classes: ["fts-app-window", "fts-party-menu-window"],
    window: {
      title: "TABLET_SUPPORT.PartyMenu.Title",
      icon: "fa-solid fa-users",
      resizable: true
    },
    position: {
      width: 440,
      height: 540
    },
    actions: {
      switchTab: TabletPartyMenu._onSwitchTab,
      toggleMultiSelect: TabletPartyMenu._onToggleMultiSelect,
      toggleHidden: TabletPartyMenu._onToggleHidden,
      selectAllPCs: TabletPartyMenu._onSelectAllPCs,
      targetAllPCs: TabletPartyMenu._onTargetAllPCs,
      targetAllHostiles: TabletPartyMenu._onTargetAllHostiles,
      clearTargets: TabletPartyMenu._onClearTargets,
      releaseAll: TabletPartyMenu._onReleaseAll,
      fitParty: TabletPartyMenu._onFitParty,
      selectToken: TabletPartyMenu._onSelectToken,
      targetToken: TabletPartyMenu._onTargetToken,
      panToken: TabletPartyMenu._onPanToken,
      openSheet: TabletPartyMenu._onOpenSheet
    }
  };

  static PARTS = {
    main: {
      template: `modules/${MODULE_ID}/templates/party-menu.hbs`
    }
  };

  /**
   * Safe v14 ApplicationV2 render wrapper (handles legacy boolean arguments gracefully).
   */
  render(options = {}, _legacyOptions = {}) {
    if (typeof options === "boolean") {
      options = { force: options };
    }
    return super.render(options, _legacyOptions);
  }

  toggle() {
    if (this.rendered) {
      this.close();
    } else {
      this.render({ force: true });
    }
  }

  async _prepareContext() {
    const isGM = Boolean(game.user?.isGM);
    const includeHidden = isGM && this.includeHidden;
    const pcTokens = getScenePCTokens({ includeHidden });
    const otherTokens = getSceneOtherTokens({ includeHidden });

    const mapToken = (token) => {
      const disp = token.document?.disposition ?? 0;
      const dispositionClass = disp > 0 ? "friendly" : (disp < 0 ? "hostile" : "neutral");
      const canControl = Boolean(token.isOwner || isGM);
      const canOpenSheet = Boolean(
        token.actor && (isGM || token.isOwner || token.actor.testUserPermission?.(game.user, "OBSERVER"))
      );
      return {
        id: token.id,
        name: token.name || token.document?.name || "Token",
        img: token.document?.texture?.src || token.actor?.img || "icons/svg/mystery-man.svg",
        controlled: Boolean(token.controlled),
        targeted: Boolean(token.isTargeted ?? game.user?.targets?.has(token)),
        hidden: Boolean(token.document?.hidden),
        inCombat: Boolean(token.inCombat),
        dispositionClass,
        canControl,
        canOpenSheet,
        hp: getTokenHPInfo(token)
      };
    };

    const pcs = pcTokens.map(mapToken);
    const others = otherTokens.map(mapToken);
    const isPartyTab = this.activeTab === "party";

    const controlledCount = canvas?.tokens?.controlled?.length ?? 0;
    const targetedCount = game.user?.targets?.size ?? 0;

    return {
      isGM,
      multiSelect: this.multiSelect,
      includeHidden,
      isPartyTab,
      isOthersTab: !isPartyTab,
      pcCount: pcs.length,
      otherCount: others.length,
      activeTokens: isPartyTab ? pcs : others,
      emptyMessage: game.i18n.localize(
        isPartyTab ? "TABLET_SUPPORT.PartyMenu.NoPCs" : "TABLET_SUPPORT.PartyMenu.NoOthers"
      ),
      controlledLabel: game.i18n.format("TABLET_SUPPORT.PartyMenu.ControlledCount", { count: controlledCount }),
      targetedLabel: game.i18n.format("TABLET_SUPPORT.PartyMenu.TargetedCount", { count: targetedCount })
    };
  }

  _onRender(context, options) {
    super._onRender(context, options);
    this._registerLiveHooks();
  }

  _onClose(options) {
    this._unregisterLiveHooks();
    if (this._refreshTimer) {
      clearTimeout(this._refreshTimer);
      this._refreshTimer = null;
    }
    super._onClose(options);
  }

  _registerLiveHooks() {
    if (this._hookIds.length > 0) return;
    const scheduleRefresh = () => {
      if (!this.rendered) return;
      if (this._refreshTimer) clearTimeout(this._refreshTimer);
      this._refreshTimer = setTimeout(() => {
        this._refreshTimer = null;
        if (this.rendered) this.render();
      }, 60);
    };

    const hooks = [
      "controlToken",
      "targetToken",
      "createToken",
      "deleteToken",
      "updateToken",
      "updateActor",
      "canvasReady",
      "updateCombat",
      "createCombatant",
      "deleteCombatant"
    ];

    for (const hookName of hooks) {
      const id = Hooks.on(hookName, scheduleRefresh);
      this._hookIds.push([hookName, id]);
    }
  }

  _unregisterLiveHooks() {
    for (const [hookName, id] of this._hookIds) {
      Hooks.off(hookName, id);
    }
    this._hookIds = [];
  }

  _findToken(target) {
    const tokenId = target?.dataset?.tokenId || target?.closest?.("[data-token-id]")?.dataset?.tokenId;
    if (!tokenId || !canvas?.ready) return null;
    return canvas.tokens?.get(tokenId) || null;
  }

  /* ---- ApplicationV2 Action Handlers ---- */

  static _onSwitchTab(event, target) {
    const tab = target.dataset.tab;
    if (tab === "party" || tab === "others") {
      this.activeTab = tab;
      this.render();
    }
  }

  static _onToggleMultiSelect() {
    this.multiSelect = !this.multiSelect;
    this.render();
  }

  static _onToggleHidden() {
    this.includeHidden = !this.includeHidden;
    this.render();
  }

  static _onSelectAllPCs() {
    selectAllPCs();
    this.render();
  }

  static _onTargetAllPCs() {
    targetAllPCs({ append: false });
    this.render();
  }

  static _onTargetAllHostiles() {
    targetHostileTokens({ append: false });
    this.render();
  }

  static _onClearTargets() {
    clearAllTargets();
    this.render();
  }

  static _onReleaseAll() {
    canvas?.tokens?.releaseAll();
    this.render();
  }

  static _onFitParty() {
    this.camera?.fitPartyToScreen();
  }

  static _onSelectToken(event, target) {
    const token = this._findToken(target);
    if (!token || (!token.isOwner && !game.user?.isGM)) return;

    canvas.tokens?.activate();
    if (token.controlled) {
      if (this.multiSelect) {
        token.release();
      } else {
        token.control({ releaseOthers: true });
      }
    } else {
      token.control({ releaseOthers: !this.multiSelect });
    }
    this.render();
  }

  static _onTargetToken(event, target) {
    const token = this._findToken(target);
    if (!token) return;
    toggleTokenTarget(token);
    this.render();
  }

  static _onPanToken(event, target) {
    const token = this._findToken(target);
    if (!token) return;
    this.camera?.centerOnToken(token);
  }

  static _onOpenSheet(event, target) {
    const token = this._findToken(target);
    if (!token?.actor) return;
    token.actor.sheet?.render(true);
  }
}
