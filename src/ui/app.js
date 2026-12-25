import { PREBUILT_DECKS, CARD_DATABASE } from '../cards/cardDatabase.js';
import {
  ARMORY_DECKS,
  HERO_PRECON_DECKS,
  TUNED_CC_DECKS,
  ALL_DEFAULT_DECKS,
} from '../cards/preconstructedDecks.js';
import { getCardImageUrl } from '../cards/cardImages.js';
import {
  parseFabraryDeck,
  fetchFabraryDeckByUrl,
  isFabraryUrl,
  padDeckTo60,
  trimDeckTo60,
  loadSavedCustomDecks,
  saveCustomDeck,
  deleteCustomDeck,
  SAMPLE_FABRARY_TEXT,
} from '../import/fabraryParser.js';
import {
  applyAction,
  canDefendWithCard,
  computeLinkTotals,
  createInitialGameState,
  getActiveChainLink,
  getCardDef,
  getLegalActions,
  toggleDefendCard,
} from '../engine/gameEngine.js';
import {
  deleteSaveSlot,
  extractSaveSummary,
  formatDefaultSaveName,
  loadAutoSave,
  loadSaveSlots,
  restoreStateFromPayload,
  saveAutoSave,
  saveGameToSlot,
  serializeSaveToJson,
  storeImportedSavePayload,
} from '../engine/saveManager.js';
import { chooseAIAction } from '../ai/tacticalAI.js';
import {
  renderCardDetailsBox,
  renderGearCard,
  renderHeroCard,
  renderPlayableCard,
} from './cardRenderer.js';

const HUMAN = 0;
const AI = 1;

let gameState = null;
let aiTimer = null;
let lastInspected = null;
let pendingParsedDeck = null;

// DOM refs
const turnPill = document.getElementById('turn-pill');
const phasePill = document.getElementById('phase-pill');
const aiSpeedSelect = document.getElementById('ai-speed');

const oppHeroSlot = document.getElementById('opp-hero-slot');
const oppArenaGear = document.getElementById('opp-arena-gear');
const oppHandEl = document.getElementById('opp-hand');
const oppPilesEl = document.getElementById('opp-piles');

const combatChainPanel = document.getElementById('combat-chain-panel');
const actionPromptBar = document.getElementById('action-prompt-bar');

const playerHeroSlot = document.getElementById('player-hero-slot');
const playerArenaGear = document.getElementById('player-arena-gear');
const playerCountersEl = document.getElementById('player-counters');
const playerPilesEl = document.getElementById('player-piles');
const playerHandEl = document.getElementById('player-hand');

const hoverPreviewEl = document.getElementById('hover-preview');
const combatLogEl = document.getElementById('combat-log');

// Dialogs
const setupDialog = document.getElementById('setup-dialog');
const saveDialog = document.getElementById('save-dialog');
const fabraryDialog = document.getElementById('fabrary-dialog');
const inspectDialog = document.getElementById('inspect-dialog');
const inspectDialogBody = document.getElementById('inspect-dialog-body');
const zoneDialog = document.getElementById('zone-dialog');
const zoneDialogTitle = document.getElementById('zone-dialog-title');
const zoneDialogBody = document.getElementById('zone-dialog-body');
const rulesDialog = document.getElementById('rules-dialog');
const gameoverDialog = document.getElementById('gameover-dialog');
const gameoverBody = document.getElementById('gameover-body');

// Setup & Import DOM
const playerDeckSelect = document.getElementById('player-deck-select');
const aiDeckSelect = document.getElementById('ai-deck-select');
const playerDeckDesc = document.getElementById('player-deck-desc');
const aiDeckDesc = document.getElementById('ai-deck-desc');
const playerDeckLoadout = document.getElementById('player-deck-loadout');
const aiDeckLoadout = document.getElementById('ai-deck-loadout');
const firstPlayerSelect = document.getElementById('first-player-select');
const customDecksWrap = document.getElementById('custom-decks-list-wrap');
const customDecksList = document.getElementById('custom-decks-list');
const noCustomDecksNote = document.getElementById('no-custom-decks-note');

const fabraryUrlInput = document.getElementById('fabrary-url-input');
const fabraryInput = document.getElementById('fabrary-input');
const fabraryDeckNameInput = document.getElementById('fabrary-deck-name-input');
const fabraryFileInput = document.getElementById('fabrary-file-input');
const importResultEl = document.getElementById('import-result');
const playFabraryPlayerBtn = document.getElementById('play-fabrary-player-btn');
const playFabraryAiBtn = document.getElementById('play-fabrary-ai-btn');
const saveFabraryBtn = document.getElementById('save-fabrary-btn');

// Save & Restore DOM
const saveCurrentSummaryEl = document.getElementById('save-current-summary');
const saveNameInput = document.getElementById('save-name-input');
const saveStatusMsgEl = document.getElementById('save-status-msg');
const autosaveSlotWrap = document.getElementById('autosave-slot-wrap');
const saveSlotsListEl = document.getElementById('save-slots-list');
const noSavesNoteEl = document.getElementById('no-saves-note');
const importSaveFileInput = document.getElementById('import-save-file-input');

// =========================================================================
// INITIALIZATION & LIGHT-DISMISS FALLBACK
// =========================================================================

function installDialogLightDismissFallback() {
  if ('closedBy' in HTMLDialogElement.prototype) return;
  const outside = (e, dialog) => {
    const r = dialog.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };
  for (const dialog of document.querySelectorAll('dialog[closedby="any"]')) {
    let pressedOutside = false;
    dialog.addEventListener('pointerdown', (e) => {
      pressedOutside = outside(e, dialog);
    });
    dialog.addEventListener('pointerup', (e) => {
      if (pressedOutside && outside(e, dialog)) dialog.close();
    });
  }
}

function getAllDecksMap() {
  const custom = loadSavedCustomDecks();
  const map = { ...ALL_DEFAULT_DECKS };
  for (const d of custom) {
    map[d.id] = d;
  }
  return map;
}

function populateDeckSelectors(selectedPlayerId = 'armory_kayo', selectedAiId = 'armory_boltyn') {
  const decks = getAllDecksMap();
  const custom = loadSavedCustomDecks();

  const fillSelect = (selectEl, preferredId) => {
    selectEl.replaceChildren();

    const prebuiltGroup = document.createElement('optgroup');
    prebuiltGroup.label = `Tuned Classic Constructed Decks (${Object.keys(TUNED_CC_DECKS).length})`;
    for (const d of Object.values(TUNED_CC_DECKS)) {
      const opt = document.createElement('option');
      opt.value = d.id;
      opt.textContent = d.name;
      prebuiltGroup.append(opt);
    }
    selectEl.append(prebuiltGroup);

    const armoryGroup = document.createElement('optgroup');
    armoryGroup.label = `Official Armory & Classic Hero Decks (${Object.keys(ARMORY_DECKS).length})`;
    for (const d of Object.values(ARMORY_DECKS)) {
      const opt = document.createElement('option');
      opt.value = d.id;
      opt.textContent = d.name;
      armoryGroup.append(opt);
    }
    selectEl.append(armoryGroup);

    const heroPreconGroup = document.createElement('optgroup');
    heroPreconGroup.label = `Official Set Hero Decks — CC 60 (${Object.keys(HERO_PRECON_DECKS).length})`;
    for (const d of Object.values(HERO_PRECON_DECKS)) {
      const opt = document.createElement('option');
      opt.value = d.id;
      opt.textContent = d.name;
      heroPreconGroup.append(opt);
    }
    selectEl.append(heroPreconGroup);

    if (custom.length > 0) {
      const customGroup = document.createElement('optgroup');
      customGroup.label = 'Imported / Custom Decks';
      for (const d of custom) {
        const opt = document.createElement('option');
        opt.value = d.id;
        opt.textContent = `${d.name} (${d.cards.length} cards)`;
        customGroup.append(opt);
      }
      selectEl.append(customGroup);
    }

    if (decks[preferredId]) selectEl.value = preferredId;
  };

  fillSelect(playerDeckSelect, selectedPlayerId);
  fillSelect(aiDeckSelect, selectedAiId);
  updateDeckDescriptions();
  renderSavedCustomDecksList();
}

function updateDeckDescriptions() {
  const decks = getAllDecksMap();
  const pd = decks[playerDeckSelect.value];
  const ad = decks[aiDeckSelect.value];
  const heroName = (d) => (d ? (d.customCards?.[d.hero]?.name || CARD_DATABASE[d.hero]?.name || d.hero) : '');

  playerDeckDesc.textContent = pd
    ? `${heroName(pd)} · ${pd.cards.length} main cards · ${pd.description || 'Imported custom deck'}`
    : '';
  aiDeckDesc.textContent = ad
    ? `${heroName(ad)} · ${ad.cards.length} main cards · ${ad.description || 'Imported custom deck'}`
    : '';

  renderDeckLoadout(playerDeckLoadout, pd);
  renderDeckLoadout(aiDeckLoadout, ad);
}

function renderDeckLoadout(container, deckObj) {
  container.replaceChildren();
  if (!deckObj) return;
  const ids = [deckObj.hero, ...(deckObj.weapons || []), ...(deckObj.equipment || [])].filter(Boolean);
  for (const id of ids) {
    const def = deckObj.customCards?.[id] || CARD_DATABASE[id];
    const url = getCardImageUrl(def);
    if (!url) continue;
    const chip = document.createElement('div');
    chip.className = 'loadout-thumb';
    chip.title = def.name;
    const img = document.createElement('img');
    img.src = url;
    img.alt = def.name;
    img.loading = 'lazy';
    img.decoding = 'async';
    img.width = 450;
    img.height = 628;
    chip.append(img);
    container.append(chip);
  }
}

function renderSavedCustomDecksList() {
  const custom = loadSavedCustomDecks();
  customDecksList.replaceChildren();
  customDecksWrap.hidden = custom.length === 0;
  if (noCustomDecksNote) noCustomDecksNote.hidden = custom.length > 0;
  for (const d of custom) {
    const li = document.createElement('li');
    li.className = 'custom-deck-row';
    const label = document.createElement('span');
    const heroName = d.customCards?.[d.hero]?.name || CARD_DATABASE[d.hero]?.name || d.hero;
    label.textContent = `${d.name} · ${heroName} (${d.cards.length} cards)`;

    const actions = document.createElement('div');
    actions.className = 'import-actions';

    const useBtn = makeButton('Play', 'btn btn-secondary btn-sm', () => {
      populateDeckSelectors(d.id, aiDeckSelect.value);
      setupDialog.close();
      startNewMatch();
    });
    const vsBtn = makeButton('VS AI', 'btn btn-secondary btn-sm', () => {
      populateDeckSelectors(playerDeckSelect.value, d.id);
      setupDialog.close();
      startNewMatch();
    });
    const delBtn = makeButton('Delete', 'btn btn-ghost btn-sm', () => {
      deleteCustomDeck(d.id);
      populateDeckSelectors(playerDeckSelect.value, aiDeckSelect.value);
    });
    actions.append(useBtn, vsBtn, delBtn);
    li.append(label, actions);
    customDecksList.append(li);
  }
}

// =========================================================================
// MATCH LIFECYCLE & AI LOOP
// =========================================================================

function startNewMatch() {
  clearTimeout(aiTimer);
  const decks = getAllDecksMap();
  const pDeck = decks[playerDeckSelect.value] || PREBUILT_DECKS.ira_ninja;
  const aDeck = decks[aiDeckSelect.value] || PREBUILT_DECKS.dorinthea_warrior;

  const firstChoice = firstPlayerSelect.value;
  const firstPlayer = firstChoice === 'random' ? (Math.random() < 0.5 ? 0 : 1) : Number(firstChoice);

  gameState = createInitialGameState(pDeck, aDeck, { firstPlayer });
  lastInspected = null;
  gameoverDialog.close();
  persistCurrentAutoSave();
  renderAll();
  scheduleAIIfNeeded();
}

function persistCurrentAutoSave() {
  if (!gameState) return;
  saveAutoSave(gameState, {
    playerDeckId: playerDeckSelect.value,
    aiDeckId: aiDeckSelect.value,
  });
}

function isHumanTurnToAct(state) {
  if (!state || state.step === 'GAME_OVER') return false;
  switch (state.step) {
    case 'ACTION':
    case 'END_PHASE_ARSENAL':
      return state.turnPlayer === HUMAN;
    case 'DEFEND':
      return 1 - state.turnPlayer === HUMAN;
    case 'REACTION':
      return state.reactionPriority === HUMAN;
    case 'PAY_COST':
      return state.pendingPayment?.playerIndex === HUMAN;
    case 'CHARGE_SOUL':
      return state.pendingCharge?.playerIndex === HUMAN;
    case 'SINK_CARD':
      return state.pendingSink?.playerIndex === HUMAN;
    case 'LOAD_ARROW':
      return state.pendingBowLoad?.playerIndex === HUMAN;
    case 'ARCANE_BARRIER':
      return state.pendingArcane?.targetPlayerIndex === HUMAN;
    case 'KATSU_TUTOR':
      return state.pendingKatsuTutor?.playerIndex === HUMAN;
    default:
      return false;
  }
}

function dispatchHumanAction(action) {
  if (!gameState || !isHumanTurnToAct(gameState)) return;
  gameState = applyAction(gameState, HUMAN, action);
  persistCurrentAutoSave();
  renderAll();
  checkEndAndScheduleAI();
}

function checkEndAndScheduleAI() {
  if (gameState.step === 'GAME_OVER') {
    showGameOverModal();
    return;
  }
  scheduleAIIfNeeded();
}

function scheduleAIIfNeeded() {
  clearTimeout(aiTimer);
  if (!gameState || gameState.step === 'GAME_OVER') return;
  if (isHumanTurnToAct(gameState)) return;

  const delay = Number(aiSpeedSelect.value || 650);
  aiTimer = setTimeout(() => {
    if (!gameState || gameState.step === 'GAME_OVER' || isHumanTurnToAct(gameState)) return;
    const aiAction = chooseAIAction(gameState, AI);
    if (!aiAction) return;
    gameState = applyAction(gameState, AI, aiAction);
    persistCurrentAutoSave();
    renderAll();
    checkEndAndScheduleAI();
  }, delay);
}

// =========================================================================
// RENDERING
// =========================================================================

function renderAll() {
  if (!gameState) return;
  const humanLegal = getLegalActions(gameState, HUMAN);

  renderTopStatus();
  renderOpponentZone();
  renderCombatChain();
  renderActionPromptBar(humanLegal);
  renderHumanZone(humanLegal);
  renderCombatLog();
}

function renderTopStatus() {
  const activeName = gameState.players[gameState.turnPlayer].name;
  turnPill.textContent = `Turn ${gameState.turnNumber} · ${activeName}`;

  const stepLabels = {
    ACTION: 'Action Phase',
    CHARGE_SOUL: 'Charge Your Soul',
    SINK_CARD: 'Put Card on Bottom of Deck',
    LOAD_ARROW: 'Load Arrow into Arsenal',
    PAY_COST: 'Pay Resource Cost (Pitch)',
    DEFEND: 'Combat: Defend Step',
    REACTION: 'Combat: Reaction Step',
    ARCANE_BARRIER: 'Arcane Barrier',
    KATSU_TUTOR: 'Katsu Trigger',
    END_PHASE_ARSENAL: 'End Phase: Arsenal',
    GAME_OVER: 'Match Complete',
  };
  phasePill.textContent = stepLabels[gameState.step] || gameState.step;
}

function renderOpponentZone() {
  const opp = gameState.players[AI];
  oppHeroSlot.replaceChildren(
    renderHeroCard(gameState, AI, {
      onInspect: updatePreview,
      onClick: openInspectModal,
    })
  );

  oppArenaGear.replaceChildren(
    ...opp.weapons.map((w) => renderGearCard(gameState, AI, w, { onInspect: updatePreview, onClick: openInspectModal })),
    ...opp.equipment.map((e) => renderGearCard(gameState, AI, e, { onInspect: updatePreview, onClick: openInspectModal }))
  );

  // Opponent Hand card backs
  oppHandEl.replaceChildren();
  for (let i = 0; i < opp.hand.length; i++) {
    const back = document.createElement('div');
    back.className = 'card-back';
    back.textContent = 'FaB';
    back.setAttribute('aria-hidden', 'true');
    oppHandEl.append(back);
  }
  const handCountNote = document.createElement('span');
  handCountNote.className = 'counter-badge';
  handCountNote.textContent = `Hand: ${opp.hand.length}`;
  oppHandEl.append(handCountNote);

  // Opponent Piles
  const oppTopPitch = opp.pitch.length ? getCardImageUrl(getCardDef(gameState, opp.pitch[opp.pitch.length - 1])) : null;
  const oppTopGy = opp.graveyard.length ? getCardImageUrl(getCardDef(gameState, opp.graveyard[opp.graveyard.length - 1])) : null;
  const oppTopSoul = opp.soul.length ? getCardImageUrl(getCardDef(gameState, opp.soul[opp.soul.length - 1])) : null;
  const oppHeroDef = getCardDef(gameState, opp.hero);
  const oppPiles = [
    makePileButton('Arsenal', opp.arsenal ? '1 Card' : 'Empty', null, { cardBack: Boolean(opp.arsenal) }),
    makePileButton('Deck', opp.deck.length, null, { cardBack: opp.deck.length > 0 }),
    makePileButton('Pitch', opp.pitch.length, () => openZoneModal('Computer Pitch Zone', opp.pitch, AI), { thumbUrl: oppTopPitch }),
    makePileButton('Graveyard', opp.graveyard.length, () => openZoneModal('Computer Graveyard', opp.graveyard, AI), { thumbUrl: oppTopGy }),
  ];
  if (opp.soul.length > 0 || oppHeroDef?.effects?.boltynHero || oppHeroDef?.subtypes?.includes('Light')) {
    oppPiles.push(
      makePileButton('Soul', opp.soul.length, () => openZoneModal('Computer Soul', opp.soul, AI), { thumbUrl: oppTopSoul })
    );
  }
  oppPilesEl.replaceChildren(...oppPiles);
  if (opp.runechants > 0) {
    const rc = document.createElement('span');
    rc.className = 'counter-badge counter-token';
    rc.textContent = `⚡ ${opp.runechants} Runechant`;
    oppPilesEl.append(rc);
  }
  if (opp.intimidated?.length > 0) {
    const im = document.createElement('span');
    im.className = 'counter-badge counter-token';
    im.textContent = `👁 Intimidated: ${opp.intimidated.length}`;
    oppPilesEl.append(im);
  }
  if (opp.agilityTokens > 0) {
    const ag = document.createElement('span');
    ag.className = 'counter-badge counter-ap';
    ag.textContent = `⚡ ${opp.agilityTokens} Agility`;
    oppPilesEl.append(ag);
  }
  if (opp.mightTokens > 0) {
    const mg = document.createElement('span');
    mg.className = 'counter-badge counter-token';
    mg.textContent = `💪 ${opp.mightTokens} Might`;
    oppPilesEl.append(mg);
  }
  if (opp.vigorTokens > 0) {
    const vg = document.createElement('span');
    vg.className = 'counter-badge counter-res';
    vg.textContent = `◈ ${opp.vigorTokens} Vigor`;
    oppPilesEl.append(vg);
  }
}

function renderHumanZone(humanLegal) {
  const me = gameState.players[HUMAN];
  const heroAction = humanLegal.find((a) => a.type === 'ACTIVATE_HERO' || a.type === 'ACTIVATE_HERO_REACTION');
  const heroPlayable = Boolean(heroAction);

  playerHeroSlot.replaceChildren(
    renderHeroCard(gameState, HUMAN, {
      playable: heroPlayable,
      onInspect: updatePreview,
      onClick: (card, owner) => {
        if (heroAction) {
          dispatchHumanAction(heroAction);
        } else {
          openInspectModal(card, owner);
        }
      },
    })
  );

  // Weapons & Equipment
  const gearNodes = [];
  for (const w of me.weapons) {
    const wPlayable = humanLegal.some((a) => a.type === 'ATTACK_WEAPON' && a.cardUid === w.uid);
    gearNodes.push(
      renderGearCard(gameState, HUMAN, w, {
        playable: wPlayable,
        onInspect: updatePreview,
        onClick: (card, owner) => {
          if (wPlayable) dispatchHumanAction({ type: 'ATTACK_WEAPON', cardUid: w.uid });
          else openInspectModal(card, owner);
        },
      })
    );
  }

  for (const eq of me.equipment) {
    const canDef = gameState.step === 'DEFEND' && isHumanTurnToAct(gameState) && canDefendWithCard(gameState, HUMAN, eq, 'equipment');
    const isStagedDef = gameState.pendingDefend.cards.some((d) => d.uid === eq.uid);
    const canActivate = humanLegal.some(
      (a) =>
        (a.type === 'ACTIVATE_EQUIPMENT' || a.type === 'ACTIVATE_TUNIC' || a.type === 'ACTIVATE_EQUIPMENT_REACTION') &&
        a.cardUid === eq.uid
    );
    gearNodes.push(
      renderGearCard(gameState, HUMAN, eq, {
        playable: canActivate || canDef,
        defending: isStagedDef,
        onInspect: updatePreview,
        onClick: (card, owner) => {
          if (canDef) {
            gameState = toggleDefendCard(gameState, HUMAN, eq.uid, 'equipment');
            renderAll();
          } else if (canActivate) {
            const act = humanLegal.find(
              (a) =>
                (a.type === 'ACTIVATE_EQUIPMENT' || a.type === 'ACTIVATE_TUNIC' || a.type === 'ACTIVATE_EQUIPMENT_REACTION') &&
                a.cardUid === eq.uid
            );
            dispatchHumanAction(act);
          } else {
            openInspectModal(card, owner);
          }
        },
      })
    );
  }
  playerArenaGear.replaceChildren(...gearNodes);

  // Counters (AP, Resources, Runechants, Seismic Surges)
  playerCountersEl.replaceChildren();
  const apBadge = document.createElement('span');
  apBadge.className = 'counter-badge counter-ap';
  apBadge.textContent = `AP: ${me.actionPoints}`;
  const resBadge = document.createElement('span');
  resBadge.className = 'counter-badge counter-res';
  resBadge.textContent = `Resources: ${me.resources}`;
  playerCountersEl.append(apBadge, resBadge);

  if (me.runechants > 0) {
    const rc = document.createElement('span');
    rc.className = 'counter-badge counter-token';
    rc.textContent = `⚡ ${me.runechants} Runechant`;
    playerCountersEl.append(rc);
  }
  if (me.seismicSurges > 0) {
    const ss = document.createElement('span');
    ss.className = 'counter-badge counter-token';
    ss.textContent = `⛰ ${me.seismicSurges} Seismic Surge`;
    playerCountersEl.append(ss);
  }
  if (me.turnFlags.chargedThisTurn > 0) {
    const ch = document.createElement('span');
    ch.className = 'counter-badge counter-res';
    ch.textContent = `☀ Charged (${me.turnFlags.chargedThisTurn})`;
    playerCountersEl.append(ch);
  }
  if (me.courageTokens > 0) {
    const cg = document.createElement('span');
    cg.className = 'counter-badge counter-token';
    cg.textContent = `🛡 +${me.courageTokens} Courage`;
    playerCountersEl.append(cg);
  }
  if (me.quickenTokens > 0) {
    const qk = document.createElement('span');
    qk.className = 'counter-badge counter-ap';
    qk.textContent = `⚡ ${me.quickenTokens} Quicken`;
    playerCountersEl.append(qk);
  }
  if (me.agilityTokens > 0) {
    const ag = document.createElement('span');
    ag.className = 'counter-badge counter-ap';
    ag.textContent = `⚡ ${me.agilityTokens} Agility`;
    playerCountersEl.append(ag);
  }
  if (me.mightTokens > 0) {
    const mg = document.createElement('span');
    mg.className = 'counter-badge counter-token';
    mg.textContent = `💪 ${me.mightTokens} Might`;
    playerCountersEl.append(mg);
  }
  if (me.vigorTokens > 0) {
    const vg = document.createElement('span');
    vg.className = 'counter-badge counter-res';
    vg.textContent = `◈ ${me.vigorTokens} Vigor`;
    playerCountersEl.append(vg);
  }
  if (me.turnFlags.ampArcane > 0) {
    const amp = document.createElement('span');
    amp.className = 'counter-badge counter-token';
    amp.textContent = `✦ Amp +${me.turnFlags.ampArcane}`;
    playerCountersEl.append(amp);
  }
  if (me.intimidated?.length > 0) {
    const im = document.createElement('span');
    im.className = 'counter-badge counter-token';
    im.textContent = `👁 Intimidated: ${me.intimidated.length}`;
    playerCountersEl.append(im);
  }

  // Player Piles + Interactive Arsenal
  const arsenalPlayable = me.arsenal && humanLegal.some((a) => a.from === 'arsenal' && a.cardUid === me.arsenal.uid);
  const arsenalLabel = me.arsenal ? getCardDef(gameState, me.arsenal).name : 'Empty';
  const arsenalImg = me.arsenal ? getCardImageUrl(getCardDef(gameState, me.arsenal)) : null;
  const myTopPitch = me.pitch.length ? getCardImageUrl(getCardDef(gameState, me.pitch[me.pitch.length - 1])) : null;
  const myTopGy = me.graveyard.length ? getCardImageUrl(getCardDef(gameState, me.graveyard[me.graveyard.length - 1])) : null;
  const myTopSoul = me.soul.length ? getCardImageUrl(getCardDef(gameState, me.soul[me.soul.length - 1])) : null;
  const myHeroDef = getCardDef(gameState, me.hero);

  const arsBtn = makePileButton('Arsenal', arsenalLabel, () => {
    if (!me.arsenal) return;
    if (arsenalPlayable) {
      const act = humanLegal.find((a) => a.from === 'arsenal' && a.cardUid === me.arsenal.uid);
      dispatchHumanAction(act);
    } else {
      openInspectModal(me.arsenal, HUMAN);
    }
  }, { thumbUrl: arsenalImg });
  if (arsenalPlayable) arsBtn.classList.add('pile-arsenal-ready');
  if (me.arsenal) {
    arsBtn.addEventListener('mouseenter', () => updatePreview(me.arsenal, HUMAN));
    arsBtn.addEventListener('focus', () => updatePreview(me.arsenal, HUMAN));
  }

  const myPiles = [
    arsBtn,
    makePileButton('Deck', me.deck.length, null, { cardBack: me.deck.length > 0 }),
    makePileButton('Pitch', me.pitch.length, () => openZoneModal('Your Pitch Zone (returns to deck bottom at End Phase)', me.pitch, HUMAN), { thumbUrl: myTopPitch }),
    makePileButton('Graveyard', me.graveyard.length, () => openZoneModal('Your Graveyard', me.graveyard, HUMAN), { thumbUrl: myTopGy }),
  ];
  if (me.soul.length > 0 || myHeroDef?.effects?.boltynHero || myHeroDef?.subtypes?.includes('Light')) {
    myPiles.push(
      makePileButton('Soul', me.soul.length, () => openZoneModal('Your Hero Soul', me.soul, HUMAN), { thumbUrl: myTopSoul })
    );
  }
  playerPilesEl.replaceChildren(...myPiles);

  // Player Hand
  playerHandEl.replaceChildren();
  for (const card of me.hand) {
    const matchingAction = findHandCardAction(humanLegal, card.uid);
    const canDef = gameState.step === 'DEFEND' && isHumanTurnToAct(gameState) && canDefendWithCard(gameState, HUMAN, card, 'hand');
    const isStagedDef = gameState.pendingDefend.cards.some((d) => d.uid === card.uid);

    const cardEl = renderPlayableCard(gameState, HUMAN, card, {
      from: 'hand',
      playable: Boolean(matchingAction) || canDef,
      defending: isStagedDef,
      onInspect: updatePreview,
      onContextInspect: openInspectModal,
      onClick: (c, owner) => {
        if (canDef) {
          gameState = toggleDefendCard(gameState, HUMAN, c.uid, 'hand');
          renderAll();
        } else if (matchingAction) {
          dispatchHumanAction(matchingAction);
        } else {
          openInspectModal(c, owner);
        }
      },
    });
    playerHandEl.append(cardEl);
  }
}

function findHandCardAction(legalActions, cardUid) {
  return legalActions.find(
    (a) =>
      (a.type === 'PLAY_ACTION_CARD' && a.from === 'hand' && a.cardUid === cardUid) ||
      (a.type === 'PLAY_REACTION' && a.from === 'hand' && a.cardUid === cardUid) ||
      (a.type === 'CHARGE_CARD' && a.cardUid === cardUid) ||
      (a.type === 'SINK_TO_BOTTOM' && a.cardUid === cardUid) ||
      (a.type === 'LOAD_ARROW_CARD' && a.cardUid === cardUid) ||
      (a.type === 'PITCH_CARD' && a.cardUid === cardUid) ||
      (a.type === 'SET_ARSENAL' && a.cardUid === cardUid) ||
      (a.type === 'TRIGGER_KATSU_TUTOR' && a.discardUid === cardUid)
  );
}

function makePileButton(label, value, onClick, { thumbUrl = null, cardBack = false } = {}) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'pile-btn';
  if (!onClick) btn.disabled = true;

  if (thumbUrl) {
    btn.classList.add('has-art');
    const img = document.createElement('img');
    img.className = 'pile-bg-art';
    img.src = thumbUrl;
    img.alt = '';
    img.loading = 'lazy';
    img.decoding = 'async';
    img.width = 450;
    img.height = 628;
    img.addEventListener('error', () => img.remove());
    btn.append(img);
  } else if (cardBack) {
    btn.classList.add('has-card-back');
  }

  const content = document.createElement('div');
  content.className = 'pile-content';
  const lbl = document.createElement('span');
  lbl.textContent = label;
  const val = document.createElement('strong');
  val.textContent = String(value);
  content.append(lbl, val);
  btn.append(content);

  if (onClick) btn.addEventListener('click', onClick);
  return btn;
}

function renderCombatChain() {
  combatChainPanel.replaceChildren();
  if (!gameState.chainOpen || gameState.combatChain.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'arena-empty-msg';
    empty.textContent = gameState.turnPlayer === HUMAN
      ? 'Combat Chain is empty — play an Action card or Weapon attack below.'
      : 'Combat Chain is empty — Computer is taking its turn...';
    combatChainPanel.append(empty);
    return;
  }

  for (let i = 0; i < gameState.combatChain.length; i++) {
    const link = gameState.combatChain[i];
    const isActive = i === gameState.combatChain.length - 1;
    const totals = computeLinkTotals(gameState, link);

    // Include staged pendingDefend preview if on active link in DEFEND step
    let previewDef = totals.defense;
    if (isActive && gameState.step === 'DEFEND' && gameState.pendingDefend.cards.length > 0) {
      const defenderIdx = 1 - link.attackerIndex;
      for (const s of gameState.pendingDefend.cards) {
        const p = gameState.players[defenderIdx];
        const c = s.from === 'hand'
          ? p.hand.find((x) => x.uid === s.uid)
          : p.equipment.find((x) => x.uid === s.uid);
        if (c) previewDef += getCardDef(gameState, c)?.defense || 0;
      }
    }
    const previewNet = Math.max(0, totals.power - previewDef);

    const box = document.createElement('div');
    box.className = `chain-link-card${isActive ? ' chain-link-active' : ''}`;

    const hdr = document.createElement('div');
    hdr.className = 'chain-link-header';
    const title = document.createElement('span');
    title.textContent = `Link ${link.linkNumber} · ${gameState.players[link.attackerIndex].name}`;
    const math = document.createElement('span');
    math.className = `chain-math ${previewNet > 0 ? 'chain-math-hit' : 'chain-math-blocked'}`;
    math.textContent = `⚔ ${totals.power} vs 🛡 ${previewDef} (${previewNet > 0 ? `${previewNet} Dmg` : 'Blocked'})`;
    hdr.append(title, math);

    const row = document.createElement('div');
    row.className = 'chain-cards-row';

    const atkEl = renderPlayableCard(gameState, link.attackerIndex, link.attackCard, {
      compact: true,
      onInspect: updatePreview,
      onClick: openInspectModal,
    });
    row.append(atkEl);

    const defItems = [
      ...link.defendingCards.map((d) => ({ card: d.card, owner: 1 - link.attackerIndex })),
      ...link.defenseReactions.map((dr) => ({ card: dr, owner: 1 - link.attackerIndex })),
    ];

    if (isActive && gameState.step === 'DEFEND') {
      const defIdx = 1 - link.attackerIndex;
      const dp = gameState.players[defIdx];
      for (const s of gameState.pendingDefend.cards) {
        const c = s.from === 'hand' ? dp.hand.find((x) => x.uid === s.uid) : dp.equipment.find((x) => x.uid === s.uid);
        if (c) defItems.push({ card: c, owner: defIdx });
      }
    }

    if (defItems.length > 0 || link.attackReactions.length > 0) {
      const vs = document.createElement('span');
      vs.className = 'chain-vs';
      vs.textContent = 'VS';
      row.append(vs);

      const stack = document.createElement('div');
      stack.className = 'chain-defenders-stack';
      for (const ar of link.attackReactions) {
        stack.append(
          renderPlayableCard(gameState, link.attackerIndex, ar, {
            compact: true,
            onInspect: updatePreview,
            onClick: openInspectModal,
          })
        );
      }
      for (const di of defItems) {
        stack.append(
          renderPlayableCard(gameState, di.owner, di.card, {
            compact: true,
            onInspect: updatePreview,
            onClick: openInspectModal,
          })
        );
      }
      row.append(stack);
    }

    const tags = document.createElement('div');
    tags.className = 'chain-tags';
    if (link.hasGoAgain) tags.append(makeTag('Go Again'));
    if (link.hasDominate) tags.append(makeTag('Dominate'));
    if (link.hasOverpower) tags.append(makeTag('Overpower'));
    if (link.comboActive) tags.append(makeTag('Combo Active'));
    if (link.resolved) tags.append(makeTag(link.hit ? `HIT (${link.netDamage})` : 'Blocked'));

    box.append(hdr, row);
    if (tags.childElementCount > 0) box.append(tags);
    combatChainPanel.append(box);
  }
}

function makeTag(text) {
  const s = document.createElement('span');
  s.className = 'tag-pill';
  s.textContent = text;
  return s;
}

function renderActionPromptBar(humanLegal) {
  actionPromptBar.replaceChildren();
  const prompt = document.createElement('span');
  prompt.className = 'prompt-text';
  const actionsDiv = document.createElement('div');
  actionsDiv.className = 'prompt-actions';

  if (gameState.step === 'GAME_OVER') {
    prompt.textContent = gameState.winReason || 'Match Complete.';
    const rematchBtn = makeButton('New Match', 'btn btn-primary', () => setupDialog.showModal());
    actionsDiv.append(rematchBtn);
    actionPromptBar.append(prompt, actionsDiv);
    return;
  }

  if (!isHumanTurnToAct(gameState)) {
    prompt.textContent = `Computer (${gameState.players[AI].name}) is deciding...`;
    actionPromptBar.append(prompt, actionsDiv);
    return;
  }

  const me = gameState.players[HUMAN];

  if (gameState.step === 'ACTION') {
    prompt.textContent = me.actionPoints > 0
      ? 'Your Action Phase — Click a highlighted card, Weapon, or Hero/Equipment ability, or End Turn.'
      : '0 Action Points remaining — Close Chain or End Turn.';

    if (gameState.chainOpen) {
      actionsDiv.append(makeButton('Close Chain', 'btn btn-secondary', () => dispatchHumanAction({ type: 'CLOSE_CHAIN' })));
    }
    for (const wAct of humanLegal.filter((a) => a.type === 'DISCARD_WINDUP')) {
      const wCard = me.hand.find((c) => c.uid === wAct.cardUid);
      const wDef = wCard ? getCardDef(gameState, wCard) : null;
      if (wDef) {
        const tok = wDef.effects.windupToken;
        const tokName = tok.charAt(0).toUpperCase() + tok.slice(1);
        actionsDiv.append(
          makeButton(`Discard ${wDef.name} → ${tokName}`, 'btn btn-emerald btn-sm', () => dispatchHumanAction(wAct))
        );
      }
    }
    actionsDiv.append(makeButton('End Turn', 'btn btn-primary', () => dispatchHumanAction({ type: 'END_TURN' })));
  } else if (gameState.step === 'SINK_CARD') {
    const ps = gameState.pendingSink;
    prompt.textContent = `${ps.sourceName} — Click a card in your hand to put on the bottom of your deck and draw a card, or Skip.`;
    actionsDiv.append(
      makeButton('Skip (Keep Hand)', 'btn btn-secondary', () => dispatchHumanAction({ type: 'SKIP_SINK' }))
    );
  } else if (gameState.step === 'LOAD_ARROW') {
    prompt.textContent = 'Bow Activated — Click a highlighted Arrow card in your hand to load face-up into your Arsenal.';
  } else if (gameState.step === 'CHARGE_SOUL') {
    const pc = gameState.pendingCharge;
    const chargedCount = pc.chargedCards.length;
    prompt.textContent = pc.maxCharges > 1
      ? `Charge Your Soul (${chargedCount} charged) — Click cards in your hand to put into Soul, or click Done.`
      : `Charge Your Soul — Click a highlighted card in your hand to put into your Soul, or Skip Charging.`;
    actionsDiv.append(
      makeButton(
        chargedCount > 0 ? `Done Charging (${chargedCount})` : 'Skip Charging',
        'btn btn-secondary',
        () => dispatchHumanAction({ type: 'DONE_CHARGE' })
      )
    );
  } else if (gameState.step === 'PAY_COST') {
    const pay = gameState.pendingPayment;
    const rem = Math.max(0, pay.costRequired - me.resources);
    prompt.textContent = `Pay Cost (${pay.costRequired} total, ${rem} more needed) — Click cards in your hand to Pitch.`;
    if (pay.pitchedCount === 0) {
      actionsDiv.append(makeButton('Cancel', 'btn btn-ghost', () => dispatchHumanAction({ type: 'CANCEL_PAYMENT' })));
    }
  } else if (gameState.step === 'DEFEND') {
    const link = getActiveChainLink(gameState);
    const stagedCount = gameState.pendingDefend.cards.length;
    prompt.textContent = `Defend Step — Click hand cards or equipment to block (${stagedCount} selected)${link?.hasDominate ? ' [Dominate: max 1 from hand]' : ''}.`;
    actionsDiv.append(
      makeButton(
        stagedCount > 0 ? `Confirm Block (${stagedCount})` : 'Take Damage (No Block)',
        stagedCount > 0 ? 'btn btn-emerald' : 'btn btn-danger',
        () => dispatchHumanAction({ type: 'SUBMIT_DEFEND' })
      )
    );
  } else if (gameState.step === 'REACTION') {
    const isAtk = gameState.turnPlayer === HUMAN;
    const canBoltynReact = humanLegal.some((a) => a.type === 'ACTIVATE_HERO_REACTION');
    const heroDef = getCardDef(gameState, me.hero);
    const link = getActiveChainLink(gameState);

    prompt.textContent = isAtk
      ? 'Reaction Step — Play an Attack Reaction (or Hero/Equipment reaction), or Pass.'
      : 'Reaction Step — Play a Defense Reaction (from Hand or Arsenal), or Pass.';

    if (isAtk && heroDef?.effects?.boltynHero && link) {
      if (canBoltynReact) {
        actionsDiv.append(
          makeButton('Banish Soul → Go Again', 'btn btn-emerald', () => dispatchHumanAction({ type: 'ACTIVATE_HERO_REACTION' }))
        );
      } else {
        const totals = computeLinkTotals(gameState, link);
        const basePower = getCardDef(gameState, link.attackCard)?.power || 0;
        let reason = 'Unavailable';
        if (link.hasGoAgain) reason = 'Already Go Again';
        else if (me.soul.length === 0) reason = 'No Soul';
        else if (totals.power <= basePower) reason = `Needs Power > ${basePower}`;
        const disabledBtn = makeButton(`Banish Soul → Go Again (${reason})`, 'btn btn-secondary', () => {});
        disabledBtn.disabled = true;
        actionsDiv.append(disabledBtn);
      }
    }
    actionsDiv.append(makeButton('Pass Reaction', 'btn btn-primary', () => dispatchHumanAction({ type: 'PASS_REACTION' })));
  } else if (gameState.step === 'ARCANE_BARRIER') {
    const pa = gameState.pendingArcane;
    prompt.textContent = `Incoming ${pa.amount} Arcane Damage (${pa.reason}) — Prevent with Arcane Barrier?`;
    for (const act of humanLegal) {
      const label = act.preventAmount === 0
        ? `Take ${pa.amount} Arcane`
        : `Prevent ${act.preventAmount} (Pay ${act.preventAmount} Res)`;
      actionsDiv.append(
        makeButton(label, act.preventAmount === 0 ? 'btn btn-danger' : 'btn btn-emerald', () => dispatchHumanAction(act))
      );
    }
  } else if (gameState.step === 'KATSU_TUTOR') {
    prompt.textContent = 'Katsu Trigger — Click a card in hand to discard & tutor a 0-cost card, or Skip.';
    actionsDiv.append(makeButton('Skip Katsu', 'btn btn-secondary', () => dispatchHumanAction({ type: 'SKIP_KATSU_TUTOR' })));
  } else if (gameState.step === 'END_PHASE_ARSENAL') {
    prompt.textContent = 'End Phase — Click 1 card in your hand to place face-down into Arsenal, or Skip.';
    actionsDiv.append(makeButton('Skip Arsenal', 'btn btn-secondary', () => dispatchHumanAction({ type: 'SKIP_ARSENAL' })));
  }

  actionPromptBar.append(prompt, actionsDiv);
}

function makeButton(label, cls, onClick) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = cls;
  b.textContent = label;
  b.addEventListener('click', onClick);
  return b;
}

function renderCombatLog() {
  combatLogEl.replaceChildren();
  const entries = gameState.log.toReversed();
  for (const entry of entries) {
    const li = document.createElement('li');
    li.className = `log-entry log-${entry.category || 'info'}`;
    li.textContent = `[T${entry.turn}] ${entry.message}`;
    combatLogEl.append(li);
  }
}

// =========================================================================
// SAVE & RESTORE GAME UI
// =========================================================================

const STEP_LABELS = {
  ACTION: 'Action Phase',
  CHARGE_SOUL: 'Charge Soul',
  SINK_CARD: 'Sink Card',
  LOAD_ARROW: 'Load Arrow',
  PAY_COST: 'Pitch Cost',
  DEFEND: 'Defend Step',
  REACTION: 'Reaction Step',
  ARCANE_BARRIER: 'Arcane Barrier',
  KATSU_TUTOR: 'Katsu Trigger',
  END_PHASE_ARSENAL: 'Arsenal Step',
  GAME_OVER: 'Match Complete',
};

const saveTimestampFormatter = new Intl.DateTimeFormat(undefined, {
  dateStyle: 'medium',
  timeStyle: 'short',
});

function formatSavedAt(isoStr) {
  if (!isoStr) return '';
  const dt = new Date(isoStr);
  return Number.isNaN(dt.getTime()) ? '' : saveTimestampFormatter.format(dt);
}

function showSaveStatus(message, isError = false) {
  saveStatusMsgEl.textContent = message;
  saveStatusMsgEl.classList.toggle('save-status-error', isError);
}

function resolveHeroImageForSave(heroId, stateRef = null) {
  const def =
    stateRef?.cardRegistry?.[heroId] ||
    CARD_DATABASE[heroId] ||
    Object.values(ALL_DEFAULT_DECKS).find((d) => d.hero === heroId)?.customCards?.[heroId] ||
    null;
  return def ? getCardImageUrl(def) : null;
}

function buildSaveHeroThumbs(summary, stateRef = null) {
  const wrap = document.createElement('div');
  wrap.className = 'save-thumbs';

  const mkThumb = (heroId, heroName) => {
    const box = document.createElement('div');
    box.className = 'save-hero-thumb';
    box.title = heroName;
    const url = resolveHeroImageForSave(heroId, stateRef);
    if (url) {
      const img = document.createElement('img');
      img.src = url;
      img.alt = heroName;
      img.loading = 'lazy';
      img.width = 450;
      img.height = 628;
      box.append(img);
    }
    return box;
  };

  const vs = document.createElement('span');
  vs.className = 'save-vs-dot';
  vs.textContent = 'VS';

  wrap.append(
    mkThumb(summary.playerHeroId, summary.playerHeroName),
    vs,
    mkThumb(summary.aiHeroId, summary.aiHeroName)
  );
  return wrap;
}

function renderSaveModal({ refreshDefaultName = false } = {}) {
  if (!gameState) return;
  const curSummary = extractSaveSummary(gameState);

  if (refreshDefaultName || !saveNameInput.value.trim()) {
    saveNameInput.value = formatDefaultSaveName(gameState);
  }

  // Render active match summary card
  saveCurrentSummaryEl.replaceChildren();
  const curLeft = document.createElement('div');
  curLeft.className = 'save-slot-left';
  const curInfo = document.createElement('div');
  curInfo.className = 'save-slot-info';
  const curTitle = document.createElement('div');
  curTitle.className = 'save-slot-title';
  curTitle.textContent = `${curSummary.playerHeroName} (${curSummary.playerLife} ♥) vs ${curSummary.aiHeroName} (${curSummary.aiLife} ♥)`;
  const curMeta = document.createElement('div');
  curMeta.className = 'save-slot-meta';
  curMeta.textContent = `Turn ${curSummary.turnNumber} · ${STEP_LABELS[curSummary.step] || curSummary.step} · ${curSummary.playerDeckName}`;
  curInfo.append(curTitle, curMeta);
  curLeft.append(buildSaveHeroThumbs(curSummary, gameState), curInfo);
  saveCurrentSummaryEl.append(curLeft);

  // Render Auto-Save checkpoint
  autosaveSlotWrap.replaceChildren();
  const auto = loadAutoSave();
  if (auto) {
    autosaveSlotWrap.append(
      renderSaveSlotRow(auto.payload, auto.state, { isAutosave: true })
    );
  }

  // Render manual save slots
  const slots = loadSaveSlots();
  saveSlotsListEl.replaceChildren();
  noSavesNoteEl.hidden = slots.length > 0;
  for (const slot of slots) {
    const li = document.createElement('li');
    li.append(renderSaveSlotRow(slot, slot.state, { isAutosave: false }));
    saveSlotsListEl.append(li);
  }
}

function renderSaveSlotRow(slotPayload, slotState, { isAutosave = false } = {}) {
  const s = slotPayload.summary || extractSaveSummary(slotState);
  const card = document.createElement('div');
  card.className = `save-slot-card${isAutosave ? ' save-slot-autosave' : ''}`;

  const left = document.createElement('div');
  left.className = 'save-slot-left';

  const info = document.createElement('div');
  info.className = 'save-slot-info';
  const title = document.createElement('div');
  title.className = 'save-slot-title';
  title.textContent = isAutosave ? '⚡ Auto-Save Checkpoint' : slotPayload.name;

  const meta = document.createElement('div');
  meta.className = 'save-slot-meta';
  const timeLabel = formatSavedAt(slotPayload.savedAt);
  meta.textContent = `T${s.turnNumber} · ${STEP_LABELS[s.step] || s.step} · ${s.playerLife}♥ vs ${s.aiLife}♥${timeLabel ? ` · ${timeLabel}` : ''}`;

  info.append(title, meta);
  left.append(buildSaveHeroThumbs(s, slotState), info);

  const actions = document.createElement('div');
  actions.className = 'save-slot-actions';

  actions.append(
    makeButton('Restore', 'btn btn-emerald btn-sm', () => {
      applyRestoredSavePayload(slotPayload);
      saveDialog.close();
    })
  );

  if (!isAutosave) {
    actions.append(
      makeButton('Overwrite', 'btn btn-secondary btn-sm', () => {
        const updated = saveGameToSlot(gameState, {
          id: slotPayload.id,
          name: saveNameInput.value.trim() || slotPayload.name,
          playerDeckId: playerDeckSelect.value,
          aiDeckId: aiDeckSelect.value,
        });
        showSaveStatus(`✓ Updated slot "${updated.name}".`);
        renderSaveModal();
      })
    );
  }

  actions.append(
    makeButton('Export', 'btn btn-secondary btn-sm', () => {
      downloadSavePayloadAsJson(slotPayload);
    })
  );

  if (!isAutosave) {
    actions.append(
      makeButton('Delete', 'btn btn-ghost btn-sm', () => {
        deleteSaveSlot(slotPayload.id);
        showSaveStatus(`Deleted save slot "${slotPayload.name}".`);
        renderSaveModal();
      })
    );
  }

  card.append(left, actions);
  return card;
}

function applyRestoredSavePayload(payloadOrJson) {
  clearTimeout(aiTimer);
  const { state, meta } = restoreStateFromPayload(payloadOrJson);
  const decks = getAllDecksMap();
  const nextPlayerId = meta.playerDeckId && decks[meta.playerDeckId] ? meta.playerDeckId : playerDeckSelect.value;
  const nextAiId = meta.aiDeckId && decks[meta.aiDeckId] ? meta.aiDeckId : aiDeckSelect.value;
  populateDeckSelectors(nextPlayerId, nextAiId);

  gameState = state;
  lastInspected = null;
  gameoverDialog.close();
  persistCurrentAutoSave();
  renderAll();
  checkEndAndScheduleAI();
  return meta;
}

function downloadSavePayloadAsJson(stateOrPayload) {
  const jsonText = serializeSaveToJson(stateOrPayload, {
    name: saveNameInput.value.trim() || formatDefaultSaveName(gameState),
    playerDeckId: playerDeckSelect.value,
    aiDeckId: aiDeckSelect.value,
  });
  const s = stateOrPayload?.summary || extractSaveSummary(gameState);
  const slug = `fab-save-t${s.turnNumber}-${s.playerHeroName}-vs-${s.aiHeroName}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  const blob = new Blob([jsonText], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${slug}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// =========================================================================
// INSPECTOR, PREVIEW, AND MODALS
// =========================================================================

function updatePreview(cardInst, ownerIndex) {
  lastInspected = { cardInst, ownerIndex };
  hoverPreviewEl.replaceChildren(renderCardDetailsBox(gameState, cardInst, ownerIndex));
}

function openInspectModal(cardInst, ownerIndex) {
  updatePreview(cardInst, ownerIndex);
  inspectDialogBody.replaceChildren(renderCardDetailsBox(gameState, cardInst, ownerIndex, { large: true }));
  inspectDialog.showModal();
}

function openZoneModal(title, cards, ownerIndex) {
  zoneDialogTitle.textContent = title;
  zoneDialogBody.replaceChildren();
  if (!cards || cards.length === 0) {
    const p = document.createElement('p');
    p.className = 'muted-note';
    p.textContent = 'No cards in this zone.';
    zoneDialogBody.append(p);
  } else {
    for (const c of cards) {
      zoneDialogBody.append(
        renderPlayableCard(gameState, ownerIndex, c, {
          compact: true,
          onInspect: updatePreview,
          onClick: openInspectModal,
        })
      );
    }
  }
  zoneDialog.showModal();
}

function showGameOverModal() {
  gameoverBody.replaceChildren();
  const h2 = document.createElement('h2');
  h2.textContent = gameState.winner === HUMAN ? 'Victory!' : 'Defeat';
  const p = document.createElement('p');
  p.textContent = gameState.winReason;

  const stats = document.createElement('p');
  stats.className = 'field-hint';
  stats.textContent = `Completed on Turn ${gameState.turnNumber} · Your Life: ${gameState.players[HUMAN].life} · Computer Life: ${gameState.players[AI].life}`;

  const row = document.createElement('div');
  row.className = 'setup-actions';
  row.style.justifyContent = 'center';
  row.append(
    makeButton('Play Again', 'btn btn-primary', () => startNewMatch()),
    makeButton('Change Decks', 'btn btn-secondary', () => {
      gameoverDialog.close();
      setupDialog.showModal();
    })
  );

  gameoverBody.append(h2, p, stats, row);
  if (!gameoverDialog.open) gameoverDialog.showModal();
}

// =========================================================================
// FABRARY IMPORTER UI
// =========================================================================

function setFabraryActionsEnabled(enabled) {
  playFabraryPlayerBtn.disabled = !enabled;
  playFabraryAiBtn.disabled = !enabled;
  saveFabraryBtn.disabled = !enabled;
}

function applyParsedFabraryDeck(parsed) {
  pendingParsedDeck = parsed;
  if (!fabraryDeckNameInput.value.trim() || fabraryDeckNameInput.dataset.autoFilled === 'true') {
    fabraryDeckNameInput.value = parsed.name;
    fabraryDeckNameInput.dataset.autoFilled = 'true';
  }
  renderImportPreview(parsed);
  setFabraryActionsEnabled(true);
}

function renderFabraryError(err) {
  importResultEl.replaceChildren();
  setFabraryActionsEnabled(false);
  pendingParsedDeck = null;

  const p = document.createElement('p');
  p.textContent = err.message;
  importResultEl.append(p);

  if (err.fabraryUrl) {
    const row = document.createElement('div');
    row.className = 'import-actions';
    row.style.marginBlockStart = '0.55rem';
    const link = document.createElement('a');
    link.href = err.fabraryUrl;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.className = 'btn btn-secondary btn-sm';
    link.textContent = 'Open Deck on Fabrary ↗';
    row.append(link);
    importResultEl.append(row);
  }
}

async function handleFetchFabraryUrl() {
  const urlVal = fabraryUrlInput.value.trim();
  if (!urlVal) return;
  importResultEl.replaceChildren();
  const loading = document.createElement('p');
  loading.className = 'muted-note';
  loading.textContent = 'Checking Fabrary deck link...';
  importResultEl.append(loading);

  try {
    const parsed = await fetchFabraryDeckByUrl(urlVal);
    fabraryDeckNameInput.dataset.autoFilled = 'true';
    applyParsedFabraryDeck(parsed);
  } catch (err) {
    renderFabraryError(err);
  }
}

function handleParseFabrary() {
  const raw = fabraryInput.value.trim();
  if (isFabraryUrl(raw)) {
    fabraryUrlInput.value = raw;
    handleFetchFabraryUrl();
    return;
  }

  importResultEl.replaceChildren();
  setFabraryActionsEnabled(false);
  pendingParsedDeck = null;

  try {
    const parsed = parseFabraryDeck(raw);
    applyParsedFabraryDeck(parsed);
  } catch (err) {
    renderFabraryError(err);
  }
}

function renderImportPreview(parsed) {
  importResultEl.replaceChildren();
  const lookup = (id) => parsed.customCards?.[id] || CARD_DATABASE[id];
  const heroDef = lookup(parsed.hero) || { name: parsed.hero, class: 'Generic', life: 40, intellect: 4 };
  const heroUrl = getCardImageUrl(heroDef);

  // Header with Hero image + summary
  const hdr = document.createElement('div');
  hdr.className = 'import-preview-header';
  if (heroUrl) {
    const hThumb = document.createElement('div');
    hThumb.className = 'import-hero-thumb';
    const img = document.createElement('img');
    img.src = heroUrl;
    img.alt = heroDef.name;
    img.width = 450;
    img.height = 628;
    hThumb.append(img);
    hdr.append(hThumb);
  }

  const hdrText = document.createElement('div');
  const h3 = document.createElement('h3');
  h3.textContent = heroDef.name;
  const meta = document.createElement('p');
  meta.className = 'field-hint';
  const invCount = parsed.inventory?.length || 0;
  meta.textContent = `${heroDef.class || 'Hero'} · ♥ ${heroDef.life || 40} · ✦ ${heroDef.intellect || 4} · Main: ${parsed.cards.length} · Gear: ${parsed.weapons.length + parsed.equipment.length}${invCount ? ` · Sideboard: ${invCount}` : ''}`;
  const matchNote = document.createElement('p');
  matchNote.className = 'field-hint';
  matchNote.textContent = `${parsed.matchedCount} official FAB card(s) matched (${parsed.scriptedCount || 0} full scripted, ${parsed.catalogCount || 0} official catalog).`;
  hdrText.append(h3, meta, matchNote);
  hdr.append(hdrText);
  importResultEl.append(hdr);

  // Pitch distribution pills
  const pc = parsed.pitchCounts || { 1: 0, 2: 0, 3: 0 };
  const pitchRow = document.createElement('div');
  pitchRow.className = 'pitch-badges-row';
  const mkPitchPill = (pNum, lbl) => {
    const s = document.createElement('span');
    s.className = `pitch-count-pill pitch-count-${pNum}`;
    s.textContent = `${lbl}: ${pc[pNum] || 0}`;
    return s;
  };
  pitchRow.append(
    mkPitchPill(1, 'Red (1)'),
    mkPitchPill(2, 'Yellow (2)'),
    mkPitchPill(3, 'Blue (3)')
  );
  importResultEl.append(pitchRow);

  if (parsed.syntheticNames.length > 0) {
    const synNote = document.createElement('p');
    synNote.className = 'field-hint';
    synNote.textContent = `Unrecognized custom cards (${parsed.syntheticNames.length}): ${parsed.syntheticNames.slice(0, 5).join(', ')}${parsed.syntheticNames.length > 5 ? '...' : ''}`;
    importResultEl.append(synNote);
  }

  if (parsed.warnings.length === 0) {
    const ok = document.createElement('p');
    ok.className = 'legality-ok';
    ok.textContent = '✓ Classic Constructed Legal (60+ main deck, valid equipment & copy limits)';
    importResultEl.append(ok);
  } else {
    const ul = document.createElement('ul');
    ul.className = 'warning-list';
    for (const w of parsed.warnings) {
      const li = document.createElement('li');
      li.textContent = w;
      ul.append(li);
    }
    importResultEl.append(ul);
  }

  // Quick deck size fixers (< 60 pad, > 60 trim to 60)
  const fixRow = document.createElement('div');
  fixRow.className = 'import-actions';
  fixRow.style.marginBlockStart = '0.45rem';
  if (parsed.cards.length < 60) {
    fixRow.append(
      makeButton('Auto-Pad Deck to 60 Cards', 'btn btn-secondary btn-sm', () => {
        pendingParsedDeck = padDeckTo60(pendingParsedDeck);
        renderImportPreview(pendingParsedDeck);
      })
    );
  } else if (parsed.cards.length > 60) {
    fixRow.append(
      makeButton(`Trim Main Deck to 60 (Move ${parsed.cards.length - 60} to Sideboard)`, 'btn btn-secondary btn-sm', () => {
        pendingParsedDeck = trimDeckTo60(pendingParsedDeck);
        renderImportPreview(pendingParsedDeck);
      })
    );
  }
  if (fixRow.childElementCount > 0) importResultEl.append(fixRow);

  // Arena Gear strip
  const gearIds = [...parsed.weapons, ...parsed.equipment];
  if (gearIds.length > 0) {
    const gLabel = document.createElement('div');
    gLabel.className = 'import-section-label';
    gLabel.textContent = `Active Weapons & Equipment (${gearIds.length})`;
    const gStrip = document.createElement('div');
    gStrip.className = 'deck-loadout-strip';
    for (const gid of gearIds) {
      const gDef = lookup(gid);
      const gUrl = getCardImageUrl(gDef);
      const chip = document.createElement('div');
      chip.className = 'loadout-thumb';
      chip.title = gDef?.name || gid;
      if (gUrl) {
        const img = document.createElement('img');
        img.src = gUrl;
        img.alt = gDef?.name || gid;
        img.loading = 'lazy';
        img.width = 450;
        img.height = 628;
        chip.append(img);
      }
      gStrip.append(chip);
    }
    importResultEl.append(gLabel, gStrip);
  }

  // Main deck visual card gallery
  const groups = parsed.groupedMain || [];
  if (groups.length > 0) {
    const mLabel = document.createElement('div');
    mLabel.className = 'import-section-label';
    mLabel.textContent = `Main Deck Cards (${parsed.cards.length})`;
    const gallery = document.createElement('div');
    gallery.className = 'import-card-gallery';

    for (const grp of groups) {
      const cDef = lookup(grp.id);
      const cUrl = getCardImageUrl(cDef);
      const tile = document.createElement('div');
      tile.className = 'import-card-tile';
      tile.title = `${grp.count}x ${cDef?.name || grp.id}`;
      if (cUrl) {
        const img = document.createElement('img');
        img.src = cUrl;
        img.alt = cDef?.name || grp.id;
        img.loading = 'lazy';
        img.width = 450;
        img.height = 628;
        tile.append(img);
      } else {
        const fallback = document.createElement('span');
        fallback.textContent = cDef?.name || grp.id;
        tile.append(fallback);
      }
      const badge = document.createElement('span');
      badge.className = 'qty-badge';
      badge.textContent = `${grp.count}×`;
      tile.append(badge);
      gallery.append(tile);
    }
    importResultEl.append(mLabel, gallery);
  }
}

function finalizeAndSavePendingDeck() {
  if (!pendingParsedDeck) return null;
  const chosenName = fabraryDeckNameInput.value.trim();
  if (chosenName) {
    pendingParsedDeck.name = chosenName;
  }
  saveCustomDeck(pendingParsedDeck);
  return pendingParsedDeck;
}

// =========================================================================
// WIRE UP EVENT LISTENERS & BOOT
// =========================================================================

document.getElementById('open-fabrary-btn').addEventListener('click', () => {
  fabraryDialog.showModal();
});

document.getElementById('setup-to-fabrary-btn').addEventListener('click', () => {
  setupDialog.close();
  fabraryDialog.showModal();
});

document.getElementById('open-setup-btn').addEventListener('click', () => {
  populateDeckSelectors(playerDeckSelect.value, aiDeckSelect.value);
  setupDialog.showModal();
});

document.getElementById('open-save-btn').addEventListener('click', () => {
  showSaveStatus('');
  renderSaveModal({ refreshDefaultName: true });
  saveDialog.showModal();
});

document.getElementById('save-slot-btn').addEventListener('click', () => {
  if (!gameState) return;
  try {
    const saved = saveGameToSlot(gameState, {
      name: saveNameInput.value.trim(),
      playerDeckId: playerDeckSelect.value,
      aiDeckId: aiDeckSelect.value,
    });
    showSaveStatus(`✓ Saved "${saved.name}"!`);
    renderSaveModal({ refreshDefaultName: true });
  } catch (err) {
    showSaveStatus(err.message, true);
  }
});

document.getElementById('export-save-btn').addEventListener('click', () => {
  if (!gameState) return;
  downloadSavePayloadAsJson(gameState);
  showSaveStatus('✓ Downloaded portable .json save file.');
});

importSaveFileInput.addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  try {
    const text = await file.text();
    const stored = storeImportedSavePayload(text);
    applyRestoredSavePayload(stored);
    renderSaveModal({ refreshDefaultName: true });
    showSaveStatus(`✓ Imported and restored "${stored.name}"!`);
    saveDialog.close();
  } catch (err) {
    showSaveStatus(err.message, true);
  }
});

document.getElementById('open-rules-btn').addEventListener('click', () => {
  rulesDialog.showModal();
});

playerDeckSelect.addEventListener('change', updateDeckDescriptions);
aiDeckSelect.addEventListener('change', updateDeckDescriptions);

document.getElementById('start-match-btn').addEventListener('click', () => {
  setupDialog.close();
  startNewMatch();
});

fabraryDeckNameInput.addEventListener('input', () => {
  fabraryDeckNameInput.dataset.autoFilled = 'false';
});

document.getElementById('fetch-fabrary-url-btn').addEventListener('click', handleFetchFabraryUrl);

document.getElementById('paste-clipboard-btn').addEventListener('click', async () => {
  try {
    const clip = await navigator.clipboard.readText();
    if (!clip || !clip.trim()) {
      renderFabraryError(new Error('Clipboard is empty. Copy a decklist on Fabrary first.'));
      return;
    }
    if (isFabraryUrl(clip.trim())) {
      fabraryUrlInput.value = clip.trim();
      await handleFetchFabraryUrl();
    } else {
      fabraryInput.value = clip;
      fabraryDeckNameInput.dataset.autoFilled = 'true';
      handleParseFabrary();
    }
  } catch {
    renderFabraryError(
      new Error('Clipboard permission was denied by the browser — paste directly into the box with Cmd+V / Ctrl+V.')
    );
  }
});

document.getElementById('load-sample-fabrary-btn').addEventListener('click', () => {
  fabraryInput.value = SAMPLE_FABRARY_TEXT;
  fabraryDeckNameInput.dataset.autoFilled = 'true';
  handleParseFabrary();
});

fabraryFileInput.addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  fabraryInput.value = await file.text();
  fabraryDeckNameInput.dataset.autoFilled = 'true';
  handleParseFabrary();
});

document.getElementById('parse-fabrary-btn').addEventListener('click', handleParseFabrary);

playFabraryPlayerBtn.addEventListener('click', () => {
  const saved = finalizeAndSavePendingDeck();
  if (!saved) return;
  populateDeckSelectors(saved.id, aiDeckSelect.value);
  fabraryDialog.close();
  startNewMatch();
});

playFabraryAiBtn.addEventListener('click', () => {
  const saved = finalizeAndSavePendingDeck();
  if (!saved) return;
  populateDeckSelectors(playerDeckSelect.value, saved.id);
  fabraryDialog.close();
  startNewMatch();
});

saveFabraryBtn.addEventListener('click', () => {
  const saved = finalizeAndSavePendingDeck();
  if (!saved) return;
  populateDeckSelectors(saved.id, aiDeckSelect.value);
  setFabraryActionsEnabled(false);
  const savedMsg = document.createElement('p');
  savedMsg.className = 'legality-ok';
  savedMsg.textContent = `✓ Saved "${saved.name}" to your Deck Library!`;
  importResultEl.prepend(savedMsg);
});

installDialogLightDismissFallback();
populateDeckSelectors('armory_kayo', 'armory_boltyn');
const existingAutoSave = loadAutoSave();
if (existingAutoSave && existingAutoSave.state.step !== 'GAME_OVER') {
  applyRestoredSavePayload(existingAutoSave.payload);
} else {
  startNewMatch();
}
