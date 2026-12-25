import { CARD_DATABASE } from '../cards/cardDatabase.js';
import { getCardDef } from './gameEngine.js';

export const SAVE_FORMAT = 'fab-singleplayer-save';
export const SAVE_FORMAT_VERSION = 1;
export const SAVE_SLOTS_KEY = 'fab_singleplayer_saved_games_v1';
export const AUTOSAVE_KEY = 'fab_singleplayer_autosave_v1';
export const MAX_SAVE_SLOTS = 25;

const VALID_STEPS = new Set([
  'ACTION',
  'CHARGE_SOUL',
  'SINK_CARD',
  'LOAD_ARROW',
  'PAY_COST',
  'DEFEND',
  'REACTION',
  'ARCANE_BARRIER',
  'KATSU_TUTOR',
  'END_PHASE_ARSENAL',
  'GAME_OVER',
]);

function getStorage(customStorage) {
  if (customStorage !== undefined) return customStorage;
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export function extractSaveSummary(state) {
  const p0 = state.players?.[0];
  const p1 = state.players?.[1];
  const h0 = p0 ? getCardDef(state, p0.hero) : null;
  const h1 = p1 ? getCardDef(state, p1.hero) : null;

  return {
    turnNumber: state.turnNumber || 1,
    step: state.step || 'ACTION',
    turnPlayer: state.turnPlayer ?? 0,
    winner: state.winner ?? null,
    playerHeroId: p0?.hero?.defId || null,
    playerHeroName: h0?.name || 'Hero',
    playerLife: p0?.life ?? 0,
    playerDeckName: p0?.deckName || 'Your Deck',
    aiHeroId: p1?.hero?.defId || null,
    aiHeroName: h1?.name || 'Opponent',
    aiLife: p1?.life ?? 0,
    aiDeckName: p1?.deckName || 'Computer Deck',
  };
}

export function formatDefaultSaveName(state) {
  const s = extractSaveSummary(state);
  const shortHero = (name) => name.split(',')[0].trim();
  return `Turn ${s.turnNumber} · ${shortHero(s.playerHeroName)} (${s.playerLife}♥) vs ${shortHero(s.aiHeroName)} (${s.aiLife}♥)`;
}

/**
 * Compact gameState by keeping only non-built-in card definitions in cardRegistry.
 * Reduces each save slot payload from ~115 KB down to ~14 KB while preserving
 * 100% of catalog and Fabrary-imported custom cards across devices.
 */
function compactStateForSave(state) {
  const copy = structuredClone(state);
  const customRegistry = {};
  if (copy.cardRegistry && typeof copy.cardRegistry === 'object') {
    for (const [id, def] of Object.entries(copy.cardRegistry)) {
      if (!Object.hasOwn(CARD_DATABASE, id)) {
        customRegistry[id] = def;
      }
    }
  }
  copy.cardRegistry = customRegistry;
  return copy;
}

function normalizeRestoredPlayer(player, idx) {
  return {
    index: idx,
    name: idx === 0 ? 'You' : 'Computer',
    deckName: 'Custom Deck',
    life: 40,
    intellect: 4,
    weapons: [],
    equipment: [],
    deck: [],
    hand: [],
    arsenal: null,
    soul: [],
    pitch: [],
    graveyard: [],
    banished: [],
    intimidated: [],
    resources: 0,
    actionPoints: 0,
    runechants: 0,
    seismicSurges: 0,
    courageTokens: 0,
    quickenTokens: 0,
    agilityTokens: 0,
    mightTokens: 0,
    vigorTokens: 0,
    ...player,
    turnFlags: {
      attacksThisTurn: 0,
      attackActionsHitCount: 0,
      consecutiveHits: 0,
      nonAttackActionsPlayed: 0,
      attackActionsPlayed: 0,
      weaponHitThisTurn: false,
      dawnbladeAttackedThisTurn: false,
      dawnbladeHitLastSwing: false,
      dorintheaTriggeredThisTurn: false,
      katsuTriggeredThisTurn: false,
      arcaneDamageDealtThisTurn: 0,
      nextAttackBuffs: [],
      nextWeaponBuffs: [],
      ninjaAttacksGoAgain: false,
      noGoAgainThisTurn: false,
      weakenNextAttack: 0,
      chargedThisTurn: 0,
      vanguardBonusThisChain: 0,
      luminaAscensions: 0,
      yellowCostReduction: 0,
      solflareResourceOnHit: 0,
      solflareDefenseBonus: 0,
      boostsThisTurn: 0,
      ampArcane: 0,
      discardedSixPlusThisTurn: false,
      stealthAttacksThisTurn: 0,
      redCardsPlayedThisTurn: 0,
      cardsDrawnThisTurn: 0,
      draconicAttacksThisChain: 0,
      bruteAttackBonusThisTurn: 0,
      nextArrowBuff: { power: 0, dominate: false, goAgain: false },
      nextBlueAttackBuff: { power: 0, goAgain: false },
      grantNextLowAttackGoAgain: false,
      azaleaUsedThisTurn: false,
      agilityGoAgainPending: false,
      mightBonusPending: 0,
      discardedRandomSixPlusThisTurn: false,
      kayoMightCreatedThisTurn: false,
      sixPlusCostReduction: 0,
      humbleNoAbilitiesThisTurn: false,
      tempIntellect: null,
      ...(player?.turnFlags || {}),
    },
    nextTurnEffects: {
      noGoAgain: false,
      weakenNextAttack: 0,
      noPowerBonuses: false,
      humbleNoAbilities: false,
      ...(player?.nextTurnEffects || {}),
    },
  };
}

export function createSavePayload(state, options = {}) {
  if (!state || !Array.isArray(state.players) || state.players.length !== 2) {
    throw new Error('Cannot save: no active match state.');
  }
  const id = options.id || `save_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
  const name = (options.name || '').trim() || formatDefaultSaveName(state);

  return {
    format: SAVE_FORMAT,
    version: SAVE_FORMAT_VERSION,
    id,
    name,
    savedAt: options.savedAt || new Date().toISOString(),
    isAutosave: Boolean(options.isAutosave),
    playerDeckId: options.playerDeckId || null,
    aiDeckId: options.aiDeckId || null,
    summary: extractSaveSummary(state),
    state: compactStateForSave(state),
  };
}

export function restoreStateFromPayload(input) {
  let payload = input;
  if (typeof input === 'string') {
    try {
      payload = JSON.parse(input);
    } catch (err) {
      throw new Error(`Invalid save file JSON: ${err.message}`, { cause: err });
    }
  }

  if (!payload || typeof payload !== 'object') {
    throw new Error('Save data is empty or malformed.');
  }

  // Accept either wrapped save payload or a raw gameState object
  const rawState = payload.format === SAVE_FORMAT || payload.state ? payload.state : payload;
  if (!rawState || !Array.isArray(rawState.players) || rawState.players.length !== 2) {
    throw new Error('Invalid save file: missing Classic Constructed match state.');
  }
  if (!rawState.players[0]?.hero?.defId || !rawState.players[1]?.hero?.defId) {
    throw new Error('Invalid save file: missing Hero data.');
  }
  if (!VALID_STEPS.has(rawState.step)) {
    throw new Error(`Invalid save file: unrecognized game phase "${rawState.step}".`);
  }

  const cloned = structuredClone(rawState);
  const rehydrated = {
    combatChain: [],
    chainOpen: false,
    pendingDefend: { cards: [] },
    reactionPriority: cloned.turnPlayer ?? 0,
    consecutivePasses: 0,
    pendingPayment: null,
    pendingCharge: null,
    pendingSink: null,
    pendingBowLoad: null,
    pendingArcane: null,
    pendingKatsuTutor: null,
    winner: null,
    winReason: null,
    log: [],
    lastEvent: null,
    ...cloned,
    cardRegistry: {
      ...CARD_DATABASE,
      ...(cloned.cardRegistry || {}),
    },
    players: [
      normalizeRestoredPlayer(cloned.players[0], 0),
      normalizeRestoredPlayer(cloned.players[1], 1),
    ],
  };

  return {
    state: rehydrated,
    meta: {
      id: payload.id || `imported_${Date.now()}`,
      name: payload.name || formatDefaultSaveName(rehydrated),
      savedAt: payload.savedAt || new Date().toISOString(),
      isAutosave: Boolean(payload.isAutosave),
      playerDeckId: payload.playerDeckId || null,
      aiDeckId: payload.aiDeckId || null,
      summary: extractSaveSummary(rehydrated),
    },
  };
}

export function loadSaveSlots(customStorage) {
  const storage = getStorage(customStorage);
  if (!storage) return [];
  try {
    const raw = storage.getItem(SAVE_SLOTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item) => item && item.state && Array.isArray(item.state.players))
      .toSorted((a, b) => String(b.savedAt || '').localeCompare(String(a.savedAt || '')));
  } catch {
    return [];
  }
}

function persistSaveSlots(slots, customStorage) {
  const storage = getStorage(customStorage);
  if (!storage) return;
  storage.setItem(SAVE_SLOTS_KEY, JSON.stringify(slots));
}

export function saveGameToSlot(state, options = {}, customStorage) {
  const existing = loadSaveSlots(customStorage);
  const payload = createSavePayload(state, options);
  const filtered = existing.filter((s) => s.id !== payload.id);
  const updated = [payload, ...filtered].slice(0, MAX_SAVE_SLOTS);
  persistSaveSlots(updated, customStorage);
  return payload;
}

export function storeImportedSavePayload(payload, customStorage) {
  const { state, meta } = restoreStateFromPayload(payload);
  return saveGameToSlot(
    state,
    {
      id: `save_${Date.now()}_${Math.floor(Math.random() * 10000)}`,
      name: meta.name,
      playerDeckId: meta.playerDeckId,
      aiDeckId: meta.aiDeckId,
    },
    customStorage
  );
}

export function deleteSaveSlot(slotId, customStorage) {
  const existing = loadSaveSlots(customStorage);
  const updated = existing.filter((s) => s.id !== slotId);
  persistSaveSlots(updated, customStorage);
  return updated;
}

export function saveAutoSave(state, options = {}, customStorage) {
  const storage = getStorage(customStorage);
  if (!storage || !state) return null;
  try {
    const payload = createSavePayload(state, {
      ...options,
      id: 'autosave',
      name: 'Auto-Save (Current Match)',
      isAutosave: true,
    });
    storage.setItem(AUTOSAVE_KEY, JSON.stringify(payload));
    return payload;
  } catch {
    return null;
  }
}

export function loadAutoSave(customStorage) {
  const storage = getStorage(customStorage);
  if (!storage) return null;
  try {
    const raw = storage.getItem(AUTOSAVE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const restored = restoreStateFromPayload(parsed);
    return { payload: parsed, ...restored };
  } catch {
    return null;
  }
}

export function clearAutoSave(customStorage) {
  const storage = getStorage(customStorage);
  if (!storage) return;
  try {
    storage.removeItem(AUTOSAVE_KEY);
  } catch {
    // Ignore storage removal errors
  }
}

export function serializeSaveToJson(stateOrPayload, options = {}) {
  const payload =
    stateOrPayload?.format === SAVE_FORMAT
      ? stateOrPayload
      : createSavePayload(stateOrPayload, options);
  return JSON.stringify(payload, null, 2);
}
