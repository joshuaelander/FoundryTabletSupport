import { MODULE_ID } from "./settings.js";

/**
 * Determine whether a token represents a player character / party member.
 * Automatically leverages PF2e's Party actor when PF2e is active, and falls back
 * cleanly to player-owned / character tokens in any other Foundry v14 system.
 * @param {Token} token
 * @param {Set<string>} pf2ePartyActorIds
 * @returns {boolean}
 */
function isTokenPC(token, pf2ePartyActorIds) {
  const actor = token?.actor;
  if (!actor) return false;

  if (pf2ePartyActorIds.size > 0 && pf2ePartyActorIds.has(actor.id)) {
    return true;
  }

  if (actor.type === "character" && (actor.hasPlayerOwner || game.user?.isGM)) {
    return true;
  }

  // Fallback for generic systems where player actors aren't typed "character"
  if (actor.hasPlayerOwner && token.document?.disposition >= 0) {
    const type = String(actor.type || "").toLowerCase();
    // Exclude non-combat utility types like PF2e loot / party / hazard / vehicle
    if (!["loot", "party", "hazard", "vehicle", "stash"].includes(type)) {
      return true;
    }
  }

  return false;
}

/**
 * Collect PF2e Party member actor IDs if the PF2e system is loaded.
 * @returns {Set<string>}
 */
export function getPF2ePartyActorIds() {
  const ids = new Set();
  if (game.system?.id !== "pf2e") return ids;
  try {
    const members = game.actors?.party?.members;
    if (Array.isArray(members)) {
      for (const member of members) {
        if (member?.id) ids.add(member.id);
      }
    }
  } catch {
    // Safe fallback if PF2e party structure differs
  }
  return ids;
}

/**
 * Get PC tokens placed on the active canvas scene.
 * @param {{ includeHidden?: boolean }} [options]
 * @returns {Token[]}
 */
export function getScenePCTokens({ includeHidden = false } = {}) {
  if (!canvas?.ready || !canvas.tokens?.placeables) return [];
  const partyIds = getPF2ePartyActorIds();
  const isGM = Boolean(game.user?.isGM);

  return canvas.tokens.placeables
    .filter((token) => {
      if (!token?.document) return false;
      if (!isTokenPC(token, partyIds)) return false;
      if (!isGM && !token.visible && !token.isOwner) return false;
      if (isGM && !includeHidden && token.document.hidden) return false;
      return true;
    })
    .sort((a, b) => (a.name || "").localeCompare(b.name || ""));
}

/**
 * Get non-PC tokens on the active scene (enemies, NPCs, combatants).
 * @param {{ includeHidden?: boolean }} [options]
 * @returns {Token[]}
 */
export function getSceneOtherTokens({ includeHidden = false } = {}) {
  if (!canvas?.ready || !canvas.tokens?.placeables) return [];
  const partyIds = getPF2ePartyActorIds();
  const isGM = Boolean(game.user?.isGM);

  return canvas.tokens.placeables
    .filter((token) => {
      if (!token?.document) return false;
      if (isTokenPC(token, partyIds)) return false;
      if (!isGM && !token.visible) return false;
      if (isGM && !includeHidden && token.document.hidden) return false;
      return true;
    })
    .sort((a, b) => {
      // Hostiles first, then neutral, then friendly, then alphabetical
      const dispA = a.document.disposition ?? 0;
      const dispB = b.document.disposition ?? 0;
      if (dispA !== dispB) return dispA - dispB;
      return (a.name || "").localeCompare(b.name || "");
    });
}

/**
 * Extract HP info cleanly across PF2e and generic Foundry systems.
 * @param {Token} token
 * @returns {{ value: number, max: number, temp: number, pct: number } | null}
 */
export function getTokenHPInfo(token) {
  const actor = token?.actor;
  if (!actor) return null;

  // Respect non-GM observation permissions
  if (!game.user?.isGM && !token.isOwner) {
    const displayBars = token.document?.displayBars ?? 0;
    // CONST.TOKEN_DISPLAY_MODES: NONE=0, CONTROL=10, OWNER_HOVER=20, HOVER=30, OWNER=40, ALWAYS=50
    const visibleToOthers = displayBars === 30 || displayBars === 50;
    if (!visibleToOthers && !actor.testUserPermission?.(game.user, "OBSERVER")) {
      return null;
    }
  }

  // PF2e / DnD5e common path: system.attributes.hp
  const hp = actor.system?.attributes?.hp ?? actor.system?.hp;
  if (hp && typeof hp.value === "number" && typeof hp.max === "number" && hp.max > 0) {
    return {
      value: hp.value,
      max: hp.max,
      temp: Number(hp.temp) || 0,
      pct: Math.max(0, Math.min(100, Math.round((hp.value / hp.max) * 100)))
    };
  }

  // Generic bar1 fallback
  try {
    const bar = token.document?.getBarAttribute?.("bar1");
    if (bar && typeof bar.value === "number" && typeof bar.max === "number" && bar.max > 0) {
      return {
        value: bar.value,
        max: bar.max,
        temp: 0,
        pct: Math.max(0, Math.min(100, Math.round((bar.value / bar.max) * 100)))
      };
    }
  } catch {
    // Ignore unsupported bar schemas
  }

  return null;
}

/**
 * Select (control) all controllable PC tokens on the current scene.
 * @returns {number} Number of tokens controlled
 */
export function selectAllPCs() {
  if (!canvas?.ready || !canvas.tokens) {
    ui.notifications?.warn(game.i18n.localize("TABLET_SUPPORT.Notifications.NoScene"));
    return 0;
  }

  const pcs = getScenePCTokens({ includeHidden: game.user?.isGM })
    .filter((t) => t.isOwner || game.user?.isGM);

  if (pcs.length === 0) {
    ui.notifications?.warn(game.i18n.localize("TABLET_SUPPORT.Notifications.NoPCsFound"));
    return 0;
  }

  canvas.tokens.activate();
  canvas.tokens.releaseAll();
  let count = 0;
  for (const token of pcs) {
    if (token.control({ releaseOthers: false })) {
      count++;
    }
  }

  ui.notifications?.info(
    game.i18n.format("TABLET_SUPPORT.Notifications.SelectedCount", { count })
  );
  return count;
}

/**
 * Target all visible PC tokens on the current scene.
 * @param {{ append?: boolean }} [options]
 * @returns {number} Number of tokens targeted
 */
export function targetAllPCs({ append = false } = {}) {
  if (!canvas?.ready || !canvas.tokens) {
    ui.notifications?.warn(game.i18n.localize("TABLET_SUPPORT.Notifications.NoScene"));
    return 0;
  }

  const pcs = getScenePCTokens({ includeHidden: false });
  if (pcs.length === 0) {
    ui.notifications?.warn(game.i18n.localize("TABLET_SUPPORT.Notifications.NoTargetsFound"));
    return 0;
  }

  const nextIds = new Set(append ? Array.from(game.user.targets).map((t) => t.id) : []);
  for (const token of pcs) {
    nextIds.add(token.id);
  }
  updateTargets(Array.from(nextIds));

  ui.notifications?.info(
    game.i18n.format("TABLET_SUPPORT.Notifications.TargetedCount", { count: pcs.length })
  );
  return pcs.length;
}

/**
 * Target all visible hostile tokens on the current scene.
 * @param {{ append?: boolean }} [options]
 * @returns {number}
 */
export function targetHostileTokens({ append = false } = {}) {
  if (!canvas?.ready || !canvas.tokens) {
    ui.notifications?.warn(game.i18n.localize("TABLET_SUPPORT.Notifications.NoScene"));
    return 0;
  }

  const hostiles = getSceneOtherTokens({ includeHidden: false }).filter(
    (t) => (t.document?.disposition ?? 0) < 0
  );

  if (hostiles.length === 0) {
    ui.notifications?.warn(game.i18n.localize("TABLET_SUPPORT.Notifications.NoTargetsFound"));
    return 0;
  }

  const nextIds = new Set(append ? Array.from(game.user.targets).map((t) => t.id) : []);
  for (const token of hostiles) {
    nextIds.add(token.id);
  }
  updateTargets(Array.from(nextIds));

  ui.notifications?.info(
    game.i18n.format("TABLET_SUPPORT.Notifications.TargetedCount", { count: hostiles.length })
  );
  return hostiles.length;
}

/**
 * Clear all of the current user's token targets.
 */
export function clearAllTargets() {
  updateTargets([]);
  ui.notifications?.info(game.i18n.localize("TABLET_SUPPORT.Notifications.ClearedTargets"));
}

/**
 * Toggle targeting on a single token without clearing other targets.
 * @param {Token} token
 */
export function toggleTokenTarget(token) {
  if (!token) return;
  const isTargeted = token.isTargeted ?? game.user?.targets?.has(token);
  if (typeof token.setTarget === "function") {
    token.setTarget(!isTargeted, { user: game.user, releaseOthers: false, groupSelection: false });
  } else {
    const ids = new Set(Array.from(game.user?.targets ?? []).map((t) => t.id));
    if (isTargeted) ids.delete(token.id);
    else ids.add(token.id);
    updateTargets(Array.from(ids));
  }
}

/**
 * Update the current user's targets using v14 API with fallback.
 * @param {string[]} tokenIds
 */
export function updateTargets(tokenIds) {
  try {
    if (typeof game.user?.updateTokenTargets === "function") {
      game.user.updateTokenTargets(tokenIds);
      game.user.broadcastActivity?.({ targets: tokenIds });
      return;
    }
  } catch (err) {
    console.warn(`${MODULE_ID} | updateTokenTargets failed, using token.setTarget fallback:`, err);
  }

  // Fallback: manually toggle targets
  const desired = new Set(tokenIds);
  for (const token of canvas?.tokens?.placeables ?? []) {
    const shouldTarget = desired.has(token.id);
    const currentlyTargeted = game.user?.targets?.has(token);
    if (shouldTarget !== currentlyTargeted) {
      token.setTarget?.(shouldTarget, { user: game.user, releaseOthers: false, groupSelection: true });
    }
  }
}

/**
 * Resolve the most relevant "primary" token for the current user (controlled -> assigned character -> active combatant -> first owned PC).
 * @returns {Token | null}
 */
export function getPrimaryToken() {
  if (!canvas?.ready || !canvas.tokens) return null;
  if (canvas.tokens.controlled.length > 0) return canvas.tokens.controlled[0];

  const charId = game.user?.character?.id;
  if (charId) {
    const charToken = canvas.tokens.placeables.find((t) => t.actor?.id === charId);
    if (charToken) return charToken;
  }

  const combatantToken = game.combat?.combatant?.token?.object;
  if (combatantToken && (combatantToken.isOwner || game.user?.isGM)) {
    return combatantToken;
  }

  const owned = canvas.tokens.placeables.find((t) => t.isOwner);
  return owned || null;
}
