import { CARD_DATABASE, PITCH_COLOR } from '../cards/cardDatabase.js';

/**
 * Flesh and Blood Classic Constructed (CC) Rules Engine.
 * Designed as deterministic, serializable state transitions so both the UI
 * and tactical AI share exact rule enforcement.
 */

export function shuffleArray(arr, rng = Math.random) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function getCardDef(state, cardOrDefId) {
  if (!cardOrDefId) return null;
  const defId = typeof cardOrDefId === 'string' ? cardOrDefId : cardOrDefId.defId;
  return state.cardRegistry[defId] || CARD_DATABASE[defId] || null;
}

function makeCardInstance(defId, ownerIndex, seq) {
  return {
    uid: `p${ownerIndex}_${seq}_${defId}`,
    defId,
    owner: ownerIndex,
    defenseCounters: 0,
    powerCounters: 0,
    energyCounters: 0,
    usedThisTurn: 0,
    extraSwings: 0,
    destroyed: false,
  };
}

function createPlayerState(deckObj, playerIndex, rng) {
  let seq = 1;
  const hero = makeCardInstance(deckObj.hero, playerIndex, seq++);
  const weapons = (deckObj.weapons || []).map((id) => makeCardInstance(id, playerIndex, seq++));
  const equipment = (deckObj.equipment || []).map((id) => makeCardInstance(id, playerIndex, seq++));
  const deck = shuffleArray(
    (deckObj.cards || []).map((id) => makeCardInstance(id, playerIndex, seq++)),
    rng
  );

  return {
    index: playerIndex,
    name: playerIndex === 0 ? 'You' : 'Computer',
    deckName: deckObj.name || 'Custom Deck',
    hero,
    life: CARD_DATABASE[deckObj.hero]?.life || 40,
    intellect: CARD_DATABASE[deckObj.hero]?.intellect || 4,
    weapons,
    equipment,
    deck,
    hand: [],
    arsenal: null,
    pitch: [],
    graveyard: [],
    banished: [],
    resources: 0,
    actionPoints: 0,
    runechants: 0,
    seismicSurges: 0,
    // Turn-scoped tracking
    turnFlags: createFreshTurnFlags(),
    // Cross-turn lingering effects applied to this player
    nextTurnEffects: {
      noGoAgain: false,
      weakenNextAttack: 0,
      noPowerBonuses: false,
    },
  };
}

function createFreshTurnFlags() {
  return {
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
    nextAttackBuffs: [],     // { minCost, classFilter, power, dominate, crushDiscard }
    nextWeaponBuffs: [],     // { power, goAgainOnHit, grantGoAgain, gainResourceOnHit, drawOnHit }
    ninjaAttacksGoAgain: false,
    noGoAgainThisTurn: false,
    weakenNextAttack: 0,
  };
}

export function createInitialGameState(playerDeck, aiDeck, options = {}) {
  const rng = options.rng || Math.random;
  const firstPlayer = options.firstPlayer ?? 0; // 0 = Human, 1 = AI

  const cardRegistry = {
    ...CARD_DATABASE,
    ...(playerDeck.customCards || {}),
    ...(aiDeck.customCards || {}),
  };

  // Respect custom hero life/intellect if present
  const players = [
    createPlayerState(playerDeck, 0, rng),
    createPlayerState(aiDeck, 1, rng),
  ];

  for (const p of players) {
    const hDef = cardRegistry[p.hero.defId];
    if (hDef) {
      p.life = hDef.life || 40;
      p.intellect = hDef.intellect || 4;
    }
  }

  const state = {
    cardRegistry,
    players,
    turnNumber: 1,
    turnPlayer: firstPlayer,
    step: 'ACTION', // ACTION | PAY_COST | DEFEND | REACTION | END_PHASE_ARSENAL | ARCANE_BARRIER | GAME_OVER
    combatChain: [], // Array of chain links
    chainOpen: false,
    pendingDefend: {
      cards: [], // { uid, from: 'hand' | 'equipment' }
    },
    reactionPriority: firstPlayer,
    consecutivePasses: 0,
    pendingPayment: null, // { playerIndex, costRequired, action, returnStep, pitchedThisPayment }
    pendingArcane: null,  // { targetPlayerIndex, sourcePlayerIndex, amount, reason, resumeContext }
    pendingKatsuTutor: null, // { playerIndex }
    winner: null,
    winReason: null,
    log: [],
    lastEvent: null,
  };

  // Draw initial hands up to Hero Intellect
  drawUpToIntellect(state, 0);
  drawUpToIntellect(state, 1);

  // Start Turn 1 for firstPlayer
  beginTurnStartPhase(state, firstPlayer, { isTurnOne: true });

  addLog(
    state,
    `Match started! ${players[firstPlayer].name} (${getCardDef(state, players[firstPlayer].hero).name}) goes first.`
  );

  return state;
}

export function cloneState(state) {
  return structuredClone(state);
}

export function addLog(state, message, category = 'info') {
  state.log.push({
    turn: state.turnNumber,
    message,
    category,
  });
  if (state.log.length > 200) {
    state.log.shift();
  }
}

function drawCards(state, playerIndex, count) {
  const player = state.players[playerIndex];
  let drawn = 0;
  for (let i = 0; i < count; i++) {
    if (player.deck.length === 0) break;
    player.hand.push(player.deck.shift());
    drawn++;
  }
  return drawn;
}

function drawUpToIntellect(state, playerIndex) {
  const player = state.players[playerIndex];
  const needed = Math.max(0, player.intellect - player.hand.length);
  return drawCards(state, playerIndex, needed);
}

function beginTurnStartPhase(state, playerIndex, { isTurnOne = false } = {}) {
  const p = state.players[playerIndex];
  p.actionPoints = 1;
  p.resources = 0;
  p.turnFlags = createFreshTurnFlags();

  // Apply lingering effects from opponent's Crush attacks
  if (p.nextTurnEffects.noGoAgain) {
    p.turnFlags.noGoAgainThisTurn = true;
    p.nextTurnEffects.noGoAgain = false;
  }
  if (p.nextTurnEffects.weakenNextAttack > 0) {
    p.turnFlags.weakenNextAttack = p.nextTurnEffects.weakenNextAttack;
    p.nextTurnEffects.weakenNextAttack = 0;
  }

  for (const w of p.weapons) {
    w.usedThisTurn = 0;
    w.extraSwings = 0;
  }
  for (const eq of p.equipment) {
    eq.usedThisTurn = 0;
    if (!eq.destroyed && getCardDef(state, eq)?.effects?.tunic && eq.energyCounters < 3) {
      eq.energyCounters += 1;
    }
  }

  if (!isTurnOne) {
    addLog(state, `--- Turn ${state.turnNumber}: ${p.name}'s Turn ---`, 'turn');
  }
}

// =========================================================================
// CARD STAT & LEGALITY HELPERS
// =========================================================================

export function getEffectiveDefense(state, playerIndex, cardInst) {
  const def = getCardDef(state, cardInst);
  if (!def || def.defense == null) return 0;
  let value = def.defense + (cardInst.defenseCounters || 0);
  if (def.effects?.skullcapBonus) {
    const self = state.players[playerIndex];
    const opp = state.players[1 - playerIndex];
    if (self.life < opp.life) value += 1;
  }
  return Math.max(0, value);
}

export function getMaxPitchResources(player, state, excludeUids = []) {
  const excluded = new Set(excludeUids);
  let total = player.resources;
  for (const c of player.hand) {
    if (excluded.has(c.uid)) continue;
    const def = getCardDef(state, c);
    if (def?.pitch) total += def.pitch;
  }
  return total;
}

export function getCardCost(state, playerIndex, cardInst, fromZone = 'hand') {
  const def = getCardDef(state, cardInst);
  if (!def || def.cost == null) return 0;
  let cost = def.cost;
  const player = state.players[playerIndex];

  if (fromZone === 'arsenal' && def.effects?.cheaperFromArsenal) {
    cost = Math.max(0, cost - def.effects.cheaperFromArsenal);
  }
  if (def.class === 'Guardian' && def.type === 'Action' && def.subtypes?.includes('Attack')) {
    cost = Math.max(0, cost - player.seismicSurges);
  }
  return cost;
}

export function isAttackCard(def) {
  return def?.type === 'Weapon' || (def?.type === 'Action' && def?.subtypes?.includes('Attack'));
}

export function isNonAttackAction(def) {
  return def?.type === 'Action' && !def?.subtypes?.includes('Attack');
}

export function getActiveChainLink(state) {
  if (!state.chainOpen || state.combatChain.length === 0) return null;
  return state.combatChain[state.combatChain.length - 1];
}

export function computeLinkTotals(state, link) {
  const atkPlayer = state.players[link.attackerIndex];
  const defPlayer = state.players[1 - link.attackerIndex];
  const atkDef = getCardDef(state, link.attackCard);

  let power = (atkDef?.power || 0) + (link.attackCard.powerCounters || 0) + (link.bonusPower || 0);

  // Dynamic conditions evaluated continuously during combat
  if (atkDef?.effects?.anothosPitchCheck) {
    const bigPitchCount = atkPlayer.pitch.filter((c) => (getCardDef(state, c)?.cost || 0) >= 3).length;
    if (bigPitchCount >= 2) power += 2;
  }
  if (atkDef?.effects?.nebulaBlade && atkPlayer.turnFlags.arcaneDamageDealtThisTurn > 0) {
    power += 1;
  }

  let defense = 0;
  for (const d of link.defendingCards) {
    if (d.from === 'equipment') {
      defense += getEffectiveDefense(state, 1 - link.attackerIndex, d.card);
    } else {
      defense += Math.max(0, getCardDef(state, d.card)?.defense || 0);
    }
  }
  for (const dr of link.defenseReactions) {
    defense += Math.max(0, getCardDef(state, dr)?.defense || 0);
  }

  return {
    power: Math.max(0, power),
    defense: Math.max(0, defense),
    netDamage: Math.max(0, Math.max(0, power) - Math.max(0, defense)),
  };
}

/**
 * Compute all legal actions for `playerIndex` in the current state.
 */
export function getLegalActions(state, playerIndex) {
  if (state.step === 'GAME_OVER') return [];

  const player = state.players[playerIndex];

  if (state.step === 'PAY_COST') {
    if (state.pendingPayment?.playerIndex !== playerIndex) return [];
    const actions = [];
    for (const card of player.hand) {
      const def = getCardDef(state, card);
      if (def?.pitch) {
        actions.push({ type: 'PITCH_CARD', cardUid: card.uid });
      }
    }
    if (state.pendingPayment.pitchedCount === 0) {
      actions.push({ type: 'CANCEL_PAYMENT' });
    }
    return actions;
  }

  if (state.step === 'ARCANE_BARRIER') {
    if (state.pendingArcane?.targetPlayerIndex !== playerIndex) return [];
    const actions = [{ type: 'RESOLVE_ARCANE', preventAmount: 0 }];
    const maxAB = player.equipment
      .filter((e) => !e.destroyed)
      .reduce((sum, e) => sum + (getCardDef(state, e)?.effects?.arcaneBarrier || 0), 0);
    const maxAffordable = Math.min(maxAB, state.pendingArcane.amount, getMaxPitchResources(player, state));
    for (let amt = 1; amt <= maxAffordable; amt++) {
      actions.push({ type: 'RESOLVE_ARCANE', preventAmount: amt });
    }
    return actions;
  }

  if (state.step === 'KATSU_TUTOR') {
    if (state.pendingKatsuTutor?.playerIndex !== playerIndex) return [];
    const actions = [{ type: 'SKIP_KATSU_TUTOR' }];
    for (const c of player.hand) {
      actions.push({ type: 'TRIGGER_KATSU_TUTOR', discardUid: c.uid });
    }
    return actions;
  }

  if (state.step === 'DEFEND') {
    if (playerIndex !== 1 - state.turnPlayer) return [];
    return [{ type: 'SUBMIT_DEFEND' }]; // Defend selection is staged via toggleDefendCard or submitted directly by AI
  }

  if (state.step === 'REACTION') {
    if (state.reactionPriority !== playerIndex) return [];
    const actions = [{ type: 'PASS_REACTION' }];
    const link = getActiveChainLink(state);
    if (!link) return actions;

    // Tunic instant resource gain
    const tunic = player.equipment.find((e) => !e.destroyed && getCardDef(state, e)?.effects?.tunic);
    if (tunic && tunic.energyCounters >= 3) {
      actions.push({ type: 'ACTIVATE_TUNIC', cardUid: tunic.uid });
    }

    if (playerIndex === state.turnPlayer) {
      // Attack Reactions from Hand or Arsenal
      const candidates = [
        ...player.hand.map((c) => ({ card: c, from: 'hand' })),
        ...(player.arsenal ? [{ card: player.arsenal, from: 'arsenal' }] : []),
      ];
      for (const { card, from } of candidates) {
        const def = getCardDef(state, card);
        if (def?.type !== 'Attack Reaction') continue;
        if (!isReactionLegalOnLink(state, link, def)) continue;
        const cost = getCardCost(state, playerIndex, card, from);
        const exclude = from === 'hand' ? [card.uid] : [];
        if (getMaxPitchResources(player, state, exclude) >= cost) {
          actions.push({ type: 'PLAY_REACTION', cardUid: card.uid, from });
        }
      }
      // Breaking Scales equipment attack reaction
      for (const eq of player.equipment) {
        if (eq.destroyed) continue;
        const eqDef = getCardDef(state, eq);
        if (eqDef?.effects?.breakingScalesReaction) {
          const atkDef = getCardDef(state, link.attackCard);
          if (atkDef?.keywords?.includes('Combo')) {
            actions.push({ type: 'ACTIVATE_EQUIPMENT_REACTION', cardUid: eq.uid });
          }
        }
      }
    } else {
      // Defense Reactions from Hand or Arsenal
      const atkDef = getCardDef(state, link.attackCard);
      if (!atkDef?.effects?.noDefenseReactions) {
        const candidates = [
          ...player.hand.map((c) => ({ card: c, from: 'hand' })),
          ...(player.arsenal ? [{ card: player.arsenal, from: 'arsenal' }] : []),
        ];
        for (const { card, from } of candidates) {
          const def = getCardDef(state, card);
          if (def?.type !== 'Defense Reaction') continue;
          const cost = getCardCost(state, playerIndex, card, from);
          const exclude = from === 'hand' ? [card.uid] : [];
          if (getMaxPitchResources(player, state, exclude) >= cost) {
            actions.push({ type: 'PLAY_REACTION', cardUid: card.uid, from });
          }
        }
      }
    }
    return actions;
  }

  if (state.step === 'END_PHASE_ARSENAL') {
    if (state.turnPlayer !== playerIndex) return [];
    const actions = [{ type: 'SKIP_ARSENAL' }];
    for (const c of player.hand) {
      actions.push({ type: 'SET_ARSENAL', cardUid: c.uid });
    }
    return actions;
  }

  // ACTION step
  if (state.step === 'ACTION' && state.turnPlayer === playerIndex) {
    const actions = [];

    // Tunic instant
    const tunic = player.equipment.find((e) => !e.destroyed && getCardDef(state, e)?.effects?.tunic);
    if (tunic && tunic.energyCounters >= 3) {
      actions.push({ type: 'ACTIVATE_TUNIC', cardUid: tunic.uid });
    }

    // Instant cards from Hand or Arsenal (cost 0 Action Points!)
    const instantSources = [
      ...player.hand.map((c) => ({ card: c, from: 'hand' })),
      ...(player.arsenal ? [{ card: player.arsenal, from: 'arsenal' }] : []),
    ];
    for (const { card, from } of instantSources) {
      const def = getCardDef(state, card);
      if (def?.type !== 'Instant') continue;
      const cost = getCardCost(state, playerIndex, card, from);
      const exclude = from === 'hand' ? [card.uid] : [];
      if (getMaxPitchResources(player, state, exclude) >= cost) {
        actions.push({ type: 'PLAY_ACTION_CARD', cardUid: card.uid, from });
      }
    }

    if (player.actionPoints > 0) {
      // Action cards from Hand or Arsenal
      const sources = [
        ...player.hand.map((c) => ({ card: c, from: 'hand' })),
        ...(player.arsenal ? [{ card: player.arsenal, from: 'arsenal' }] : []),
      ];
      for (const { card, from } of sources) {
        const def = getCardDef(state, card);
        if (def?.type !== 'Action') continue;
        const cost = getCardCost(state, playerIndex, card, from);
        const exclude = from === 'hand' ? [card.uid] : [];
        if (getMaxPitchResources(player, state, exclude) >= cost) {
          actions.push({ type: 'PLAY_ACTION_CARD', cardUid: card.uid, from });
        }
      }

      // Weapons (physical attacks or arcane staff abilities)
      for (const w of player.weapons) {
        const maxSwings = 1 + (w.extraSwings || 0);
        if (w.usedThisTurn < maxSwings) {
          const def = getCardDef(state, w);
          if (def?.power == null && !def?.effects?.dealArcane) continue;
          const cost = def?.cost || 0;
          if (getMaxPitchResources(player, state) >= cost) {
            actions.push({ type: 'ATTACK_WEAPON', cardUid: w.uid });
          }
        }
      }

      // Hero Action
      const heroDef = getCardDef(state, player.hero);
      if (heroDef?.effects?.heroAction) {
        const ha = heroDef.effects.heroAction;
        if (getMaxPitchResources(player, state) >= (ha.cost || 0)) {
          actions.push({ type: 'ACTIVATE_HERO' });
        }
      }

      // Equipment Actions
      for (const eq of player.equipment) {
        if (eq.destroyed) continue;
        const eqDef = getCardDef(state, eq);
        const ea = eqDef?.effects?.equipAction;
        if (!ea) continue;
        if (ea.oncePerTurn && eq.usedThisTurn > 0) continue;
        if (ea.requiresWeaponHit && !player.turnFlags.weaponHitThisTurn) continue;
        if (
          ea.requiresAttackAndNonAttack &&
          !(player.turnFlags.attackActionsPlayed > 0 && player.turnFlags.nonAttackActionsPlayed > 0)
        ) {
          continue;
        }
        if (getMaxPitchResources(player, state) >= (ea.cost || 0)) {
          actions.push({ type: 'ACTIVATE_EQUIPMENT', cardUid: eq.uid });
        }
      }
    }

    if (state.chainOpen) {
      actions.push({ type: 'CLOSE_CHAIN' });
    }
    actions.push({ type: 'END_TURN' });
    return actions;
  }

  return [];
}

function isReactionLegalOnLink(state, link, def) {
  const atkDef = getCardDef(state, link.attackCard);
  const fx = def.effects || {};
  if (fx.weaponOnly && atkDef.type !== 'Weapon') return false;
  if (fx.ninjaAttackActionOnly && !(atkDef.class === 'Ninja' && atkDef.type === 'Action')) return false;
  if (fx.pummelMinCostOrHammer) {
    const isHammer = atkDef.subtypes?.includes('Hammer');
    const isCost2PlusAttack = atkDef.type === 'Action' && atkDef.subtypes?.includes('Attack') && (atkDef.cost || 0) >= 2;
    if (!isHammer && !isCost2PlusAttack) return false;
  }
  if (fx.razorCondition) {
    const isWeapon = atkDef.type === 'Weapon';
    const isLowAttack = atkDef.type === 'Action' && atkDef.subtypes?.includes('Attack') && (atkDef.cost || 0) <= 1;
    if (!isWeapon && !isLowAttack) return false;
  }
  return true;
}

export function canDefendWithCard(state, defenderIndex, cardInst, from) {
  if (state.step !== 'DEFEND' || defenderIndex !== 1 - state.turnPlayer) return false;
  const link = getActiveChainLink(state);
  if (!link) return false;

  // Check if already staged
  const alreadyStaged = state.pendingDefend.cards.some((d) => d.uid === cardInst.uid);
  if (alreadyStaged) return true; // Clicking again toggles off!

  const def = getCardDef(state, cardInst);
  if (!def || def.defense == null) return false;

  if (from === 'hand') {
    // Defense Reactions cannot be played in the Defend step
    if (def.type === 'Defense Reaction') return false;

    // Dominate: max 1 card from hand
    if (link.hasDominate) {
      const handCount = state.pendingDefend.cards.filter((d) => d.from === 'hand').length;
      if (handCount >= 1) return false;
    }

    // Overpower: max 1 Action card defending
    if (link.hasOverpower && def.type === 'Action') {
      const actionDefCount = state.pendingDefend.cards.filter((d) => {
        const c = findCardInPlayerZones(state.players[defenderIndex], d.uid);
        return getCardDef(state, c)?.type === 'Action';
      }).length;
      if (actionDefCount >= 1) return false;
    }
    return true;
  }

  if (from === 'equipment') {
    return !cardInst.destroyed;
  }
  return false;
}

function findCardInPlayerZones(player, uid) {
  return (
    player.hand.find((c) => c.uid === uid) ||
    player.equipment.find((c) => c.uid === uid) ||
    player.weapons.find((c) => c.uid === uid) ||
    (player.arsenal?.uid === uid ? player.arsenal : null)
  );
}

// =========================================================================
// STATE TRANSITIONS / DISPATCH
// =========================================================================

export function toggleDefendCard(state, defenderIndex, cardUid, from) {
  const next = cloneState(state);
  if (next.step !== 'DEFEND' || defenderIndex !== 1 - next.turnPlayer) return next;

  const existingIdx = next.pendingDefend.cards.findIndex((d) => d.uid === cardUid);
  if (existingIdx >= 0) {
    next.pendingDefend.cards.splice(existingIdx, 1);
    return next;
  }

  const player = next.players[defenderIndex];
  const card = from === 'hand'
    ? player.hand.find((c) => c.uid === cardUid)
    : player.equipment.find((c) => c.uid === cardUid);
  if (!card || !canDefendWithCard(next, defenderIndex, card, from)) return next;

  next.pendingDefend.cards.push({ uid: cardUid, from });
  return next;
}

export function applyAction(state, playerIndex, action) {
  const next = cloneState(state);
  if (next.step === 'GAME_OVER') return next;

  switch (action.type) {
    case 'PITCH_CARD':
      return handlePitchCard(next, playerIndex, action.cardUid);
    case 'CANCEL_PAYMENT':
      return handleCancelPayment(next);
    case 'ACTIVATE_TUNIC':
      return handleActivateTunic(next, playerIndex, action.cardUid);
    case 'PLAY_ACTION_CARD':
    case 'ATTACK_WEAPON':
    case 'ACTIVATE_HERO':
    case 'ACTIVATE_EQUIPMENT':
    case 'PLAY_REACTION':
    case 'ACTIVATE_EQUIPMENT_REACTION':
      return initiateCostOrExecute(next, playerIndex, action);
    case 'SUBMIT_DEFEND':
      return handleSubmitDefend(next, playerIndex, action.stagedCards);
    case 'PASS_REACTION':
      return handlePassReaction(next, playerIndex);
    case 'RESOLVE_ARCANE':
      return handleResolveArcane(next, playerIndex, action.preventAmount || 0);
    case 'TRIGGER_KATSU_TUTOR':
      return handleKatsuTutor(next, playerIndex, action.discardUid);
    case 'SKIP_KATSU_TUTOR':
      next.pendingKatsuTutor = null;
      next.step = 'ACTION';
      return next;
    case 'CLOSE_CHAIN':
      closeCombatChain(next);
      return next;
    case 'END_TURN':
      return handleEndTurn(next);
    case 'SET_ARSENAL':
      return handleSetArsenal(next, playerIndex, action.cardUid);
    case 'SKIP_ARSENAL':
      return finishEndPhase(next);
    default:
      return next;
  }
}

function handlePitchCard(state, playerIndex, cardUid) {
  const pay = state.pendingPayment;
  if (!pay || pay.playerIndex !== playerIndex) return state;

  const player = state.players[playerIndex];
  const idx = player.hand.findIndex((c) => c.uid === cardUid);
  if (idx < 0) return state;

  const [pitched] = player.hand.splice(idx, 1);
  const def = getCardDef(state, pitched);
  const gained = def?.pitch || 0;
  player.pitch.push(pitched);
  player.resources += gained;
  pay.pitchedCount += 1;

  addLog(state, `${player.name} pitched ${def.name} (${PITCH_COLOR[def.pitch]}) for +${gained} resource.`, 'pitch');

  if (player.resources >= pay.costRequired) {
    const savedAction = pay.action;
    const savedReturnStep = pay.returnStep;
    const savedCost = pay.costRequired;
    state.pendingPayment = null;
    state.step = savedReturnStep;
    return executePaidAction(state, playerIndex, savedAction, savedCost);
  }
  return state;
}

function handleCancelPayment(state) {
  if (!state.pendingPayment || state.pendingPayment.pitchedCount > 0) return state;
  state.step = state.pendingPayment.returnStep;
  state.pendingPayment = null;
  return state;
}

function handleActivateTunic(state, playerIndex, cardUid) {
  const player = state.players[playerIndex];
  const tunic = player.equipment.find((e) => e.uid === cardUid && !e.destroyed);
  if (!tunic || tunic.energyCounters < 3) return state;
  tunic.energyCounters -= 3;
  player.resources += 1;
  addLog(state, `${player.name} removed 3 counters from Fyendal's Spring Tunic for +1 resource.`, 'resource');
  return state;
}

function initiateCostOrExecute(state, playerIndex, action) {
  const player = state.players[playerIndex];
  const cost = computeActionCost(state, playerIndex, action);

  if (action.type === 'ACTIVATE_EQUIPMENT_REACTION') {
    return executePaidAction(state, playerIndex, action, 0);
  }

  // If playing a card from hand, remove it from hand? Wait: in FAB, card leaves hand to chain/stack BEFORE pitching!
  // That way you cannot pitch the card you are playing to pay for itself!
  if (
    (action.type === 'PLAY_ACTION_CARD' || action.type === 'PLAY_REACTION') &&
    action.from === 'hand'
  ) {
    const idx = player.hand.findIndex((c) => c.uid === action.cardUid);
    if (idx < 0) return state;
    const [removed] = player.hand.splice(idx, 1);
    action._stagedCard = removed;
  } else if (
    (action.type === 'PLAY_ACTION_CARD' || action.type === 'PLAY_REACTION') &&
    action.from === 'arsenal'
  ) {
    if (!player.arsenal || player.arsenal.uid !== action.cardUid) return state;
    action._stagedCard = player.arsenal;
    player.arsenal = null;
  }

  if (player.resources >= cost) {
    return executePaidAction(state, playerIndex, action, cost);
  }

  // Enter PAY_COST
  state.pendingPayment = {
    playerIndex,
    costRequired: cost,
    action,
    returnStep: state.step,
    pitchedCount: 0,
  };
  state.step = 'PAY_COST';
  return state;
}

function computeActionCost(state, playerIndex, action) {
  const player = state.players[playerIndex];
  if (action.type === 'PLAY_ACTION_CARD' || action.type === 'PLAY_REACTION') {
    const card = action.from === 'arsenal'
      ? player.arsenal
      : player.hand.find((c) => c.uid === action.cardUid);
    return getCardCost(state, playerIndex, card, action.from);
  }
  if (action.type === 'ATTACK_WEAPON') {
    const w = player.weapons.find((x) => x.uid === action.cardUid);
    return getCardDef(state, w)?.cost || 0;
  }
  if (action.type === 'ACTIVATE_HERO') {
    return getCardDef(state, player.hero)?.effects?.heroAction?.cost || 0;
  }
  if (action.type === 'ACTIVATE_EQUIPMENT') {
    const eq = player.equipment.find((x) => x.uid === action.cardUid);
    return getCardDef(state, eq)?.effects?.equipAction?.cost || 0;
  }
  return 0;
}

function executePaidAction(state, playerIndex, action, cost) {
  const player = state.players[playerIndex];
  player.resources = Math.max(0, player.resources - cost);

  if (action.type === 'PLAY_ACTION_CARD') {
    const card = action._stagedCard;
    const def = getCardDef(state, card);
    const isInstant = def.type === 'Instant';
    if (!isInstant) {
      player.actionPoints = Math.max(0, player.actionPoints - 1);
    }

    // Viserai trigger when playing Runeblade card after a non-attack action
    const heroDef = getCardDef(state, player.hero);
    if (
      heroDef?.effects?.viseraiRunechant &&
      def.class === 'Runeblade' &&
      player.turnFlags.nonAttackActionsPlayed > 0
    ) {
      player.runechants += 1;
      addLog(state, `${heroDef.name} created 1 Runechant token (total: ${player.runechants}).`, 'trigger');
    }

    if (isInstant || isNonAttackAction(def)) {
      if (!isInstant && state.chainOpen) closeCombatChain(state);
      if (!isInstant) player.turnFlags.nonAttackActionsPlayed += 1;
      player.graveyard.push(card);
      return resolveNonAttackAction(state, playerIndex, card, def);
    }

    // Attack Action Card!
    if (def.class === 'Guardian' && player.seismicSurges > 0) {
      player.seismicSurges = 0; // Seismic Surge consumed
    }
    player.turnFlags.attackActionsPlayed += 1;
    return declareAttack(state, playerIndex, card);
  }

  if (action.type === 'ATTACK_WEAPON') {
    const weapon = player.weapons.find((w) => w.uid === action.cardUid);
    if (!weapon) return state;
    const wDef = getCardDef(state, weapon);
    player.actionPoints = Math.max(0, player.actionPoints - 1);
    weapon.usedThisTurn += 1;
    if (wDef?.power == null && wDef?.effects?.dealArcane) {
      addLog(state, `${player.name} activated ${wDef.name} for ${wDef.effects.dealArcane} Arcane damage!`, 'arcane');
      return triggerArcaneDamage(state, playerIndex, 1 - playerIndex, wDef.effects.dealArcane, wDef.name, {
        nextStep: 'ACTION',
      });
    }
    if (wDef?.effects?.dawnbladeCounters) {
      player.turnFlags.dawnbladeAttackedThisTurn = true;
      player.turnFlags.dawnbladeHitLastSwing = false;
    }
    return declareAttack(state, playerIndex, weapon);
  }

  if (action.type === 'ACTIVATE_HERO') {
    if (state.chainOpen) closeCombatChain(state);
    player.actionPoints = Math.max(0, player.actionPoints - 1);
    const ha = getCardDef(state, player.hero).effects.heroAction;
    if (ha.goAgain && !player.turnFlags.noGoAgainThisTurn) player.actionPoints += 1;
    if (ha.grantDominate) {
      player.turnFlags.nextAttackBuffs.push({
        minCost: ha.nextAttackMinCost || 0,
        dominate: true,
        power: 0,
      });
    }
    addLog(state, `${player.name} activated ${getCardDef(state, player.hero).name}: Next Cost ${ha.nextAttackMinCost}+ attack gains Dominate.`, 'action');
    return state;
  }

  if (action.type === 'ACTIVATE_EQUIPMENT') {
    if (state.chainOpen) closeCombatChain(state);
    const eq = player.equipment.find((e) => e.uid === action.cardUid);
    const eqDef = getCardDef(state, eq);
    const ea = eqDef.effects.equipAction;
    player.actionPoints = Math.max(0, player.actionPoints - 1);
    eq.usedThisTurn += 1;

    if (ea.destroySelf) {
      eq.destroyed = true;
      player.graveyard.push({ ...eq });
    }
    if (ea.goAgain && !player.turnFlags.noGoAgainThisTurn) {
      player.actionPoints += 1;
    }
    if (ea.powerBonus) {
      player.turnFlags.nextAttackBuffs.push({
        minCost: ea.nextAttackMinCost || 0,
        classFilter: ea.nextAttackClass || null,
        power: ea.powerBonus,
      });
    }
    if (ea.nextWeaponBonus) {
      player.turnFlags.nextWeaponBuffs.push({ power: ea.nextWeaponBonus });
    }
    if (ea.grantNinjaGoAgain) {
      player.turnFlags.ninjaAttacksGoAgain = true;
    }
    if (ea.createSeismicSurge) {
      player.seismicSurges += ea.createSeismicSurge;
    }
    if (ea.createRunechants) {
      player.runechants += ea.createRunechants;
    }
    if (ea.gainResources) {
      player.resources += ea.gainResources;
    }
    addLog(state, `${player.name} activated ${eqDef.name}.`, 'action');
    return state;
  }

  if (action.type === 'PLAY_REACTION') {
    const card = action._stagedCard;
    return applyReactionCard(state, playerIndex, card);
  }

  if (action.type === 'ACTIVATE_EQUIPMENT_REACTION') {
    const eq = player.equipment.find((e) => e.uid === action.cardUid);
    const eqDef = getCardDef(state, eq);
    const link = getActiveChainLink(state);
    if (eq && link && eqDef?.effects?.breakingScalesReaction) {
      eq.destroyed = true;
      player.graveyard.push({ ...eq });
      link.bonusPower += 1;
      state.consecutivePasses = 0;
      state.reactionPriority = 1 - playerIndex;
      addLog(state, `${player.name} destroyed Breaking Scales: +1 power to ${getCardDef(state, link.attackCard).name}.`, 'reaction');
    }
    return state;
  }

  return state;
}

function resolveNonAttackAction(state, playerIndex, card, def) {
  const player = state.players[playerIndex];
  const fx = def.effects || {};
  const pitchIdx = (def.pitch || 1) - 1;

  addLog(state, `${player.name} played ${def.name} (${PITCH_COLOR[def.pitch] || def.type}).`, 'action');

  if (fx.gainLife) {
    player.life += fx.gainLife;
    addLog(state, `${player.name} gained ${fx.gainLife} Life (now ${player.life}).`, 'trigger');
  }
  if (fx.draw) drawCards(state, playerIndex, fx.draw);
  if (fx.createSeismicSurge) player.seismicSurges += fx.createSeismicSurge;

  let runechantsToAdd = fx.createRunechants || 0;
  if (fx.createRunechantsByPitch) {
    runechantsToAdd += fx.createRunechantsByPitch[pitchIdx] || 0;
  }
  if (runechantsToAdd > 0) {
    player.runechants += runechantsToAdd;
    addLog(state, `${player.name} created ${runechantsToAdd} Runechant token(s) (total: ${player.runechants}).`, 'trigger');
  }

  if (fx.nextWeaponBuff) {
    const wb = fx.nextWeaponBuff;
    const power = Array.isArray(wb.power) ? wb.power[pitchIdx] : (wb.power || 0);
    player.turnFlags.nextWeaponBuffs.push({
      power,
      goAgainOnHit: Boolean(wb.goAgainOnHit),
      grantGoAgain: Boolean(wb.grantGoAgain),
      gainResourceOnHit: wb.gainResourceOnHit || 0,
      drawOnHit: wb.drawOnHit || 0,
    });
  }

  if (fx.nextGuardianBuff) {
    player.turnFlags.nextAttackBuffs.push({
      classFilter: 'Guardian',
      power: fx.nextGuardianBuff.power || 0,
      dominate: Boolean(fx.nextGuardianBuff.dominate),
      crushDiscard: fx.nextGuardianBuff.crushDiscard || 0,
    });
  }

  if (fx.nextAttackClassBonus) {
    const nb = fx.nextAttackClassBonus;
    const pwr = nb.powerByPitch ? nb.powerByPitch[pitchIdx] : (nb.power || 0);
    player.turnFlags.nextAttackBuffs.push({
      classFilter: nb.class,
      power: pwr,
      runechantsOnHit: nb.runechantsOnHit || 0,
    });
  }

  if (def.type !== 'Instant' && fx.goAgain && !player.turnFlags.noGoAgainThisTurn) {
    player.actionPoints += 1;
  }

  if (fx.dealArcane) {
    return triggerArcaneDamage(state, playerIndex, 1 - playerIndex, fx.dealArcane, def.name, {
      nextStep: 'ACTION',
    });
  }
  return state;
}

function declareAttack(state, attackerIndex, attackCard) {
  const atkPlayer = state.players[attackerIndex];
  const defPlayer = state.players[1 - attackerIndex];
  const def = getCardDef(state, attackCard);
  const fx = def.effects || {};

  state.chainOpen = true;
  atkPlayer.turnFlags.attacksThisTurn += 1;

  let bonusPower = 0;
  let hasDominate = Boolean(def.keywords?.includes('Dominate'));
  let hasOverpower = Boolean(def.keywords?.includes('Overpower'));
  let hasGoAgain = Boolean(fx.goAgain);
  let goAgainOnHit = Boolean(fx.goAgainOnHit);
  let gainResourceOnHit = 0;
  let drawOnHit = fx.drawOnHit || 0;
  let runechantsOnHit = fx.runechantsOnHit || 0;
  let crushDiscard = fx.crushDiscard || 0;

  // Ira 2nd attack each turn +1 power
  const heroDef = getCardDef(state, atkPlayer.hero);
  if (heroDef?.effects?.secondAttackBonus && atkPlayer.turnFlags.attacksThisTurn === 2) {
    bonusPower += heroDef.effects.secondAttackBonus;
    addLog(state, `${heroDef.name} grants +1 power to the second attack this turn!`, 'trigger');
  }

  // Crush weaken from opponent's Debilitate
  if (atkPlayer.turnFlags.weakenNextAttack > 0) {
    bonusPower -= atkPlayer.turnFlags.weakenNextAttack;
    atkPlayer.turnFlags.weakenNextAttack = 0;
  }

  // Flying Kick chain link 3+
  if (fx.chainLink3Bonus && state.combatChain.length + 1 >= 3) {
    bonusPower += fx.chainLink3Bonus;
  }

  // Scar for a Scar Go Again check
  if (fx.goAgainIfLessLife && atkPlayer.life < defPlayer.life) {
    hasGoAgain = true;
  }

  // Runeblade non-attack bonus
  if (atkPlayer.turnFlags.nonAttackActionsPlayed > 0) {
    if (fx.bonusIfNonAttackPlayed) bonusPower += fx.bonusIfNonAttackPlayed;
    if (fx.goAgainIfNonAttackPlayed) hasGoAgain = true;
  }

  // Breeze Rider Boots
  if (atkPlayer.turnFlags.ninjaAttacksGoAgain && def.class === 'Ninja' && def.type === 'Action') {
    hasGoAgain = true;
  }

  // Kodachi Go Again check (cost 0 card in pitch zone)
  if (fx.weaponGoAgainIfPitchCostZero) {
    const hasZeroInPitch = atkPlayer.pitch.some((c) => (getCardDef(state, c)?.cost ?? 99) === 0);
    if (hasZeroInPitch) hasGoAgain = true;
  }

  // Combo check
  const prevLink = state.combatChain.length > 0 ? state.combatChain[state.combatChain.length - 1] : null;
  const prevName = prevLink ? getCardDef(state, prevLink.attackCard)?.name : null;
  let comboActive = false;
  if (fx.comboRequires && prevName && fx.comboRequires.includes(prevName)) {
    comboActive = true;
    bonusPower += fx.comboBonusPower || 0;
    if (fx.comboGoAgain) hasGoAgain = true;
    if (fx.comboDrawOnHit) drawOnHit += fx.comboDrawOnHit;
    addLog(state, `Combo triggered on ${def.name}!`, 'trigger');
  }

  // Apply queued nextAttackBuffs (for Attack Actions)
  if (def.type === 'Action' && def.subtypes?.includes('Attack')) {
    const remaining = [];
    for (const buff of atkPlayer.turnFlags.nextAttackBuffs) {
      const meetsCost = buff.minCost == null || (def.cost || 0) >= buff.minCost;
      const meetsClass = !buff.classFilter || def.class === buff.classFilter;
      if (meetsCost && meetsClass) {
        bonusPower += buff.power || 0;
        if (buff.dominate) hasDominate = true;
        if (buff.crushDiscard) crushDiscard += buff.crushDiscard;
        if (buff.runechantsOnHit) runechantsOnHit += buff.runechantsOnHit;
      } else {
        remaining.push(buff);
      }
    }
    atkPlayer.turnFlags.nextAttackBuffs = remaining;
  }

  // Apply queued nextWeaponBuffs (for Weapons)
  if (def.type === 'Weapon') {
    for (const wb of atkPlayer.turnFlags.nextWeaponBuffs) {
      bonusPower += wb.power || 0;
      if (wb.goAgainOnHit) goAgainOnHit = true;
      if (wb.grantGoAgain) hasGoAgain = true;
      if (wb.gainResourceOnHit) gainResourceOnHit += wb.gainResourceOnHit;
      if (wb.drawOnHit) drawOnHit += wb.drawOnHit;
    }
    atkPlayer.turnFlags.nextWeaponBuffs = [];
  }

  const link = {
    linkNumber: state.combatChain.length + 1,
    attackerIndex,
    attackCard,
    bonusPower,
    hasDominate,
    hasOverpower,
    hasGoAgain,
    goAgainOnHit,
    gainResourceOnHit,
    drawOnHit,
    runechantsOnHit,
    crushDiscard,
    comboActive,
    defendingCards: [],
    defenseReactions: [],
    attackReactions: [],
    resolved: false,
    hit: false,
    netDamage: 0,
  };

  state.combatChain.push(link);
  state.pendingDefend = { cards: [] };

  const totals = computeLinkTotals(state, link);
  addLog(
    state,
    `${atkPlayer.name} attacked with ${def.name} (${totals.power} Power${hasDominate ? ', Dominate' : ''}${hasGoAgain ? ', Go Again' : ''}).`,
    'attack'
  );

  // Trigger Runechants if attacker has any!
  if (atkPlayer.runechants > 0) {
    const arcaneDmg = atkPlayer.runechants;
    atkPlayer.runechants = 0;
    addLog(state, `${atkPlayer.name}'s ${arcaneDmg} Runechant(s) pop for ${arcaneDmg} Arcane damage!`, 'arcane');
    return triggerArcaneDamage(state, attackerIndex, 1 - attackerIndex, arcaneDmg, 'Runechants', {
      nextStep: 'DEFEND',
    });
  }

  state.step = 'DEFEND';
  return state;
}

function triggerArcaneDamage(state, sourcePlayerIndex, targetPlayerIndex, amount, reason, resumeContext) {
  const target = state.players[targetPlayerIndex];
  const maxAB = target.equipment
    .filter((e) => !e.destroyed)
    .reduce((sum, e) => sum + (getCardDef(state, e)?.effects?.arcaneBarrier || 0), 0);

  if (maxAB > 0 && getMaxPitchResources(target, state) > 0) {
    state.pendingArcane = {
      sourcePlayerIndex,
      targetPlayerIndex,
      amount,
      reason,
      resumeContext,
    };
    state.step = 'ARCANE_BARRIER';
    return state;
  }

  // Otherwise deal full arcane damage immediately
  applyArcaneDamageAmount(state, sourcePlayerIndex, targetPlayerIndex, amount, 0);
  if (state.step !== 'GAME_OVER') {
    state.step = resumeContext.nextStep;
  }
  return state;
}

function handleResolveArcane(state, playerIndex, preventAmount) {
  const pending = state.pendingArcane;
  if (!pending || pending.targetPlayerIndex !== playerIndex) return state;

  const target = state.players[playerIndex];
  const maxAB = target.equipment
    .filter((e) => !e.destroyed)
    .reduce((sum, e) => sum + (getCardDef(state, e)?.effects?.arcaneBarrier || 0), 0);
  const actualPrevent = Math.max(0, Math.min(preventAmount, maxAB, pending.amount));

  // Auto-pitch lowest pitch cards needed if resources < actualPrevent
  if (actualPrevent > 0 && target.resources < actualPrevent) {
    // Pitch blues/yellows/reds greedily to cover exact cost cleanly
    const sorted = [...target.hand].sort((a, b) => (getCardDef(state, a)?.pitch || 0) - (getCardDef(state, b)?.pitch || 0));
    while (target.resources < actualPrevent && sorted.length > 0) {
      const pick = sorted.shift();
      const idx = target.hand.findIndex((c) => c.uid === pick.uid);
      if (idx >= 0) {
        const [pitched] = target.hand.splice(idx, 1);
        const pDef = getCardDef(state, pitched);
        target.pitch.push(pitched);
        target.resources += pDef?.pitch || 0;
        addLog(state, `${target.name} pitched ${pDef.name} for Arcane Barrier.`, 'pitch');
      }
    }
  }

  const paidPrevent = Math.min(actualPrevent, target.resources);
  target.resources -= paidPrevent;

  const resumeStep = pending.resumeContext.nextStep;
  state.pendingArcane = null;
  applyArcaneDamageAmount(state, pending.sourcePlayerIndex, playerIndex, pending.amount, paidPrevent);

  if (state.step !== 'GAME_OVER') {
    state.step = resumeStep;
  }
  return state;
}

function applyArcaneDamageAmount(state, sourceIndex, targetIndex, totalAmount, prevented) {
  const dealt = Math.max(0, totalAmount - prevented);
  const target = state.players[targetIndex];
  const source = state.players[sourceIndex];
  if (prevented > 0) {
    addLog(state, `${target.name} prevented ${prevented} Arcane damage with Arcane Barrier.`, 'defend');
  }
  if (dealt > 0) {
    target.life -= dealt;
    source.turnFlags.arcaneDamageDealtThisTurn += dealt;
    addLog(state, `${target.name} took ${dealt} Arcane damage (Life: ${Math.max(0, target.life)}).`, 'damage');
    checkGameOver(state);
  }
}

function handleSubmitDefend(state, defenderIndex, overrideStagedCards = null) {
  if (state.step !== 'DEFEND' || defenderIndex !== 1 - state.turnPlayer) return state;
  const link = getActiveChainLink(state);
  const defender = state.players[defenderIndex];
  const selections = overrideStagedCards || state.pendingDefend.cards;

  for (const sel of selections) {
    if (sel.from === 'hand') {
      const idx = defender.hand.findIndex((c) => c.uid === sel.uid);
      if (idx >= 0) {
        const [card] = defender.hand.splice(idx, 1);
        link.defendingCards.push({ card, from: 'hand' });
      }
    } else if (sel.from === 'equipment') {
      const eq = defender.equipment.find((e) => e.uid === sel.uid && !e.destroyed);
      if (eq) {
        link.defendingCards.push({ card: eq, from: 'equipment' });
        // Crown of Providence cycle trigger
        if (getCardDef(state, eq)?.effects?.crownCycleOnDefend && defender.hand.length > 0) {
          // Cycle lowest-value / weakest card if helpful, or keep simple: auto-cycle worst redundant card when hand >= 2
          const weakestIdx = findWeakestCycleCardIndex(state, defender);
          if (weakestIdx >= 0) {
            const [cycled] = defender.hand.splice(weakestIdx, 1);
            defender.deck.push(cycled);
            drawCards(state, defenderIndex, 1);
            addLog(state, `${defender.name} cycled 1 card with Crown of Providence.`, 'trigger');
          }
        }
      }
    }
  }

  state.pendingDefend = { cards: [] };

  if (link.defendingCards.length > 0) {
    const names = link.defendingCards.map((d) => getCardDef(state, d.card).name).join(', ');
    const totals = computeLinkTotals(state, link);
    addLog(state, `${defender.name} defended with ${names} (${totals.defense} Defense).`, 'defend');
  } else {
    addLog(state, `${defender.name} declared no blocks.`, 'defend');
  }

  state.step = 'REACTION';
  state.reactionPriority = state.turnPlayer;
  state.consecutivePasses = 0;
  return state;
}

function findWeakestCycleCardIndex(state, player) {
  // Prefer cycling duplicate blue/defense=2 cards if hand has multiple blues, else skip cycling
  if (player.hand.length === 0) return -1;
  let bestIdx = 0;
  let bestScore = Infinity;
  player.hand.forEach((c, idx) => {
    const def = getCardDef(state, c);
    const score = (def.power || 0) + (def.defense || 0);
    if (score < bestScore) {
      bestScore = score;
      bestIdx = idx;
    }
  });
  return bestIdx;
}

function applyReactionCard(state, playerIndex, card) {
  const player = state.players[playerIndex];
  const def = getCardDef(state, card);
  const link = getActiveChainLink(state);
  const fx = def.effects || {};
  const pitchIdx = (def.pitch || 1) - 1;

  if (def.type === 'Attack Reaction') {
    link.attackReactions.push(card);
    const hadHandDef = link.defendingCards.some((d) => d.from === 'hand');

    let addedPower = 0;
    if (fx.reactionPower) {
      addedPower += fx.reactionPower[pitchIdx] || 0;
    }
    if (fx.repriseReactionPower && hadHandDef) {
      addedPower += fx.repriseReactionPower[pitchIdx] || 0;
    } else if (fx.baseReactionPower && !hadHandDef) {
      addedPower += fx.baseReactionPower[pitchIdx] || 0;
    }
    link.bonusPower += addedPower;

    if (fx.reactionGrantGoAgain) link.hasGoAgain = true;
    if (fx.reactionGoAgainOnHit) link.goAgainOnHit = true;
    if (fx.reactionDraw) drawCards(state, playerIndex, fx.reactionDraw);
    if (fx.repriseDraw && hadHandDef) drawCards(state, playerIndex, fx.repriseDraw);
    if (fx.pummelDiscardOnHit) link.pummelDiscard = true;
    if (fx.reactionAdditionalWeaponSwing) {
      const weapon = player.weapons.find((w) => w.uid === link.attackCard.uid);
      if (weapon) weapon.extraSwings += 1;
      if (!player.turnFlags.noGoAgainThisTurn) player.actionPoints += 1;
    }
    if (fx.repriseBounceDefender && hadHandDef) {
      const idx = link.defendingCards.findIndex((d) => d.from === 'hand');
      if (idx >= 0) {
        const [bounced] = link.defendingCards.splice(idx, 1);
        state.players[1 - playerIndex].hand.push(bounced.card);
        addLog(
          state,
          `Rout Reprise returned ${getCardDef(state, bounced.card).name} to ${state.players[1 - playerIndex].name}'s hand!`,
          'trigger'
        );
      }
    }

    addLog(
      state,
      `${player.name} played Attack Reaction ${def.name}${addedPower ? ` (+${addedPower} Power)` : ''}.`,
      'reaction'
    );
  } else if (def.type === 'Defense Reaction') {
    link.defenseReactions.push(card);
    addLog(
      state,
      `${player.name} played Defense Reaction ${def.name} (+${def.defense} Defense).`,
      'reaction'
    );
    if (fx.cycleOnResolve && player.hand.length > 0) {
      const weakIdx = findWeakestCycleCardIndex(state, player);
      if (weakIdx >= 0) {
        const [cycled] = player.hand.splice(weakIdx, 1);
        player.deck.push(cycled);
        drawCards(state, playerIndex, 1);
        addLog(state, `${player.name} cycled 1 card with Sink Below.`, 'trigger');
      }
    }
    if (fx.opt && player.deck.length > 1) {
      const top = player.deck[0];
      const topDef = getCardDef(state, top);
      // Opt heuristic: keep high-value red/0-cost or reactions on top, sink redundant 3-cost blues if late
      if (topDef.pitch === 3 && (topDef.defense || 0) <= 2) {
        player.deck.push(player.deck.shift());
        addLog(state, `${player.name} Opted 1 to bottom with Fate Foreseen.`, 'trigger');
      }
    }
  }

  state.consecutivePasses = 0;
  state.reactionPriority = 1 - playerIndex;
  return state;
}

function handlePassReaction(state, playerIndex) {
  if (state.step !== 'REACTION' || state.reactionPriority !== playerIndex) return state;

  state.consecutivePasses += 1;
  if (state.consecutivePasses < 2) {
    state.reactionPriority = 1 - playerIndex;
    return state;
  }

  // Both players passed -> Damage & Resolution step!
  return resolveCombatLinkDamage(state);
}

function resolveCombatLinkDamage(state) {
  const link = getActiveChainLink(state);
  if (!link) {
    state.step = 'ACTION';
    return state;
  }

  const atkPlayer = state.players[link.attackerIndex];
  const defPlayer = state.players[1 - link.attackerIndex];
  const atkDef = getCardDef(state, link.attackCard);
  const fx = atkDef.effects || {};
  const totals = computeLinkTotals(state, link);

  link.resolved = true;
  link.netDamage = totals.netDamage;

  if (totals.netDamage > 0) {
    link.hit = true;
    defPlayer.life -= totals.netDamage;
    atkPlayer.turnFlags.consecutiveHits += 1;
    if (atkDef.type === 'Action') atkPlayer.turnFlags.attackActionsHitCount += 1;
    if (atkDef.type === 'Weapon') atkPlayer.turnFlags.weaponHitThisTurn = true;

    addLog(
      state,
      `${atkDef.name} HIT for ${totals.netDamage} damage! (${defPlayer.name} Life: ${Math.max(0, defPlayer.life)})`,
      'damage'
    );

    if (checkGameOver(state)) return state;

    // On-hit triggers
    if (fx.dawnbladeCounters) {
      link.attackCard.powerCounters += 1;
      atkPlayer.turnFlags.dawnbladeHitLastSwing = true;
      addLog(state, `Dawnblade gained a +1 power counter (now +${link.attackCard.powerCounters}).`, 'trigger');
    }

    // Dorinthea Hero ability: once per turn when weapon hits, swing again + 1 AP
    const heroDef = getCardDef(state, atkPlayer.hero);
    if (
      heroDef?.effects?.dorintheaDoubleSwing &&
      atkDef.type === 'Weapon' &&
      !atkPlayer.turnFlags.dorintheaTriggeredThisTurn
    ) {
      atkPlayer.turnFlags.dorintheaTriggeredThisTurn = true;
      link.attackCard.extraSwings += 1;
      if (!atkPlayer.turnFlags.noGoAgainThisTurn) atkPlayer.actionPoints += 1;
      addLog(state, `Dorinthea Ironsong triggers: Dawnblade may attack an additional time (+1 AP)!`, 'trigger');
    }

    // Command and Conquer: destroy defender Arsenal
    if (fx.destroyArsenalOnHit && defPlayer.arsenal) {
      const arsDef = getCardDef(state, defPlayer.arsenal);
      defPlayer.graveyard.push(defPlayer.arsenal);
      defPlayer.arsenal = null;
      addLog(state, `Command and Conquer destroyed ${defPlayer.name}'s Arsenal (${arsDef.name})!`, 'trigger');
    }

    // Draw on hit (Snatch / Combo / Steelblade Supremacy)
    if (link.drawOnHit > 0) {
      drawCards(state, link.attackerIndex, link.drawOnHit);
      addLog(state, `${atkPlayer.name} drew ${link.drawOnHit} card(s) on hit.`, 'trigger');
    }

    // Gain resources on hit
    if (link.gainResourceOnHit > 0) {
      atkPlayer.resources += link.gainResourceOnHit;
      addLog(state, `${atkPlayer.name} gained +${link.gainResourceOnHit} resource on hit.`, 'trigger');
    }

    // Runechants on hit (Nebula Blade / Arknight Ascendancy / Spellblade Assault / Mauvrion)
    if (link.runechantsOnHit > 0 || fx.nebulaBlade) {
      const gainedR = (link.runechantsOnHit || 0) + (fx.nebulaBlade ? 1 : 0);
      atkPlayer.runechants += gainedR;
      addLog(state, `${atkPlayer.name} created ${gainedR} Runechant(s) on hit (total: ${atkPlayer.runechants}).`, 'trigger');
    }

    // Pummel random discard
    if (link.pummelDiscard && defPlayer.hand.length > 0) {
      const rIdx = Math.floor(Math.random() * defPlayer.hand.length);
      const [disc] = defPlayer.hand.splice(rIdx, 1);
      defPlayer.graveyard.push(disc);
      addLog(state, `Pummel forced ${defPlayer.name} to discard ${getCardDef(state, disc).name}.`, 'trigger');
    }

    // Mask of Momentum: 3rd+ consecutive chain link to hit with attack action
    const hasMask = atkPlayer.equipment.some(
      (e) => !e.destroyed && getCardDef(state, e)?.effects?.maskOfMomentum
    );
    if (hasMask && atkDef.type === 'Action' && atkPlayer.turnFlags.consecutiveHits >= 3) {
      drawCards(state, link.attackerIndex, 1);
      addLog(state, `Mask of Momentum triggered on 3rd consecutive hit: ${atkPlayer.name} drew a card!`, 'trigger');
    }

    // Crush triggers (>= 4 damage)
    if (totals.netDamage >= 4) {
      if (link.crushDiscard > 0 && defPlayer.hand.length > 0) {
        const count = Math.min(link.crushDiscard, defPlayer.hand.length);
        for (let i = 0; i < count; i++) {
          const rIdx = Math.floor(Math.random() * defPlayer.hand.length);
          const [disc] = defPlayer.hand.splice(rIdx, 1);
          defPlayer.graveyard.push(disc);
        }
        addLog(state, `CRUSH! ${defPlayer.name} discarded ${count} card(s)!`, 'trigger');
      }
      if (fx.crushNoGoAgainNextTurn) {
        defPlayer.nextTurnEffects.noGoAgain = true;
        addLog(state, `CRUSH! ${defPlayer.name}'s attacks cannot gain Go Again next turn!`, 'trigger');
      }
      if (fx.crushWeakenNextAttack) {
        defPlayer.nextTurnEffects.weakenNextAttack += fx.crushWeakenNextAttack;
        addLog(state, `CRUSH! ${defPlayer.name}'s next attack gets -${fx.crushWeakenNextAttack} power!`, 'trigger');
      }
      if (fx.crushWeakenEquipment) {
        const eq = defPlayer.equipment.find((e) => !e.destroyed && getEffectiveDefense(state, defPlayer.index, e) > 0);
        if (eq) {
          eq.defenseCounters -= 1;
          addLog(state, `CRUSH! ${getCardDef(state, eq).name} received a -1 defense counter!`, 'trigger');
        }
      }
    }

    // Katsu Tutor check (once per turn when attack action hits and player has a card in hand to discard)
    if (
      heroDef?.effects?.katsuTutor &&
      atkDef.type === 'Action' &&
      !atkPlayer.turnFlags.katsuTriggeredThisTurn &&
      atkPlayer.hand.length > 0 &&
      atkPlayer.deck.some((c) => getCardDef(state, c)?.cost === 0)
    ) {
      atkPlayer.turnFlags.katsuTriggeredThisTurn = true;
      if (link.goAgainOnHit) link.hasGoAgain = true;
      if (link.hasGoAgain && !atkPlayer.turnFlags.noGoAgainThisTurn) {
        atkPlayer.actionPoints += 1;
        addLog(state, `Go Again granted +1 Action Point.`, 'action');
      }
      state.pendingKatsuTutor = { playerIndex: link.attackerIndex };
      state.step = 'KATSU_TUTOR';
      return state;
    }

    if (link.goAgainOnHit) link.hasGoAgain = true;
  } else {
    atkPlayer.turnFlags.consecutiveHits = 0;
    addLog(state, `${atkDef.name} was completely blocked (0 damage).`, 'defend');
  }

  // Resolution step Go Again
  if (link.hasGoAgain && !atkPlayer.turnFlags.noGoAgainThisTurn) {
    atkPlayer.actionPoints += 1;
    addLog(state, `Go Again granted +1 Action Point.`, 'action');
  }

  state.step = 'ACTION';
  return state;
}

function handleKatsuTutor(state, playerIndex, discardUid) {
  const player = state.players[playerIndex];
  const dIdx = player.hand.findIndex((c) => c.uid === discardUid);
  if (dIdx < 0) return state;

  const [discarded] = player.hand.splice(dIdx, 1);
  player.graveyard.push(discarded);

  const zeroIdx = player.deck.findIndex((c) => getCardDef(state, c)?.cost === 0);
  if (zeroIdx >= 0) {
    const [tutored] = player.deck.splice(zeroIdx, 1);
    player.hand.push(tutored);
    player.deck = shuffleArray(player.deck);
    addLog(
      state,
      `Katsu discarded ${getCardDef(state, discarded).name} to tutor ${getCardDef(state, tutored).name}!`,
      'trigger'
    );
  }
  state.pendingKatsuTutor = null;
  state.step = 'ACTION';
  return state;
}

export function closeCombatChain(state) {
  if (!state.chainOpen) return;

  for (const link of state.combatChain) {
    const atkPlayer = state.players[link.attackerIndex];
    const defPlayer = state.players[1 - link.attackerIndex];
    const atkDef = getCardDef(state, link.attackCard);

    if (atkDef.type !== 'Weapon') {
      atkPlayer.graveyard.push(link.attackCard);
    }
    for (const ar of link.attackReactions) {
      atkPlayer.graveyard.push(ar);
    }
    for (const dr of link.defenseReactions) {
      defPlayer.graveyard.push(dr);
    }
    for (const d of link.defendingCards) {
      if (d.from === 'hand') {
        defPlayer.graveyard.push(d.card);
      } else if (d.from === 'equipment') {
        const eq = defPlayer.equipment.find((e) => e.uid === d.card.uid);
        if (eq && !eq.destroyed) {
          const eqDef = getCardDef(state, eq);
          if (eqDef.effects?.bladeBreak) {
            eq.destroyed = true;
            defPlayer.graveyard.push({ ...eq });
            addLog(state, `${eqDef.name} was destroyed by Blade Break.`, 'defend');
          } else if (eqDef.effects?.battleworn) {
            eq.defenseCounters -= 1;
            if (eqDef.effects?.temper && getEffectiveDefense(state, defPlayer.index, eq) <= 0) {
              eq.destroyed = true;
              defPlayer.graveyard.push({ ...eq });
              addLog(state, `${eqDef.name} reached 0 defense and was destroyed (Temper).`, 'defend');
            } else {
              addLog(state, `${eqDef.name} received a -1 defense counter (${eqDef.effects?.temper ? 'Temper' : 'Battleworn'}).`, 'defend');
            }
          }
        }
      }
    }
  }

  state.combatChain = [];
  state.chainOpen = false;
  addLog(state, 'Combat chain closed.', 'info');
}

function handleEndTurn(state) {
  if (state.step !== 'ACTION') return state;
  if (state.chainOpen) closeCombatChain(state);

  const player = state.players[state.turnPlayer];

  // Dawnblade counter reset if it attacked this turn and missed on last swing
  if (player.turnFlags.dawnbladeAttackedThisTurn && !player.turnFlags.dawnbladeHitLastSwing) {
    for (const w of player.weapons) {
      if (getCardDef(state, w)?.effects?.dawnbladeCounters && w.powerCounters > 0) {
        w.powerCounters = 0;
        addLog(state, `Dawnblade failed to hit on its last swing — +1 power counters reset.`, 'trigger');
      }
    }
  }

  // Return Pitch Zone cards to bottom of Deck
  if (player.pitch.length > 0) {
    const count = player.pitch.length;
    while (player.pitch.length > 0) {
      player.deck.push(player.pitch.shift());
    }
    addLog(state, `${player.name} placed ${count} pitched card(s) on the bottom of the deck.`, 'pitch');
  }

  player.resources = 0;
  player.actionPoints = 0;

  // Arsenal opportunity if Arsenal empty and Hand non-empty
  if (!player.arsenal && player.hand.length > 0) {
    state.step = 'END_PHASE_ARSENAL';
    return state;
  }

  return finishEndPhase(state);
}

function handleSetArsenal(state, playerIndex, cardUid) {
  if (state.step !== 'END_PHASE_ARSENAL' || state.turnPlayer !== playerIndex) return state;
  const player = state.players[playerIndex];
  const idx = player.hand.findIndex((c) => c.uid === cardUid);
  if (idx < 0) return state;

  const [card] = player.hand.splice(idx, 1);
  player.arsenal = card;
  addLog(state, `${player.name} placed a card face-down into Arsenal.`, 'info');
  return finishEndPhase(state);
}

function finishEndPhase(state) {
  const activeIdx = state.turnPlayer;
  const drewActive = drawUpToIntellect(state, activeIdx);
  if (drewActive > 0) {
    addLog(state, `${state.players[activeIdx].name} drew ${drewActive} card(s) up to Intellect.`, 'info');
  }

  // Classic Constructed Turn 1 Rule: BOTH players draw up to Intellect at end of Turn 1!
  if (state.turnNumber === 1) {
    const otherIdx = 1 - activeIdx;
    const drewOther = drawUpToIntellect(state, otherIdx);
    if (drewOther > 0) {
      addLog(
        state,
        `Turn 1 Rule: ${state.players[otherIdx].name} also drew ${drewOther} card(s) up to Intellect.`,
        'info'
      );
    }
  }

  state.turnNumber += 1;
  state.turnPlayer = 1 - activeIdx;
  state.step = 'ACTION';
  beginTurnStartPhase(state, state.turnPlayer);
  return state;
}

function checkGameOver(state) {
  for (const p of state.players) {
    if (p.life <= 0) {
      p.life = 0;
      state.step = 'GAME_OVER';
      state.winner = 1 - p.index;
      state.winReason = `${state.players[state.winner].name} reduced ${p.name} to 0 Life!`;
      addLog(state, `GAME OVER — ${state.winReason}`, 'win');
      return true;
    }
  }
  return false;
}
