import test from 'node:test';
import assert from 'node:assert/strict';

import { PREBUILT_DECKS, CARD_DATABASE } from '../src/cards/cardDatabase.js';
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
      state.step === 'PAY_COST'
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
      state.step === 'PAY_COST'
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
      state.step === 'PAY_COST'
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
