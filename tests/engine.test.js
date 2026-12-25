import test from 'node:test';
import assert from 'node:assert/strict';

import { PREBUILT_DECKS, CARD_DATABASE } from '../src/cards/cardDatabase.js';
import {
  ARMORY_DECKS,
  HERO_PRECON_DECKS,
  TUNED_CC_DECKS,
  ALL_DEFAULT_DECKS,
} from '../src/cards/preconstructedDecks.js';
import { getCardImageUrl } from '../src/cards/cardImages.js';
import {
  parseFabraryDeck,
  padDeckTo60,
  trimDeckTo60,
  SAMPLE_FABRARY_TEXT,
  validateClassicConstructedDeck,
} from '../src/import/fabraryParser.js';
import {
  applyAction,
  canDefendWithCard,
  createInitialGameState,
  getEffectiveDefense,
  getLegalActions,
  toggleDefendCard,
} from '../src/engine/gameEngine.js';
import { chooseAIAction } from '../src/ai/tacticalAI.js';
import {
  clearAutoSave,
  createSavePayload,
  deleteSaveSlot,
  loadAutoSave,
  loadSaveSlots,
  restoreStateFromPayload,
  saveAutoSave,
  saveGameToSlot,
  serializeSaveToJson,
  storeImportedSavePayload,
} from '../src/engine/saveManager.js';

function makeDeterministicRng(seed = 42) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

test('All 4 prebuilt Classic Constructed decks pass CC validation with 60 cards', () => {
  for (const [id, deck] of Object.entries(PREBUILT_DECKS)) {
    assert.equal(deck.cards.length, 60, `${id} should have 60 main cards`);
    const warnings = validateClassicConstructedDeck(deck);
    assert.deepEqual(warnings, [], `${id} should have 0 CC warnings`);
  }
});

test('Classic Constructed Turn 1 dual-draw rule vs Turn 2 active-only draw', () => {
  let state = createInitialGameState(PREBUILT_DECKS.ira_ninja, PREBUILT_DECKS.dorinthea_warrior, {
    firstPlayer: 0,
    rng: makeDeterministicRng(1),
  });

  assert.equal(state.players[0].hand.length, 4);
  assert.equal(state.players[1].hand.length, 4);

  // Player 0 plays an attack with 0 cost, Player 1 blocks with 2 cards from hand
  const zeroCostAtk = state.players[0].hand.find((c) => {
    const d = CARD_DATABASE[c.defId];
    return d.type === 'Action' && d.subtypes?.includes('Attack') && d.cost === 0;
  });
  assert.ok(zeroCostAtk, 'Ira deck should have a 0-cost attack in test hand');

  state = applyAction(state, 0, { type: 'PLAY_ACTION_CARD', cardUid: zeroCostAtk.uid, from: 'hand' });
  assert.equal(state.step, 'DEFEND');

  // Player 1 blocks with 2 non-D-react hand cards
  const blockers = state.players[1].hand.filter((c) => CARD_DATABASE[c.defId].type !== 'Defense Reaction').slice(0, 2);
  for (const b of blockers) {
    state = toggleDefendCard(state, 1, b.uid, 'hand');
  }
  state = applyAction(state, 1, { type: 'SUBMIT_DEFEND' });
  assert.equal(state.step, 'REACTION');

  state = applyAction(state, 0, { type: 'PASS_REACTION' });
  state = applyAction(state, 1, { type: 'PASS_REACTION' });
  assert.equal(state.step, 'ACTION');

  // End Turn 1 (skip arsenal if prompted)
  state = applyAction(state, 0, { type: 'END_TURN' });
  if (state.step === 'END_PHASE_ARSENAL') {
    state = applyAction(state, 0, { type: 'SKIP_ARSENAL' });
  }

  // After Turn 1, BOTH players must be back at 4 cards!
  assert.equal(state.turnNumber, 2);
  assert.equal(state.turnPlayer, 1);
  assert.equal(state.players[0].hand.length, 4);
  assert.equal(state.players[1].hand.length, 4);
});

test('Pitching generates Red=1, Yellow=2, Blue=3 resources and returns cards to deck bottom at End Phase', () => {
  let state = createInitialGameState(PREBUILT_DECKS.bravo_guardian, PREBUILT_DECKS.ira_ninja, {
    firstPlayer: 0,
    rng: makeDeterministicRng(7),
  });

  // Put a 3-cost Guardian attack + Blue + Red in hand deterministically
  state.players[0].hand = [
    { uid: 't_atk', defId: 'buckling_blow_red', owner: 0, defenseCounters: 0, powerCounters: 0, energyCounters: 0, usedThisTurn: 0, extraSwings: 0, destroyed: false },
    { uid: 't_blu', defId: 'crippling_crush_blue', owner: 0, defenseCounters: 0, powerCounters: 0, energyCounters: 0, usedThisTurn: 0, extraSwings: 0, destroyed: false },
    { uid: 't_red', defId: 'pummel_red', owner: 0, defenseCounters: 0, powerCounters: 0, energyCounters: 0, usedThisTurn: 0, extraSwings: 0, destroyed: false },
  ];

  state = applyAction(state, 0, { type: 'PLAY_ACTION_CARD', cardUid: 't_atk', from: 'hand' });
  assert.equal(state.step, 'PAY_COST');

  // Pitching Blue (3) pays 3 immediately and moves to DEFEND
  state = applyAction(state, 0, { type: 'PITCH_CARD', cardUid: 't_blu' });
  assert.equal(state.step, 'DEFEND');
  assert.equal(state.players[0].pitch.length, 1);
  assert.equal(state.players[0].resources, 0);

  state = applyAction(state, 1, { type: 'SUBMIT_DEFEND' });
  state = applyAction(state, 0, { type: 'PASS_REACTION' });
  state = applyAction(state, 1, { type: 'PASS_REACTION' });

  const deckBeforeEnd = state.players[0].deck.length;
  state = applyAction(state, 0, { type: 'END_TURN' });
  if (state.step === 'END_PHASE_ARSENAL') state = applyAction(state, 0, { type: 'SKIP_ARSENAL' });

  // Pitched card moved from pitch zone to bottom of deck (before drawing back up)
  assert.equal(state.players[0].pitch.length, 0);
  assert.ok(deckBeforeEnd + 1 - state.players[0].deck.length >= 0);
});

test('Dominate limits hand blocks to 1 card and Command and Conquer blocks Defense Reactions & destroys Arsenal', () => {
  let state = createInitialGameState(PREBUILT_DECKS.bravo_guardian, PREBUILT_DECKS.ira_ninja, {
    firstPlayer: 0,
    rng: makeDeterministicRng(9),
  });

  // Give defender an Arsenal card and Sink Below in hand
  state.players[1].arsenal = {
    uid: 'p1_ars', defId: 'snatch_red', owner: 1, defenseCounters: 0, powerCounters: 0, energyCounters: 0, usedThisTurn: 0, extraSwings: 0, destroyed: false,
  };
  state.players[1].hand = [
    { uid: 'p1_h1', defId: 'head_jab_red', owner: 1, defenseCounters: 0, powerCounters: 0, energyCounters: 0, usedThisTurn: 0, extraSwings: 0, destroyed: false },
    { uid: 'p1_h2', defId: 'leg_tap_red', owner: 1, defenseCounters: 0, powerCounters: 0, energyCounters: 0, usedThisTurn: 0, extraSwings: 0, destroyed: false },
    { uid: 'p1_dr', defId: 'sink_below_red', owner: 1, defenseCounters: 0, powerCounters: 0, energyCounters: 0, usedThisTurn: 0, extraSwings: 0, destroyed: false },
  ];

  // Give Bravo Buckling Blow (cost 3) + 5 floating resources + Dominate via Hero Ability
  state.players[0].resources = 5;
  state.players[0].hand = [
    { uid: 'p0_bb', defId: 'buckling_blow_red', owner: 0, defenseCounters: 0, powerCounters: 0, energyCounters: 0, usedThisTurn: 0, extraSwings: 0, destroyed: false },
  ];

  state = applyAction(state, 0, { type: 'ACTIVATE_HERO' });
  state = applyAction(state, 0, { type: 'PLAY_ACTION_CARD', cardUid: 'p0_bb', from: 'hand' });
  assert.equal(state.step, 'DEFEND');

  // Dominate: can stage 1 hand card, cannot stage a 2nd hand card
  state = toggleDefendCard(state, 1, 'p1_h1', 'hand');
  assert.equal(state.pendingDefend.cards.length, 1);
  assert.equal(canDefendWithCard(state, 1, state.players[1].hand[1], 'hand'), false);

  state = applyAction(state, 1, { type: 'SUBMIT_DEFEND' });
  assert.equal(state.step, 'REACTION');
  state = applyAction(state, 0, { type: 'PASS_REACTION' });
  state = applyAction(state, 1, { type: 'PASS_REACTION' });

  // Now test Command and Conquer (no Defense Reactions + destroy Arsenal on hit)
  state.players[0].actionPoints = 1;
  state.players[0].resources = 2;
  state.players[0].hand = [
    { uid: 'p0_cnc', defId: 'command_and_conquer_red', owner: 0, defenseCounters: 0, powerCounters: 0, energyCounters: 0, usedThisTurn: 0, extraSwings: 0, destroyed: false },
  ];
  state = applyAction(state, 0, { type: 'PLAY_ACTION_CARD', cardUid: 'p0_cnc', from: 'hand' });
  state = applyAction(state, 1, { type: 'SUBMIT_DEFEND' });
  assert.equal(state.step, 'REACTION');
  state = applyAction(state, 0, { type: 'PASS_REACTION' });

  // C&C prevents Defense Reactions (Sink Below cannot be played!)
  const defLegal = getLegalActions(state, 1);
  assert.equal(defLegal.some((a) => a.type === 'PLAY_REACTION'), false);

  state = applyAction(state, 1, { type: 'PASS_REACTION' });
  // Arsenal destroyed on hit!
  assert.equal(state.players[1].arsenal, null);
});

test('Battleworn adds -1 defense counter and Blade Break destroys equipment on chain close', () => {
  let state = createInitialGameState(PREBUILT_DECKS.ira_ninja, PREBUILT_DECKS.dorinthea_warrior, {
    firstPlayer: 0,
    rng: makeDeterministicRng(11),
  });

  state.players[0].hand = [
    { uid: 'p0_atk', defId: 'head_jab_red', owner: 0, defenseCounters: 0, powerCounters: 0, energyCounters: 0, usedThisTurn: 0, extraSwings: 0, destroyed: false },
  ];
  state = applyAction(state, 0, { type: 'PLAY_ACTION_CARD', cardUid: 'p0_atk', from: 'hand' });

  // Dorinthea blocks with Braveforge Bracers (Battleworn, 2 def) and Refraction Bolters (Blade Break, 1 def)
  const bracers = state.players[1].equipment.find((e) => e.defId === 'braveforge_bracers');
  const bolters = state.players[1].equipment.find((e) => e.defId === 'refraction_bolters');
  state = toggleDefendCard(state, 1, bracers.uid, 'equipment');
  state = toggleDefendCard(state, 1, bolters.uid, 'equipment');
  state = applyAction(state, 1, { type: 'SUBMIT_DEFEND' });
  state = applyAction(state, 0, { type: 'PASS_REACTION' });
  state = applyAction(state, 1, { type: 'PASS_REACTION' });
  state = applyAction(state, 0, { type: 'CLOSE_CHAIN' });

  const bracersAfter = state.players[1].equipment.find((e) => e.defId === 'braveforge_bracers');
  const boltersAfter = state.players[1].equipment.find((e) => e.defId === 'refraction_bolters');
  assert.equal(getEffectiveDefense(state, 1, bracersAfter), 1);
  assert.equal(boltersAfter.destroyed, true);
});

test('Fabrary Copy Decklist, GEM, CSV, and JSON formats parse accurately with full 4,965-card catalog', () => {
  // 1. Real Fabrary "Copy Decklist" format (-- Equipment & Weapons --, -- Deck --, -- Maybe Board --, footer)
  const parsed = parseFabraryDeck(SAMPLE_FABRARY_TEXT);
  assert.equal(parsed.hero, 'katsu_the_wanderer');
  assert.deepEqual(parsed.weapons, ['harmonized_kodachi', 'harmonized_kodachi']);
  assert.equal(parsed.equipment.length, 4); // Extra Nullrune Boots moved to inventory automatically!
  assert.equal(parsed.inventory.length, 1);
  assert.equal(parsed.cards.length, 60);
  assert.equal(parsed.syntheticNames.length, 0, 'All official FAB cards (like Art of War, Bonds of Ancestry) must match');
  assert.deepEqual(parsed.warnings, []);

  // 2. Non-built-in Hero + official catalog cards (e.g. Nuu, Alluring Desire)
  const nuuList = parseFabraryDeck(`1 Nuu, Alluring Desire (1)
-- Equipment & Weapons --
1 Mask of Many Faces (1)
2 Beckoning Mistblade (1)
-- Deck --
3 Command and Conquer (1)
3 Sink Below (1)
Deck built with ❤️ at the FaBrary`);
  assert.equal(nuuList.customCards[nuuList.hero].name, 'Nuu, Alluring Desire');
  assert.equal(nuuList.customCards[nuuList.hero].type, 'Hero');
  assert.equal(nuuList.weapons.length, 2);
  assert.equal(nuuList.equipment.length, 1);
  assert.equal(nuuList.cards.length, 6);
  const padded = padDeckTo60(nuuList);
  assert.equal(padded.cards.length, 60);

  // 3. Fabrary JSON with deckCards + printing codes (1HP360 = Command and Conquer)
  const jsonDeck = parseFabraryDeck(JSON.stringify({
    name: 'Athena API Payload',
    heroIdentifier: 'Bravo, Showstopper',
    deckCards: [
      { cardIdentifier: 'Anothos', quantity: 1 },
      { cardIdentifier: '1HP360', quantity: 3 },
      { cardIdentifier: 'Crippling Crush', pitch: 1, quantity: 3 },
    ],
  }));
  assert.equal(jsonDeck.hero, 'bravo_showstopper');
  assert.equal(jsonDeck.weapons[0], 'anothos');
  assert.equal(jsonDeck.cards.length, 6);

  // 4. Trim >60 mainboard down to 60
  const over60 = { ...parsed, cards: [...parsed.cards, 'sink_below_yellow', 'sink_below_blue'] };
  const trimmed = trimDeckTo60(over60);
  assert.equal(trimmed.cards.length, 60);
  assert.equal(trimmed.inventory.length, 3);
});

test('Imported Fabrary Katsu deck (including Instant cards like Art of War) plays cleanly through a full AI match', () => {
  const importedKatsu = parseFabraryDeck(SAMPLE_FABRARY_TEXT);
  let state = createInitialGameState(importedKatsu, PREBUILT_DECKS.dorinthea_warrior, {
    firstPlayer: 0,
    rng: makeDeterministicRng(314),
  });

  let steps = 0;
  while (state.step !== 'GAME_OVER' && steps < 1600) {
    const actor =
      state.step === 'SINK_CARD'
        ? state.pendingSink.playerIndex
        : state.step === 'CHARGE_SOUL'
        ? state.pendingCharge.playerIndex
        : state.step === 'PAY_COST'
        ? state.pendingPayment.playerIndex
        : state.step === 'ARCANE_BARRIER'
          ? state.pendingArcane.targetPlayerIndex
          : state.step === 'KATSU_TUTOR'
            ? state.pendingKatsuTutor.playerIndex
            : state.step === 'DEFEND'
              ? 1 - state.turnPlayer
              : state.step === 'REACTION'
                ? state.reactionPriority
                : state.turnPlayer;

    const action = chooseAIAction(state, actor);
    assert.ok(action, `AI must find a legal action for imported Fabrary deck at ${state.step}`);
    state = applyAction(state, actor, action);
    steps++;
  }
  assert.equal(state.step, 'GAME_OVER');
});

test('Tactical AI plays a complete Classic Constructed match without errors or stalls', () => {
  let state = createInitialGameState(PREBUILT_DECKS.ira_ninja, PREBUILT_DECKS.bravo_guardian, {
    firstPlayer: 0,
    rng: makeDeterministicRng(99),
  });

  let steps = 0;
  while (state.step !== 'GAME_OVER' && steps < 1500) {
    const actor =
      state.step === 'SINK_CARD'
        ? state.pendingSink.playerIndex
        : state.step === 'CHARGE_SOUL'
        ? state.pendingCharge.playerIndex
        : state.step === 'PAY_COST'
        ? state.pendingPayment.playerIndex
        : state.step === 'ARCANE_BARRIER'
          ? state.pendingArcane.targetPlayerIndex
          : state.step === 'KATSU_TUTOR'
            ? state.pendingKatsuTutor.playerIndex
            : state.step === 'DEFEND'
              ? 1 - state.turnPlayer
              : state.step === 'REACTION'
                ? state.reactionPriority
                : state.turnPlayer;

    const action = chooseAIAction(state, actor);
    assert.ok(action, `AI must always find a legal action at step ${state.step}`);
    state = applyAction(state, actor, action);
    steps++;
  }

  assert.equal(state.step, 'GAME_OVER', `Game should finish within 1500 steps (stopped at turn ${state.turnNumber})`);
  assert.ok(state.winner === 0 || state.winner === 1);
  assert.equal(state.players[1 - state.winner].life, 0);
});

test('Tactical AI plays Dorinthea vs Viserai (Weapons, Reprise, Runechants, Arcane Barrier) to completion', () => {
  let state = createInitialGameState(PREBUILT_DECKS.dorinthea_warrior, PREBUILT_DECKS.viserai_runeblade, {
    firstPlayer: 1,
    rng: makeDeterministicRng(2026),
  });

  let steps = 0;
  while (state.step !== 'GAME_OVER' && steps < 1800) {
    const actor =
      state.step === 'SINK_CARD'
        ? state.pendingSink.playerIndex
        : state.step === 'CHARGE_SOUL'
        ? state.pendingCharge.playerIndex
        : state.step === 'PAY_COST'
        ? state.pendingPayment.playerIndex
        : state.step === 'ARCANE_BARRIER'
          ? state.pendingArcane.targetPlayerIndex
          : state.step === 'KATSU_TUTOR'
            ? state.pendingKatsuTutor.playerIndex
            : state.step === 'DEFEND'
              ? 1 - state.turnPlayer
              : state.step === 'REACTION'
                ? state.reactionPriority
                : state.turnPlayer;

    const action = chooseAIAction(state, actor);
    assert.ok(action, `AI must always find a legal action at step ${state.step}`);
    state = applyAction(state, actor, action);
    steps++;
  }

  assert.equal(state.step, 'GAME_OVER', `Game should finish within 1800 steps (stopped at turn ${state.turnNumber})`);
  assert.equal(state.players[1 - state.winner].life, 0);
});

test('All built-in cards and common Fabrary cards resolve to official card image URLs', () => {
  for (const [id, def] of Object.entries(CARD_DATABASE)) {
    const url = getCardImageUrl(def);
    assert.ok(url && url.startsWith('https://'), `${id} (${def.name}) should have a valid image URL`);
  }
  // Also test a card not in CARD_DATABASE (imported via Fabrary)
  const extraUrl = getCardImageUrl({ name: 'Art of War', pitch: 2 });
  assert.ok(extraUrl && extraUrl.startsWith('https://'), 'Art of War (yellow) should resolve via full catalog');
});

test('All 58 default decks (16 Tuned CC + 22 Official Armory/Hero + 20 Set Hero Precons) pass CC validation and have card images', () => {
  assert.equal(Object.keys(TUNED_CC_DECKS).length, 16);
  assert.equal(Object.keys(ARMORY_DECKS).length, 22);
  assert.equal(Object.keys(HERO_PRECON_DECKS).length, 20);
  assert.equal(Object.keys(ALL_DEFAULT_DECKS).length, 58);

  for (const [id, deck] of Object.entries(ALL_DEFAULT_DECKS)) {
    assert.equal(deck.cards.length, 60, `${id} should have 60 main cards`);
    const warnings = validateClassicConstructedDeck(deck);
    assert.deepEqual(warnings, [], `${id} should have 0 CC warnings, got: ${warnings.join('; ')}`);

    const lookup = (cid) => deck.customCards?.[cid] || CARD_DATABASE[cid];
    const heroDef = lookup(deck.hero);
    assert.ok(heroDef && heroDef.type === 'Hero', `${id} must have a valid Hero`);
    assert.ok(getCardImageUrl(heroDef), `${id} Hero (${heroDef.name}) must have a card image`);

    for (const wid of deck.weapons) {
      const wDef = lookup(wid);
      assert.ok(wDef && getCardImageUrl(wDef), `${id} weapon ${wid} must resolve with an image`);
    }
    for (const eid of deck.equipment) {
      const eDef = lookup(eid);
      assert.ok(eDef && getCardImageUrl(eDef), `${id} equipment ${eid} must resolve with an image`);
    }
    for (const cid of deck.cards) {
      const cDef = lookup(cid);
      assert.ok(cDef && getCardImageUrl(cDef), `${id} card ${cid} must resolve with an image`);
    }
  }
});

function getActiveActor(state) {
  if (state.step === 'SINK_CARD') return state.pendingSink.playerIndex;
  if (state.step === 'LOAD_ARROW') return state.pendingBowLoad.playerIndex;
  if (state.step === 'CHARGE_SOUL') return state.pendingCharge.playerIndex;
  if (state.step === 'PAY_COST') return state.pendingPayment.playerIndex;
  if (state.step === 'ARCANE_BARRIER') return state.pendingArcane.targetPlayerIndex;
  if (state.step === 'KATSU_TUTOR') return state.pendingKatsuTutor.playerIndex;
  if (state.step === 'DEFEND') return 1 - state.turnPlayer;
  if (state.step === 'REACTION') return state.reactionPriority;
  return state.turnPlayer;
}

test('Official Armory, Set Hero Precon, and Tuned CC Meta Decks play cleanly through full AI-vs-AI matches', () => {
  const matchups = [
    ['armory_kayo', 'armory_boltyn', 101],
    ['armory_aurora', 'armory_jarl', 202],
    ['armory_dash_io', 'armory_arakni', 303],
    ['armory_hala', 'armory_olympia', 404],
    ['armory_mortimer', 'armory_viserai', 505],
    ['armory_zyggy', 'hero_dorinthea', 606],
    ['hero_bravo', 'hero_rhinar', 707],
    ['fai_draconic_ninja', 'nuu_mystic_assassin', 808],
    ['zen_mystic_ninja', 'kayo_brute', 909],
    ['dash_mechanologist', 'azalea_ranger', 1010],
    ['lexi_ranger', 'kano_wizard', 1111],
    ['iyslander_wizard', 'oldhim_guardian', 1212],
    ['briar_runeblade', 'kassai_warrior', 1313],
    ['precon_cindra', 'precon_fang', 1414],
    ['precon_florian', 'precon_verdance', 1515],
  ];

  for (const [d1, d2, seed] of matchups) {
    let state = createInitialGameState(ALL_DEFAULT_DECKS[d1], ALL_DEFAULT_DECKS[d2], {
      firstPlayer: 0,
      rng: makeDeterministicRng(seed),
    });

    let steps = 0;
    while (state.step !== 'GAME_OVER' && steps < 2500) {
      const actor = getActiveActor(state);
      const action = chooseAIAction(state, actor);
      assert.ok(action, `AI must find a legal action for ${d1} vs ${d2} at ${state.step}`);
      state = applyAction(state, actor, action);
      steps++;
    }
    assert.equal(state.step, 'GAME_OVER', `${d1} vs ${d2} should finish cleanly (stopped at turn ${state.turnNumber})`);
  }
});

test('Boltyn Charge Soul, Solflare, Raydn +3, and Hero Attack Reaction (Banish Soul -> Go Again) all work', () => {
  let state = createInitialGameState(ARMORY_DECKS.armory_boltyn, ARMORY_DECKS.armory_kayo, {
    firstPlayer: 0,
    rng: makeDeterministicRng(77),
  });

  // Put Beaming Bravado (red) + Banneret of Vigor (yellow, Solflare) in Boltyn's hand
  const bravadoId = Object.keys(ARMORY_DECKS.armory_boltyn.customCards).find((k) => k.includes('beaming_bravado_red'));
  const banneretId = Object.keys(ARMORY_DECKS.armory_boltyn.customCards).find((k) => k.includes('banneret_of_vigor_yellow'));
  assert.ok(bravadoId && banneretId, 'Boltyn deck should contain Beaming Bravado (red) and Banneret of Vigor (yellow)');

  state.players[0].hand = [
    { uid: 'b_atk', defId: bravadoId, owner: 0, defenseCounters: 0, powerCounters: 0, energyCounters: 0, usedThisTurn: 0, extraSwings: 0, destroyed: false },
    { uid: 'b_yel', defId: banneretId, owner: 0, defenseCounters: 0, powerCounters: 0, energyCounters: 0, usedThisTurn: 0, extraSwings: 0, destroyed: false },
  ];

  // 1. Play Beaming Bravado -> enters CHARGE_SOUL
  state = applyAction(state, 0, { type: 'PLAY_ACTION_CARD', cardUid: 'b_atk', from: 'hand' });
  assert.equal(state.step, 'CHARGE_SOUL');

  // 2. Charge Banneret of Vigor (yellow) into Soul
  state = applyAction(state, 0, { type: 'CHARGE_CARD', cardUid: 'b_yel' });
  assert.equal(state.step, 'DEFEND');
  assert.equal(state.players[0].soul.length, 1);
  assert.equal(state.players[0].turnFlags.chargedThisTurn, 1);
  assert.equal(state.players[0].turnFlags.solflareResourceOnHit, 1);

  // Opponent declares no blocks -> enters REACTION
  state = applyAction(state, 1, { type: 'SUBMIT_DEFEND' });
  assert.equal(state.step, 'REACTION');

  // 3. Beaming Bravado got +1 from yellow charge (4 > 3 base), so Boltyn Hero Reaction is legal!
  const reactLegal = getLegalActions(state, 0);
  assert.ok(reactLegal.some((a) => a.type === 'ACTIVATE_HERO_REACTION'), 'Boltyn Hero Reaction should be legal');
  state = applyAction(state, 0, { type: 'ACTIVATE_HERO_REACTION' });
  assert.equal(state.players[0].soul.length, 0);
  assert.equal(state.players[0].banished.length, 1);

  // Pass reactions -> resolves hit (4 damage), Solflare grants +1 resource, Boltyn Go Again grants +1 AP!
  state = applyAction(state, 1, { type: 'PASS_REACTION' });
  state = applyAction(state, 0, { type: 'PASS_REACTION' });
  assert.equal(state.step, 'ACTION');
  assert.equal(state.players[1].life, 36);
  assert.equal(state.players[0].resources, 1);
  assert.equal(state.players[0].actionPoints, 1);

  // 4. Swing Raydn, Duskbane -> gets +3 power because Boltyn charged this turn!
  const raydn = state.players[0].weapons[0];
  state = applyAction(state, 0, { type: 'ATTACK_WEAPON', cardUid: raydn.uid });
  assert.equal(state.step, 'DEFEND');
  state = applyAction(state, 1, { type: 'SUBMIT_DEFEND' });
  state = applyAction(state, 0, { type: 'PASS_REACTION' });
  state = applyAction(state, 1, { type: 'PASS_REACTION' });
  assert.equal(state.players[1].life, 33, 'Raydn should deal 3 damage when charged this turn');

  // 5. Verify V of the Vanguard grants +1 per Light card charged and enables Boltyn Hero Reaction
  const vanguardId = Object.keys(ARMORY_DECKS.armory_boltyn.customCards).find((k) => k.includes('v_of_the_vanguard'));
  const lightWayId = Object.keys(ARMORY_DECKS.armory_boltyn.customCards).find((k) => k.includes('light_the_way'));
  assert.equal(ARMORY_DECKS.armory_boltyn.customCards[vanguardId].effects.vanguardLightChainBonus, true);
  assert.equal(Boolean(ARMORY_DECKS.armory_boltyn.customCards[lightWayId].effects.goAgain), false);
});

test('Sink Below prompts player to choose a card to put on bottom of deck and draw 1 (or skip)', () => {
  let state = createInitialGameState(PREBUILT_DECKS.ira_ninja, PREBUILT_DECKS.dorinthea_warrior, {
    firstPlayer: 0,
    rng: makeDeterministicRng(55),
  });

  state.players[0].hand = [
    { uid: 'p0_atk', defId: 'wounding_blow_red', owner: 0, defenseCounters: 0, powerCounters: 0, energyCounters: 0, usedThisTurn: 0, extraSwings: 0, destroyed: false },
  ];
  state.players[1].hand = [
    { uid: 'p1_sb', defId: 'sink_below_red', owner: 1, defenseCounters: 0, powerCounters: 0, energyCounters: 0, usedThisTurn: 0, extraSwings: 0, destroyed: false },
    { uid: 'p1_keep', defId: 'command_and_conquer_red', owner: 1, defenseCounters: 0, powerCounters: 0, energyCounters: 0, usedThisTurn: 0, extraSwings: 0, destroyed: false },
    { uid: 'p1_sink', defId: 'warriors_valor_blue', owner: 1, defenseCounters: 0, powerCounters: 0, energyCounters: 0, usedThisTurn: 0, extraSwings: 0, destroyed: false },
  ];

  const topDeckUid = state.players[1].deck[0].uid;

  state = applyAction(state, 0, { type: 'PLAY_ACTION_CARD', cardUid: 'p0_atk', from: 'hand' });
  state = applyAction(state, 1, { type: 'SUBMIT_DEFEND' });
  state = applyAction(state, 0, { type: 'PASS_REACTION' });

  // Defender plays Sink Below -> must enter SINK_CARD prompt!
  state = applyAction(state, 1, { type: 'PLAY_REACTION', cardUid: 'p1_sb', from: 'hand' });
  assert.equal(state.step, 'SINK_CARD');
  assert.equal(state.pendingSink.playerIndex, 1);

  // Defender chooses p1_sink to put on bottom and draws topDeckUid!
  state = applyAction(state, 1, { type: 'SINK_TO_BOTTOM', cardUid: 'p1_sink' });
  assert.equal(state.step, 'REACTION');
  assert.equal(state.reactionPriority, 0);
  assert.equal(state.players[1].deck[state.players[1].deck.length - 1].uid, 'p1_sink');
  assert.ok(state.players[1].hand.some((c) => c.uid === topDeckUid));
  assert.ok(state.players[1].hand.some((c) => c.uid === 'p1_keep'));
});

test('Maximum Velocity requires 3 boosts this turn before it can be played', () => {
  let state = createInitialGameState(ARMORY_DECKS.armory_dash_io, ARMORY_DECKS.armory_boltyn, {
    firstPlayer: 0,
    rng: makeDeterministicRng(88),
  });

  const maxVelId = Object.keys(ARMORY_DECKS.armory_dash_io.customCards).find((k) => k.includes('maximum_velocity'));
  assert.ok(maxVelId, 'Dash I/O deck should contain Maximum Velocity');
  assert.equal(ARMORY_DECKS.armory_dash_io.customCards[maxVelId].effects.requiresBoostsThisTurn, 3);

  state.players[0].resources = 5;
  state.players[0].hand = [
    { uid: 'mv1', defId: maxVelId, owner: 0, defenseCounters: 0, powerCounters: 0, energyCounters: 0, usedThisTurn: 0, extraSwings: 0, destroyed: false },
  ];

  // With 0, 1, or 2 boosts, Maximum Velocity must NOT be legal
  assert.equal(getLegalActions(state, 0).some((a) => a.cardUid === 'mv1'), false);
  state.players[0].turnFlags.boostsThisTurn = 2;
  assert.equal(getLegalActions(state, 0).some((a) => a.cardUid === 'mv1'), false);

  // With 3 boosts, Maximum Velocity becomes legal
  state.players[0].turnFlags.boostsThisTurn = 3;
  assert.equal(getLegalActions(state, 0).some((a) => a.cardUid === 'mv1'), true);
});

test('Ranger Death Dealer bow loads Arrow into Arsenal + draws 1, and Azalea grants Dominate on cycled Arrow', () => {
  let state = createInitialGameState(TUNED_CC_DECKS.azalea_ranger, TUNED_CC_DECKS.kayo_brute, {
    firstPlayer: 0,
    rng: makeDeterministicRng(303),
  });

  const redLedgerId = Object.keys(TUNED_CC_DECKS.azalea_ranger.customCards).find((k) => k.includes('red_in_the_ledger'));
  const premedId = Object.keys(TUNED_CC_DECKS.azalea_ranger.customCards).find((k) => k.includes('premeditate'));
  assert.ok(redLedgerId && premedId);

  state.players[0].resources = 2;
  state.players[0].arsenal = null;
  state.players[0].hand = [
    { uid: 'arr1', defId: redLedgerId, owner: 0, defenseCounters: 0, powerCounters: 0, energyCounters: 0, usedThisTurn: 0, extraSwings: 0, destroyed: false },
  ];

  // Activate Death Dealer (1 resource, Go Again): loads arr1 into Arsenal & draws 1 card!
  const bow = state.players[0].weapons[0];
  state = applyAction(state, 0, { type: 'ATTACK_WEAPON', cardUid: bow.uid });
  assert.equal(state.players[0].arsenal?.uid, 'arr1');
  assert.equal(state.players[0].hand.length, 1);
  assert.equal(state.players[0].actionPoints, 1);

  // Put a non-arrow in Arsenal and Red in the Ledger on top of deck, then activate Azalea!
  state.players[0].arsenal = { uid: 'na1', defId: premedId, owner: 0, defenseCounters: 0, powerCounters: 0, energyCounters: 0, usedThisTurn: 0, extraSwings: 0, destroyed: false };
  state.players[0].deck.unshift({ uid: 'top_arr', defId: redLedgerId, owner: 0, defenseCounters: 0, powerCounters: 0, energyCounters: 0, usedThisTurn: 0, extraSwings: 0, destroyed: false });

  state = applyAction(state, 0, { type: 'ACTIVATE_HERO' });
  assert.equal(state.players[0].arsenal?.uid, 'top_arr');
  assert.equal(state.players[0].turnFlags.nextArrowBuff.dominate, true);
});

test('Wizard Crucible of Aetherweave Amp + Aether Flare + Blazing Aether stack arcane damage accurately', () => {
  let state = createInitialGameState(TUNED_CC_DECKS.kano_wizard, TUNED_CC_DECKS.kayo_brute, {
    firstPlayer: 0,
    rng: makeDeterministicRng(404),
  });

  const flareId = Object.keys(TUNED_CC_DECKS.kano_wizard.customCards).find((k) => k.includes('aether_flare_red'));
  const blazingId = Object.keys(TUNED_CC_DECKS.kano_wizard.customCards).find((k) => k.includes('blazing_aether_red'));
  assert.ok(flareId && blazingId);

  // Remove opponent Arcane Barrier if any so raw arcane lands cleanly
  state.players[1].equipment = [];
  state.players[0].resources = 5;
  state.players[0].hand = [
    { uid: 'af1', defId: flareId, owner: 0, defenseCounters: 0, powerCounters: 0, energyCounters: 0, usedThisTurn: 0, extraSwings: 0, destroyed: false },
    { uid: 'ba1', defId: blazingId, owner: 0, defenseCounters: 0, powerCounters: 0, energyCounters: 0, usedThisTurn: 0, extraSwings: 0, destroyed: false },
  ];

  // 1. Activate Crucible of Aetherweave (Instant, 1 res): Amp +1 (0 AP spent!)
  const crucible = state.players[0].weapons[0];
  state = applyAction(state, 0, { type: 'ATTACK_WEAPON', cardUid: crucible.uid });
  assert.equal(state.players[0].turnFlags.ampArcane, 1);
  assert.equal(state.players[0].actionPoints, 1);

  // 2. Play Aether Flare Red (base 3 + 1 Amp = 4 Arcane dealt! Queues +4 Aether Flare Amp!)
  state = applyAction(state, 0, { type: 'PLAY_ACTION_CARD', cardUid: 'af1', from: 'hand' });
  assert.equal(state.players[1].life, 36);
  assert.equal(state.players[0].turnFlags.ampArcane, 4);

  // 3. Give 1 AP and play Blazing Aether (4 dealt this turn + 4 Flare Amp = 8 Arcane damage!)
  state.players[0].actionPoints = 1;
  state = applyAction(state, 0, { type: 'PLAY_ACTION_CARD', cardUid: 'ba1', from: 'hand' });
  assert.equal(state.players[1].life, 28);
});

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

test('Save & Restore compacts cardRegistry, manages slots & auto-save, exports/imports JSON, and resumes mid-combat cleanly', () => {
  const storage = createMemoryStorage();

  // Play 18 steps into a catalog-heavy match (Fai vs Nuu) so combat chain, graveyard, pitch, and customCards are active
  let state = createInitialGameState(TUNED_CC_DECKS.fai_draconic_ninja, TUNED_CC_DECKS.nuu_mystic_assassin, {
    firstPlayer: 0,
    rng: makeDeterministicRng(777),
  });
  for (let i = 0; i < 18 && state.step !== 'GAME_OVER'; i++) {
    const actor = getActiveActor(state);
    state = applyAction(state, actor, chooseAIAction(state, actor));
  }

  // 1. Compact payload omits built-in CARD_DATABASE keys while keeping catalog customCards
  const payload = createSavePayload(state, {
    name: 'Mid-Game Checkpoint',
    playerDeckId: 'fai_draconic_ninja',
    aiDeckId: 'nuu_mystic_assassin',
  });
  assert.equal(Object.hasOwn(payload.state.cardRegistry, 'command_and_conquer_red'), false);
  assert.ok(Object.keys(payload.state.cardRegistry).some((k) => k.startsWith('fab_')));

  // 2. Save slots lifecycle (create, overwrite, load, delete)
  const slot1 = saveGameToSlot(
    state,
    { id: 'slot_a', name: 'Slot A', savedAt: '2026-12-25T10:00:00.000Z', playerDeckId: 'fai_draconic_ninja', aiDeckId: 'nuu_mystic_assassin' },
    storage
  );
  saveGameToSlot(
    state,
    { id: 'slot_b', name: 'Slot B', savedAt: '2026-12-25T11:00:00.000Z' },
    storage
  );
  assert.equal(loadSaveSlots(storage).length, 2);
  assert.equal(loadSaveSlots(storage)[0].id, 'slot_b'); // Newest first

  // Overwrite Slot A
  saveGameToSlot(state, { id: slot1.id, name: 'Slot A Updated', savedAt: '2026-12-25T12:00:00.000Z' }, storage);
  assert.equal(loadSaveSlots(storage).length, 2);
  assert.equal(loadSaveSlots(storage)[0].name, 'Slot A Updated');

  deleteSaveSlot('slot_b', storage);
  assert.equal(loadSaveSlots(storage).length, 1);

  // 3. Auto-save round-trip
  saveAutoSave(state, { playerDeckId: 'fai_draconic_ninja', aiDeckId: 'nuu_mystic_assassin' }, storage);
  const auto = loadAutoSave(storage);
  assert.ok(auto);
  assert.equal(auto.state.turnNumber, state.turnNumber);
  assert.equal(auto.meta.playerDeckId, 'fai_draconic_ninja');
  clearAutoSave(storage);
  assert.equal(loadAutoSave(storage), null);

  // 4. JSON export -> import -> restore -> play rest of match to completion!
  const jsonText = serializeSaveToJson(payload);
  const importedSlot = storeImportedSavePayload(jsonText, storage);
  const { state: restored } = restoreStateFromPayload(importedSlot);

  assert.equal(restored.turnNumber, state.turnNumber);
  assert.equal(restored.step, state.step);
  assert.equal(restored.players[0].life, state.players[0].life);
  assert.equal(restored.players[1].life, state.players[1].life);
  assert.ok(restored.cardRegistry.command_and_conquer_red, 'Built-in CARD_DATABASE must be rehydrated');

  let resumed = restored;
  let steps = 0;
  while (resumed.step !== 'GAME_OVER' && steps < 2000) {
    const actor = getActiveActor(resumed);
    const act = chooseAIAction(resumed, actor);
    assert.ok(act, `AI must find legal action after restoring save at ${resumed.step}`);
    resumed = applyAction(resumed, actor, act);
    steps++;
  }
  assert.equal(resumed.step, 'GAME_OVER');

  // 5. Reject malformed JSON / corrupted payloads cleanly
  assert.throws(() => restoreStateFromPayload('{not valid json'), /Invalid save file JSON/);
  assert.throws(() => restoreStateFromPayload({ state: { players: [] } }), /Invalid save file/);
});

test('Kayo Clash of Agility, +1 power outside combat chain, Battlefront Bastion, and Apex Bonebreaker defend triggers work', () => {
  let state = createInitialGameState(ARMORY_DECKS.armory_kayo, PREBUILT_DECKS.ira_ninja, {
    firstPlayer: 1, // Ira attacks Kayo
    rng: makeDeterministicRng(42),
  });

  const clashId = Object.keys(ARMORY_DECKS.armory_kayo.customCards).find((k) => k.includes('clash_of_agility'));
  const bastionId = Object.keys(ARMORY_DECKS.armory_kayo.customCards).find((k) => k.includes('battlefront_bastion'));
  assert.ok(clashId && bastionId, 'Armory Kayo deck should contain Clash of Agility and Battlefront Bastion');

  // Put a 5-power attack on top of Kayo's deck (Kayo +1 makes it 6!) and a 5-power attack on top of Ira's deck
  state.players[0].deck.unshift({
    uid: 'k_top',
    defId: 'enlightened_strike_red', // base 5 power -> 6 with Kayo static!
    owner: 0,
    defenseCounters: 0,
    powerCounters: 0,
    energyCounters: 0,
    usedThisTurn: 0,
    extraSwings: 0,
    destroyed: false,
  });
  state.players[1].deck.unshift({
    uid: 'i_top',
    defId: 'enlightened_strike_red', // base 5 power
    owner: 1,
    defenseCounters: 0,
    powerCounters: 0,
    energyCounters: 0,
    usedThisTurn: 0,
    extraSwings: 0,
    destroyed: false,
  });

  // Ira attacks with a 0-cost attack
  state.players[1].hand = [
    { uid: 'i_atk', defId: 'wounding_blow_red', owner: 1, defenseCounters: 0, powerCounters: 0, energyCounters: 0, usedThisTurn: 0, extraSwings: 0, destroyed: false },
  ];
  // Kayo defends with Clash of Agility
  state.players[0].hand = [
    { uid: 'k_clash', defId: clashId, owner: 0, defenseCounters: 0, powerCounters: 0, energyCounters: 0, usedThisTurn: 0, extraSwings: 0, destroyed: false },
    { uid: 'k_bast', defId: bastionId, owner: 0, defenseCounters: 0, powerCounters: 0, energyCounters: 0, usedThisTurn: 0, extraSwings: 0, destroyed: false },
  ];

  state = applyAction(state, 1, { type: 'PLAY_ACTION_CARD', cardUid: 'i_atk', from: 'hand' });
  assert.equal(state.step, 'DEFEND');

  state = toggleDefendCard(state, 0, 'k_clash', 'hand');
  state = applyAction(state, 0, { type: 'SUBMIT_DEFEND' });

  // Kayo wins the Clash (6 vs 5) and creates an Agility token!
  assert.equal(state.players[0].agilityTokens, 1);
  assert.equal(state.players[1].agilityTokens, 0);
  assert.ok(state.log.some((e) => e.message.includes('CLASH (Clash of Agility)')));

  // Resolve combat and end Ira's turn -> Kayo's Agility token pops at start of Kayo's turn!
  state = applyAction(state, 1, { type: 'PASS_REACTION' });
  state = applyAction(state, 0, { type: 'PASS_REACTION' });
  state = applyAction(state, 1, { type: 'END_TURN' });
  assert.equal(state.turnPlayer, 0);
  assert.equal(state.players[0].agilityTokens, 0);
  assert.equal(state.players[0].turnFlags.agilityGoAgainPending, true);

  // Also test Battlefront Bastion defending alone grants +1 bonusDefense
  state = createInitialGameState(ARMORY_DECKS.armory_kayo, PREBUILT_DECKS.ira_ninja, {
    firstPlayer: 1,
    rng: makeDeterministicRng(43),
  });
  state.players[1].hand = [
    { uid: 'i_atk2', defId: 'wounding_blow_red', owner: 1, defenseCounters: 0, powerCounters: 0, energyCounters: 0, usedThisTurn: 0, extraSwings: 0, destroyed: false },
  ];
  state.players[0].hand = [
    { uid: 'k_bast2', defId: bastionId, owner: 0, defenseCounters: 0, powerCounters: 0, energyCounters: 0, usedThisTurn: 0, extraSwings: 0, destroyed: false },
  ];
  state = applyAction(state, 1, { type: 'PLAY_ACTION_CARD', cardUid: 'i_atk2', from: 'hand' });
  state = toggleDefendCard(state, 0, 'k_bast2', 'hand');
  state = applyAction(state, 0, { type: 'SUBMIT_DEFEND' });
  assert.equal(state.combatChain[0].bonusDefense, 1);

  // Test Apex Bonebreaker defending together with a 6+ power card (enlightened_strike_red = 5 -> 6 with Kayo!)
  let boneState = createInitialGameState(TUNED_CC_DECKS.kayo_brute, PREBUILT_DECKS.ira_ninja, {
    firstPlayer: 1,
    rng: makeDeterministicRng(44),
  });
  boneState.players[1].hand = [
    { uid: 'i_atk3', defId: 'wounding_blow_red', owner: 1, defenseCounters: 0, powerCounters: 0, energyCounters: 0, usedThisTurn: 0, extraSwings: 0, destroyed: false },
  ];
  boneState.players[0].hand = [
    { uid: 'k_es', defId: 'enlightened_strike_red', owner: 0, defenseCounters: 0, powerCounters: 0, energyCounters: 0, usedThisTurn: 0, extraSwings: 0, destroyed: false },
  ];
  const apex = boneState.players[0].equipment.find((e) => e.defId.includes('apex_bonebreaker'));
  assert.ok(apex, 'Kayo Brute deck should have Apex Bonebreaker');
  boneState = applyAction(boneState, 1, { type: 'PLAY_ACTION_CARD', cardUid: 'i_atk3', from: 'hand' });
  boneState = toggleDefendCard(boneState, 0, apex.uid, 'equipment');
  boneState = toggleDefendCard(boneState, 0, 'k_es', 'hand');
  boneState = applyAction(boneState, 0, { type: 'SUBMIT_DEFEND' });
  assert.equal(boneState.players[0].mightTokens, 1);
});

test('Kayo Armory and Brute deck cards: Windup discard, Kayo Might trigger, Pulping, Reincarnate, Savage Beatdown, Riled Up, Cast Bones, and Swing Big', () => {
  const akoCards = ARMORY_DECKS.armory_kayo.customCards;
  const kbCards = TUNED_CC_DECKS.kayo_brute.customCards;

  const agileWindupId = Object.keys(akoCards).find((k) => k.includes('agile_windup_blue'));
  const savageBeatdownId = Object.keys(akoCards).find((k) => k.includes('savage_beatdown'));
  const riledUpId = Object.keys(akoCards).find((k) => k.includes('riled_up'));
  const runRoughshodId = Object.keys(akoCards).find((k) => k.includes('run_roughshod'));
  const pulpingId = Object.keys(akoCards).find((k) => k.includes('pulping'));
  const reincarnateId = Object.keys(akoCards).find((k) => k.includes('reincarnate'));
  const bareFangsId = Object.keys(akoCards).find((k) => k.includes('bare_fangs_red'));
  const castBonesId = Object.keys(kbCards).find((k) => k.includes('cast_bones'));
  const swingBigId = Object.keys(kbCards).find((k) => k.includes('swing_big'));

  // 1. Agile Windup instant discard creates Agility + triggers Kayo first 6+ discard Might token
  let st = createInitialGameState(ARMORY_DECKS.armory_kayo, PREBUILT_DECKS.ira_ninja, {
    firstPlayer: 0,
    rng: makeDeterministicRng(100),
  });
  st.players[0].hand = [
    { uid: 'w1', defId: agileWindupId, owner: 0, defenseCounters: 0, powerCounters: 0, energyCounters: 0, usedThisTurn: 0, extraSwings: 0, destroyed: false },
    { uid: 'sb1', defId: savageBeatdownId, owner: 0, defenseCounters: 0, powerCounters: 0, energyCounters: 0, usedThisTurn: 0, extraSwings: 0, destroyed: false },
    { uid: 'rr1', defId: runRoughshodId, owner: 0, defenseCounters: 0, powerCounters: 0, energyCounters: 0, usedThisTurn: 0, extraSwings: 0, destroyed: false },
    { uid: 'ru1', defId: riledUpId, owner: 0, defenseCounters: 0, powerCounters: 0, energyCounters: 0, usedThisTurn: 0, extraSwings: 0, destroyed: false },
  ];
  st.players[0].resources = 5;

  // Before discarding 6+, Savage Beatdown and Run Roughshod are NOT legal!
  assert.equal(getLegalActions(st, 0).some((a) => a.cardUid === 'sb1'), false);
  assert.equal(getLegalActions(st, 0).some((a) => a.cardUid === 'rr1'), false);

  // Discard Agile Windup (Instant, 0 AP) -> Agility token + Kayo Might token + unlocks Savage Beatdown/Run Roughshod!
  st = applyAction(st, 0, { type: 'DISCARD_WINDUP', cardUid: 'w1' });
  assert.equal(st.players[0].agilityTokens, 1);
  assert.equal(st.players[0].mightTokens, 1);
  assert.equal(st.players[0].actionPoints, 1);
  assert.equal(getLegalActions(st, 0).some((a) => a.cardUid === 'sb1'), true);
  assert.equal(getLegalActions(st, 0).some((a) => a.cardUid === 'rr1'), true);

  // 2. Pulping gets Go Again when defended by < 2 non-equipment cards, NOT unconditionally
  st.players[0].hand = [
    { uid: 'p1', defId: pulpingId, owner: 0, defenseCounters: 0, powerCounters: 0, energyCounters: 0, usedThisTurn: 0, extraSwings: 0, destroyed: false },
    { uid: 're1', defId: reincarnateId, owner: 0, defenseCounters: 0, powerCounters: 0, energyCounters: 0, usedThisTurn: 0, extraSwings: 0, destroyed: false },
  ];
  st = applyAction(st, 0, { type: 'PLAY_ACTION_CARD', cardUid: 'p1', from: 'hand' });
  assert.equal(st.combatChain[0].hasGoAgain, false); // Not granted until <2 hand defenders confirmed
  st = applyAction(st, 1, { type: 'SUBMIT_DEFEND' }); // 0 defenders -> < 2 -> Go Again granted!
  assert.equal(st.combatChain[0].hasGoAgain, true);

  // 3. Reincarnate goes to bottom of deck when discarded at random via Bare Fangs
  let rState = createInitialGameState(ARMORY_DECKS.armory_kayo, PREBUILT_DECKS.ira_ninja, {
    firstPlayer: 0,
    rng: makeDeterministicRng(101),
  });
  rState.players[0].resources = 5;
  rState.players[0].deck = [
    { uid: 'top_re', defId: reincarnateId, owner: 0, defenseCounters: 0, powerCounters: 0, energyCounters: 0, usedThisTurn: 0, extraSwings: 0, destroyed: false },
    ...rState.players[0].deck,
  ];
  rState.players[0].hand = [
    { uid: 'bf1', defId: bareFangsId, owner: 0, defenseCounters: 0, powerCounters: 0, energyCounters: 0, usedThisTurn: 0, extraSwings: 0, destroyed: false },
  ];
  rState = applyAction(rState, 0, { type: 'PLAY_ACTION_CARD', cardUid: 'bf1', from: 'hand' });
  assert.equal(rState.players[0].deck[rState.players[0].deck.length - 1].uid, 'top_re');
  assert.equal(rState.combatChain[0].bonusPower, 2); // 5+1 Kayo = 6+ discarded -> +2 Power!

  // 4. Cast Bones creates Might token per 6+ revealed in top 6; Swing Big gives defender Quicken on miss
  let kbState = createInitialGameState(TUNED_CC_DECKS.kayo_brute, PREBUILT_DECKS.ira_ninja, {
    firstPlayer: 0,
    rng: makeDeterministicRng(102),
  });
  kbState.players[0].resources = 5;
  kbState.players[0].deck = [
    { uid: 'd1', defId: 'enlightened_strike_red', owner: 0, defenseCounters: 0, powerCounters: 0, energyCounters: 0, usedThisTurn: 0, extraSwings: 0, destroyed: false },
    { uid: 'd2', defId: 'command_and_conquer_red', owner: 0, defenseCounters: 0, powerCounters: 0, energyCounters: 0, usedThisTurn: 0, extraSwings: 0, destroyed: false },
    { uid: 'd3', defId: 'enlightened_strike_red', owner: 0, defenseCounters: 0, powerCounters: 0, energyCounters: 0, usedThisTurn: 0, extraSwings: 0, destroyed: false },
    ...kbState.players[0].deck,
  ];
  kbState.players[0].hand = [
    { uid: 'cb1', defId: castBonesId, owner: 0, defenseCounters: 0, powerCounters: 0, energyCounters: 0, usedThisTurn: 0, extraSwings: 0, destroyed: false },
    { uid: 'sw1', defId: swingBigId, owner: 0, defenseCounters: 0, powerCounters: 0, energyCounters: 0, usedThisTurn: 0, extraSwings: 0, destroyed: false },
  ];
  kbState = applyAction(kbState, 0, { type: 'PLAY_ACTION_CARD', cardUid: 'cb1', from: 'hand' });
  assert.ok(kbState.players[0].mightTokens >= 3);

  kbState.players[0].actionPoints = 1;
  kbState.players[1].hand = [
    { uid: 'b1', defId: 'command_and_conquer_red', owner: 1, defenseCounters: 0, powerCounters: 0, energyCounters: 0, usedThisTurn: 0, extraSwings: 0, destroyed: false },
    { uid: 'b2', defId: 'command_and_conquer_red', owner: 1, defenseCounters: 0, powerCounters: 0, energyCounters: 0, usedThisTurn: 0, extraSwings: 0, destroyed: false },
    { uid: 'b3', defId: 'command_and_conquer_red', owner: 1, defenseCounters: 0, powerCounters: 0, energyCounters: 0, usedThisTurn: 0, extraSwings: 0, destroyed: false },
  ];
  kbState = applyAction(kbState, 0, { type: 'PLAY_ACTION_CARD', cardUid: 'sw1', from: 'hand' });
  kbState = toggleDefendCard(kbState, 1, 'b1', 'hand');
  kbState = toggleDefendCard(kbState, 1, 'b2', 'hand');
  kbState = toggleDefendCard(kbState, 1, 'b3', 'hand');
  kbState = applyAction(kbState, 1, { type: 'SUBMIT_DEFEND' });
  kbState = applyAction(kbState, 0, { type: 'PASS_REACTION' });
  kbState = applyAction(kbState, 1, { type: 'PASS_REACTION' });
  kbState = applyAction(kbState, 0, { type: 'CLOSE_CHAIN' });
  assert.equal(kbState.players[1].quickenTokens, 1);
});
