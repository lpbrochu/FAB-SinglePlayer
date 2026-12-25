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
    // Turn-scoped tracking
    turnFlags: createFreshTurnFlags(),
    // Cross-turn lingering effects applied to this player
    nextTurnEffects: {
      noGoAgain: false,
      weakenNextAttack: 0,
      noPowerBonuses: false,
      humbleNoAbilities: false,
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
    pendingCharge: null,  // { playerIndex, maxCharges, costRequired, action, returnStep, chargedCards, sourceType, equipUids }
    pendingSink: null,    // { playerIndex, sourceName, returnStep, nextPriority, resetPasses }
    pendingBowLoad: null, // { playerIndex, weaponUid }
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
  if (drawn > 0 && player.turnFlags) {
    player.turnFlags.cardsDrawnThisTurn = (player.turnFlags.cardsDrawnThisTurn || 0) + drawn;
  }
  return drawn;
}

function intimidateOpponent(state, sourcePlayerIndex) {
  const oppIndex = 1 - sourcePlayerIndex;
  const opp = state.players[oppIndex];
  if (opp.hand.length === 0) return;
  const rIdx = Math.floor(Math.random() * opp.hand.length);
  const [taken] = opp.hand.splice(rIdx, 1);
  opp.intimidated.push(taken);
  addLog(
    state,
    `Intimidate! ${opp.name} banished a random card from hand face-down until End of Turn (${opp.hand.length} left in hand).`,
    'trigger'
  );
}

function restoreIntimidatedCards(state) {
  for (const p of state.players) {
    if (p.intimidated && p.intimidated.length > 0) {
      const count = p.intimidated.length;
      while (p.intimidated.length > 0) {
        p.hand.push(p.intimidated.shift());
      }
      addLog(state, `${p.name} returned ${count} intimidated card(s) to hand.`, 'info');
    }
  }
}

function drawUpToIntellect(state, playerIndex) {
  const player = state.players[playerIndex];
  const baseInt = player.turnFlags?.tempIntellect ?? player.intellect;
  const needed = Math.max(0, baseInt - player.hand.length);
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
  if (p.nextTurnEffects.humbleNoAbilities) {
    p.turnFlags.humbleNoAbilitiesThisTurn = true;
    p.nextTurnEffects.humbleNoAbilities = false;
  }

  // Trigger start-of-turn Aura tokens (Agility, Might, Vigor) created from Clash / effects
  if (p.agilityTokens > 0) {
    p.turnFlags.agilityGoAgainPending = true;
    p.agilityTokens = 0;
    addLog(state, `${p.name}'s Agility token popped: next attack this turn gains Go Again!`, 'trigger');
  }
  if (p.mightTokens > 0) {
    p.turnFlags.mightBonusPending += p.mightTokens;
    addLog(state, `${p.name}'s Might token(s) popped: next attack this turn gains +${p.mightTokens} Power!`, 'trigger');
    p.mightTokens = 0;
  }
  if (p.vigorTokens > 0) {
    p.resources += p.vigorTokens;
    addLog(state, `${p.name}'s Vigor token(s) popped: gained +${p.vigorTokens} Resource!`, 'trigger');
    p.vigorTokens = 0;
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

export function getCardPowerOutsideChain(state, playerIndex, cardInst) {
  const def = getCardDef(state, cardInst);
  if (!def || def.power == null) return 0;
  let power = def.power;
  const owner = state.players[playerIndex];
  const heroDef = owner ? getCardDef(state, owner.hero) : null;
  if (
    heroDef?.effects?.kayoPowerBonus &&
    !owner.turnFlags?.humbleNoAbilitiesThisTurn &&
    def.type === 'Action' &&
    def.subtypes?.includes('Attack')
  ) {
    power += heroDef.effects.kayoPowerBonus;
  }
  return power;
}

function handleDiscardedCard(state, playerIndex, card, { isRandom = false } = {}) {
  const player = state.players[playerIndex];
  const def = getCardDef(state, card);
  const effPower = getCardPowerOutsideChain(state, playerIndex, card);
  const isSix = effPower >= 6;

  if (isRandom && def?.effects?.reincarnateOnRandomDiscard) {
    player.deck.push(card);
    addLog(state, `${def.name} was discarded at random — put on the bottom of ${player.name}'s deck!`, 'trigger');
  } else {
    player.graveyard.push(card);
    if (def?.effects?.beastWithin) {
      triggerBeastWithin(state, playerIndex);
    }
  }

  addLog(
    state,
    `${player.name} discarded ${def?.name || 'a card'}${isRandom ? ' at random' : ''}${isSix ? ' (6+ Power!)' : ''}.`,
    'trigger'
  );

  if (isSix) {
    player.turnFlags.discardedSixPlusThisTurn = true;
    if (isRandom) player.turnFlags.discardedRandomSixPlusThisTurn = true;

    const heroDef = getCardDef(state, player.hero);
    if (!player.turnFlags.humbleNoAbilitiesThisTurn) {
      if (heroDef?.effects?.rhinarHero) {
        intimidateOpponent(state, playerIndex);
      }
      if (
        heroDef?.effects?.kayoPowerBonus &&
        state.turnPlayer === playerIndex &&
        !player.turnFlags.kayoMightCreatedThisTurn
      ) {
        player.turnFlags.kayoMightCreatedThisTurn = true;
        player.mightTokens = (player.mightTokens || 0) + 1;
        addLog(state, `Kayo, Armed and Dangerous: first 6+ discard this turn — created a Might token!`, 'trigger');
      }
    }
  }

  return isSix;
}

function triggerBeastWithin(state, playerIndex) {
  const player = state.players[playerIndex];
  const maxFlips = Math.min(player.deck.length, 20);
  for (let i = 0; i < maxFlips; i++) {
    if (player.life <= 1 || player.deck.length === 0) break;
    const top = player.deck.shift();
    const topDef = getCardDef(state, top);
    const pwr = getCardPowerOutsideChain(state, playerIndex, top);
    player.life -= 1;
    if (pwr >= 6) {
      player.hand.push(top);
      addLog(
        state,
        `Beast Within: banished ${i + 1} card(s) (-${i + 1} Life), hit ${topDef.name} (${pwr} Power) and put it into hand!`,
        'trigger'
      );
      return;
    }
    player.banished.push(top);
  }
  addLog(state, `Beast Within resolved (stopped safely).`, 'info');
}

function awardClashToken(state, winnerIndex, rewardType, sourceName) {
  const winner = state.players[winnerIndex];
  if (rewardType === 'agility') {
    winner.agilityTokens = (winner.agilityTokens || 0) + 1;
    addLog(state, `Clash (${sourceName}): ${winner.name} wins and creates an Agility token!`, 'trigger');
  } else if (rewardType === 'might') {
    winner.mightTokens = (winner.mightTokens || 0) + 1;
    addLog(state, `Clash (${sourceName}): ${winner.name} wins and creates a Might token!`, 'trigger');
  } else if (rewardType === 'vigor') {
    winner.vigorTokens = (winner.vigorTokens || 0) + 1;
    addLog(state, `Clash (${sourceName}): ${winner.name} wins and creates a Vigor token!`, 'trigger');
  } else if (rewardType === 'seismic_surge') {
    winner.seismicSurges = (winner.seismicSurges || 0) + 1;
    addLog(state, `Clash (${sourceName}): ${winner.name} wins and creates a Seismic Surge token!`, 'trigger');
  }
}

function resolveClash(state, initiatorIndex, sourceName, rewardType, attackCard = null) {
  const oppIndex = 1 - initiatorIndex;
  const pA = state.players[initiatorIndex];
  const pB = state.players[oppIndex];
  const cardA = pA.deck[0] || null;
  const cardB = pB.deck[0] || null;
  const defA = cardA ? getCardDef(state, cardA) : null;
  const defB = cardB ? getCardDef(state, cardB) : null;
  const pwrA = cardA ? getCardPowerOutsideChain(state, initiatorIndex, cardA) : 0;
  const pwrB = cardB ? getCardPowerOutsideChain(state, oppIndex, cardB) : 0;

  const labelA = defA ? `${defA.name} (${pwrA} Power)` : 'no card (0)';
  const labelB = defB ? `${defB.name} (${pwrB} Power)` : 'no card (0)';
  addLog(
    state,
    `CLASH (${sourceName})! ${pA.name} reveals ${labelA} vs ${pB.name}'s ${labelB}.`,
    'trigger'
  );

  if (pwrA === pwrB) {
    addLog(state, `Clash (${sourceName}) is a tie — no winner.`, 'info');
    return null;
  }

  const winnerIndex = pwrA > pwrB ? initiatorIndex : oppIndex;
  if (rewardType === 'grindstone') {
    if (winnerIndex === initiatorIndex && pB.deck.length > 0) {
      const milled = pB.deck.shift();
      pB.graveyard.push(milled);
      addLog(state, `Clash (${sourceName}): ${pA.name} wins — destroyed top card of ${pB.name}'s deck (${getCardDef(state, milled).name}).`, 'trigger');
    } else if (winnerIndex === oppIndex && attackCard) {
      attackCard.powerCounters = (attackCard.powerCounters || 0) - 1;
      addLog(state, `Clash (${sourceName}): ${pB.name} wins — ${sourceName} gets a -1 power counter.`, 'trigger');
    }
    return winnerIndex;
  }

  awardClashToken(state, winnerIndex, rewardType, sourceName);
  return winnerIndex;
}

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

function canAffordWithExtraDiscard(player, state, cost, excludeUids = []) {
  const excluded = new Set(excludeUids);
  for (const c of player.hand) {
    if (excluded.has(c.uid)) continue;
    if (getMaxPitchResources(player, state, [...excludeUids, c.uid]) >= cost) {
      return true;
    }
  }
  return false;
}

export function getWeaponCost(state, playerIndex, weaponInst) {
  const wDef = getCardDef(state, weaponInst);
  if (!wDef) return 0;
  let cost = wDef.cost || 0;
  const player = state.players[playerIndex];
  const heroDef = getCardDef(state, player.hero);
  if (
    heroDef?.effects?.kassaiHero &&
    wDef.subtypes?.includes('Sword') &&
    player.turnFlags.cardsDrawnThisTurn > 0
  ) {
    cost = Math.max(0, cost - 1);
  }
  return cost;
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
  if (def.pitch === 2 && player.turnFlags.yellowCostReduction > 0) {
    cost = Math.max(0, cost - player.turnFlags.yellowCostReduction);
  }
  if (
    def.type === 'Action' &&
    def.subtypes?.includes('Attack') &&
    player.turnFlags.sixPlusCostReduction > 0 &&
    getCardPowerOutsideChain(state, playerIndex, cardInst) >= 6
  ) {
    cost = Math.max(0, cost - player.turnFlags.sixPlusCostReduction);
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
  if (atkDef?.effects?.weaponBonusIfCharged && atkPlayer.turnFlags.chargedThisTurn > 0) {
    power += atkDef.effects.weaponBonusIfCharged;
  }
  if (atkDef?.type === 'Weapon' && atkPlayer.turnFlags.luminaAscensions > 0) {
    power += atkPlayer.turnFlags.luminaAscensions;
  }
  if (atkPlayer.turnFlags.vanguardBonusThisChain > 0) {
    power += atkPlayer.turnFlags.vanguardBonusThisChain;
  }
  if (atkDef?.effects?.piercing && link.defendingCards.some((d) => d.from === 'equipment')) {
    power += atkDef.effects.piercing;
  }
  if (atkDef?.effects?.cintariSaber) {
    const defendedByAtk = link.defendingCards.some((d) => {
      const dd = getCardDef(state, d.card);
      return dd?.type === 'Action' && dd?.subtypes?.includes('Attack');
    });
    if (defendedByAtk) power += 1;
  }
  if (atkDef?.effects?.titansFist) {
    if (atkPlayer.pitch.some((c) => (getCardDef(state, c)?.cost || 0) >= 3)) power += 1;
  }
  if (atkDef?.effects?.highRiser && atkPlayer.turnFlags.cardsDrawnThisTurn > 0) {
    power += 1;
  }
  if (atkDef?.effects?.rotwoodReaper && (atkPlayer.turnFlags.nonAttackActionsPlayed > 0 || atkPlayer.runechants > 0)) {
    power += 2;
  }
  if (atkDef?.effects?.rompingClub && atkPlayer.turnFlags.discardedSixPlusThisTurn) {
    power += 1;
  }
  if (atkDef?.effects?.galaxxiBlack && (atkPlayer.turnFlags.nonAttackActionsPlayed > 0 || atkPlayer.banished.length > 0)) {
    power += 2;
  }
  // Ser Boltyn static: if charged this turn, attacks get +1 while defended by an attack action card
  const atkHeroDef = getCardDef(state, atkPlayer.hero);
  if (atkHeroDef?.effects?.boltynHero && atkPlayer.turnFlags.chargedThisTurn > 0) {
    const defendedByAttackAction = link.defendingCards.some((d) => {
      const dd = getCardDef(state, d.card);
      return dd?.type === 'Action' && dd?.subtypes?.includes('Attack');
    });
    if (defendedByAttackAction) power += 1;
  }

  let defense = link.bonusDefense || 0;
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

  if (state.step === 'SINK_CARD') {
    if (state.pendingSink?.playerIndex !== playerIndex) return [];
    const actions = [{ type: 'SKIP_SINK' }];
    for (const card of player.hand) {
      actions.push({ type: 'SINK_TO_BOTTOM', cardUid: card.uid });
    }
    return actions;
  }

  if (state.step === 'LOAD_ARROW') {
    if (state.pendingBowLoad?.playerIndex !== playerIndex) return [];
    const actions = [];
    for (const card of player.hand) {
      if (getCardDef(state, card)?.subtypes?.includes('Arrow')) {
        actions.push({ type: 'LOAD_ARROW_CARD', cardUid: card.uid });
      }
    }
    return actions.length > 0 ? actions : [{ type: 'SKIP_BOW_LOAD' }];
  }

  if (state.step === 'CHARGE_SOUL') {
    if (state.pendingCharge?.playerIndex !== playerIndex) return [];
    const pc = state.pendingCharge;
    const actions = [{ type: 'DONE_CHARGE' }];
    if (pc.chargedCards.length < pc.maxCharges) {
      for (const card of player.hand) {
        // Ensure charging this card still leaves enough pitchable resources to pay the card's cost
        if (getMaxPitchResources(player, state, [card.uid]) >= (pc.costRequired || 0)) {
          actions.push({ type: 'CHARGE_CARD', cardUid: card.uid });
        }
      }
    }
    return actions;
  }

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
      // Ser Boltyn Hero Attack Reaction: Banish a card from soul -> target attack with power > base gains Go Again
      const heroDef = getCardDef(state, player.hero);
      if (heroDef?.effects?.boltynHero && player.soul.length > 0 && !link.hasGoAgain) {
        const totals = computeLinkTotals(state, link);
        const basePower = getCardDef(state, link.attackCard)?.power || 0;
        if (totals.power > basePower) {
          actions.push({ type: 'ACTIVATE_HERO_REACTION' });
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
      if (def?.type === 'Instant') {
        const cost = getCardCost(state, playerIndex, card, from);
        const exclude = from === 'hand' ? [card.uid] : [];
        if (getMaxPitchResources(player, state, exclude) >= cost) {
          actions.push({ type: 'PLAY_ACTION_CARD', cardUid: card.uid, from });
        }
      } else if (from === 'hand' && def?.effects?.windupToken) {
        actions.push({ type: 'DISCARD_WINDUP', cardUid: card.uid });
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
        if (def.effects?.requiresBoostsThisTurn && player.turnFlags.boostsThisTurn < def.effects.requiresBoostsThisTurn) {
          continue;
        }
        if (def.effects?.requiresDiscardedSixPlusThisTurn && !player.turnFlags.discardedSixPlusThisTurn) {
          continue;
        }
        const cost = getCardCost(state, playerIndex, card, from);
        const exclude = from === 'hand' ? [card.uid] : [];
        if (def.effects?.discardRandomCard) {
          if (canAffordWithExtraDiscard(player, state, cost, exclude)) {
            actions.push({ type: 'PLAY_ACTION_CARD', cardUid: card.uid, from });
          }
          continue;
        }
        if (getMaxPitchResources(player, state, exclude) >= cost) {
          actions.push({ type: 'PLAY_ACTION_CARD', cardUid: card.uid, from });
        }
      }

      // Weapons (physical attacks, bows, or arcane/amp staffs)
      for (const w of player.weapons) {
        const def = getCardDef(state, w);
        if (def?.effects?.isInstantWeapon) continue; // Handled below (0 AP)
        const maxSwings = (def?.effects?.twicePerTurn ? 2 : 1) + (w.extraSwings || 0);
        if (w.usedThisTurn < maxSwings) {
          if (def?.effects?.bowLoadArrow) {
            if (player.arsenal || !player.hand.some((c) => getCardDef(state, c)?.subtypes?.includes('Arrow'))) {
              continue;
            }
          } else if (def?.power == null && !def?.effects?.dealArcane && !def?.effects?.ampArcane) {
            continue;
          }
          const cost = getWeaponCost(state, playerIndex, w);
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
      } else if (
        heroDef?.effects?.azaleaHero &&
        !player.turnFlags.azaleaUsedThisTurn &&
        player.arsenal &&
        player.deck.length > 0
      ) {
        actions.push({ type: 'ACTIVATE_HERO' });
      }

      // Equipment Actions
      for (const eq of player.equipment) {
        if (eq.destroyed) continue;
        const eqDef = getCardDef(state, eq);
        const ea = eqDef?.effects?.equipAction;
        if (!ea) continue;
        if (ea.oncePerTurn && eq.usedThisTurn > 0) continue;
        if (ea.banishSoul && player.soul.length < ea.banishSoul) continue;
        if (ea.requiresWeaponHit && !player.turnFlags.weaponHitThisTurn) continue;
        if (ea.requiresBoostThisTurn && player.turnFlags.boostsThisTurn < 1) continue;
        if (ea.requiresRandomDiscardSixPlus && !player.turnFlags.discardedRandomSixPlusThisTurn) continue;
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

    // Instant Weapons (Voltaire, Shiver, Barbed Castaway, Crucible of Aetherweave, Waning Moon, Aphrodias, Volzar) cost 0 AP!
    for (const w of player.weapons) {
      const def = getCardDef(state, w);
      if (!def?.effects?.isInstantWeapon) continue;
      const maxSwings = (def?.effects?.twicePerTurn ? 2 : 1) + (w.extraSwings || 0);
      if (w.usedThisTurn >= maxSwings) continue;
      if (def.effects?.bowLoadArrow) {
        if (player.arsenal || !player.hand.some((c) => getCardDef(state, c)?.subtypes?.includes('Arrow'))) {
          continue;
        }
      } else if (def.power == null && !def.effects?.dealArcane && !def.effects?.ampArcane) {
        continue;
      }
      const cost = getWeaponCost(state, playerIndex, w);
      if (getMaxPitchResources(player, state) >= cost) {
        actions.push({ type: 'ATTACK_WEAPON', cardUid: w.uid });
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
    case 'SINK_TO_BOTTOM':
      return handleSinkCard(next, playerIndex, action.cardUid);
    case 'SKIP_SINK':
      return handleSkipSink(next, playerIndex);
    case 'LOAD_ARROW_CARD':
      return handleLoadArrowCard(next, playerIndex, action.cardUid);
    case 'SKIP_BOW_LOAD':
      next.pendingBowLoad = null;
      next.step = 'ACTION';
      return next;
    case 'DISCARD_WINDUP':
      return handleDiscardWindup(next, playerIndex, action.cardUid);
    case 'CHARGE_CARD':
      return handleChargeCard(next, playerIndex, action.cardUid);
    case 'DONE_CHARGE':
      return finishChargeSoul(next);
    case 'PITCH_CARD':
      return handlePitchCard(next, playerIndex, action.cardUid);
    case 'CANCEL_PAYMENT':
      return handleCancelPayment(next);
    case 'ACTIVATE_TUNIC':
      return handleActivateTunic(next, playerIndex, action.cardUid);
    case 'ACTIVATE_HERO_REACTION':
      return handleActivateHeroReaction(next, playerIndex);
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

function handleSinkCard(state, playerIndex, cardUid) {
  const ps = state.pendingSink;
  if (!ps || ps.playerIndex !== playerIndex) return state;
  const player = state.players[playerIndex];
  const idx = player.hand.findIndex((c) => c.uid === cardUid);
  if (idx < 0) return state;

  const [sunk] = player.hand.splice(idx, 1);
  player.deck.push(sunk);
  const drew = drawCards(state, playerIndex, 1);
  addLog(
    state,
    `${player.name} put ${getCardDef(state, sunk).name} on the bottom of their deck${drew ? ' and drew a card' : ''} (${ps.sourceName}).`,
    'trigger'
  );
  return resumeAfterSink(state);
}

function handleSkipSink(state, playerIndex) {
  const ps = state.pendingSink;
  if (!ps || ps.playerIndex !== playerIndex) return state;
  addLog(state, `${state.players[playerIndex].name} chose not to put a card on bottom (${ps.sourceName}).`, 'info');
  return resumeAfterSink(state);
}

function resumeAfterSink(state) {
  const ps = state.pendingSink;
  state.pendingSink = null;
  if (ps.resetPasses) state.consecutivePasses = 0;
  if (ps.nextPriority != null) state.reactionPriority = ps.nextPriority;
  state.step = ps.returnStep;
  return state;
}

function applyBowLoadArrow(state, playerIndex, weapon, arrowCard) {
  const player = state.players[playerIndex];
  const wDef = getCardDef(state, weapon);
  const aDef = getCardDef(state, arrowCard);
  player.arsenal = arrowCard;
  addLog(state, `${player.name} loaded ${aDef.name} into Arsenal with ${wDef.name}!`, 'action');

  if (wDef?.effects?.bowDrawOnLoad) {
    drawCards(state, playerIndex, wDef.effects.bowDrawOnLoad);
    addLog(state, `${wDef.name}: ${player.name} drew a card!`, 'trigger');
  }
  if (wDef?.effects?.bowArrowPowerBonus) {
    player.turnFlags.nextArrowBuff.power += wDef.effects.bowArrowPowerBonus;
  }
  if (wDef?.effects?.bowArrowGoAgain) {
    player.turnFlags.nextArrowBuff.goAgain = true;
  }
  if (!wDef?.effects?.isInstantWeapon && wDef?.effects?.goAgain && !player.turnFlags.noGoAgainThisTurn) {
    player.actionPoints += 1;
  }
  state.pendingBowLoad = null;
  state.step = 'ACTION';
  return state;
}

function handleDiscardWindup(state, playerIndex, cardUid) {
  const player = state.players[playerIndex];
  const idx = player.hand.findIndex((c) => c.uid === cardUid);
  if (idx < 0) return state;
  const [card] = player.hand.splice(idx, 1);
  const def = getCardDef(state, card);
  const token = def?.effects?.windupToken;
  if (!token) return state;

  handleDiscardedCard(state, playerIndex, card, { isRandom: false });
  if (token === 'agility') {
    player.agilityTokens = (player.agilityTokens || 0) + 1;
    addLog(state, `${def.name}: created an Agility token!`, 'trigger');
  } else if (token === 'might') {
    player.mightTokens = (player.mightTokens || 0) + 1;
    addLog(state, `${def.name}: created a Might token!`, 'trigger');
  } else if (token === 'vigor') {
    player.vigorTokens = (player.vigorTokens || 0) + 1;
    addLog(state, `${def.name}: created a Vigor token!`, 'trigger');
  }
  return state;
}

function handleLoadArrowCard(state, playerIndex, cardUid) {
  const pb = state.pendingBowLoad;
  if (!pb || pb.playerIndex !== playerIndex) return state;
  const player = state.players[playerIndex];
  const idx = player.hand.findIndex((c) => c.uid === cardUid);
  if (idx < 0) return state;
  const weapon = player.weapons.find((w) => w.uid === pb.weaponUid);
  const [arrowCard] = player.hand.splice(idx, 1);
  return applyBowLoadArrow(state, playerIndex, weapon, arrowCard);
}

function handleChargeCard(state, playerIndex, cardUid) {
  const pc = state.pendingCharge;
  if (!pc || pc.playerIndex !== playerIndex) return state;

  const player = state.players[playerIndex];
  const idx = player.hand.findIndex((c) => c.uid === cardUid);
  if (idx < 0) return state;
  if (getMaxPitchResources(player, state, [cardUid]) < (pc.costRequired || 0)) return state;

  const [charged] = player.hand.splice(idx, 1);
  const def = getCardDef(state, charged);
  player.soul.push(charged);
  player.turnFlags.chargedThisTurn += 1;
  pc.chargedCards.push(charged);

  addLog(state, `${player.name} charged ${def.name} into their Soul (Soul: ${player.soul.length}).`, 'trigger');

  // Solflare triggers when charged to soul
  if (def?.effects?.solflareDefenseBonus) {
    player.turnFlags.solflareDefenseBonus += def.effects.solflareDefenseBonus;
    addLog(state, `Solflare (${def.name}): Next action card defending this turn gets +1 Defense.`, 'trigger');
  }
  if (def?.effects?.solflareResourceOnHit) {
    player.turnFlags.solflareResourceOnHit += def.effects.solflareResourceOnHit;
    addLog(state, `Solflare (${def.name}): Next time you hit this turn, gain +1 resource.`, 'trigger');
  }

  // Check if max charges reached or no more chargeable cards remain
  const canChargeMore =
    pc.chargedCards.length < pc.maxCharges &&
    player.hand.some((c) => getMaxPitchResources(player, state, [c.uid]) >= (pc.costRequired || 0));

  if (!canChargeMore) {
    return finishChargeSoul(state);
  }
  return state;
}

function finishChargeSoul(state) {
  const pc = state.pendingCharge;
  if (!pc) return state;
  state.pendingCharge = null;

  const player = state.players[pc.playerIndex];
  const chargedYellow = pc.chargedCards.some((c) => getCardDef(state, c)?.pitch === 2);
  const chargedLightCount = pc.chargedCards.filter((c) => {
    const d = getCardDef(state, c);
    return d?.subtypes?.includes('Light') || d?.class === 'Light';
  }).length;

  if (pc.sourceType === 'defend_equip') {
    const eq = player.equipment.find((e) => e.uid === pc.equipUid);
    const eqDef = getCardDef(state, eq);
    if (chargedYellow && eqDef?.effects) {
      if (eqDef.effects.chargeYellowDraw) {
        drawCards(state, pc.playerIndex, eqDef.effects.chargeYellowDraw);
        addLog(state, `${eqDef.name}: Yellow card charged — ${player.name} drew a card!`, 'trigger');
      }
      if (eqDef.effects.chargeYellowCourage) {
        player.courageTokens += eqDef.effects.chargeYellowCourage;
        addLog(state, `${eqDef.name}: Yellow card charged — created a Courage token!`, 'trigger');
      }
      if (eqDef.effects.chargeYellowQuicken) {
        player.quickenTokens += eqDef.effects.chargeYellowQuicken;
        addLog(state, `${eqDef.name}: Yellow card charged — created a Quicken token!`, 'trigger');
      }
    }
    state.step = 'REACTION';
    state.reactionPriority = state.turnPlayer;
    state.consecutivePasses = 0;
    return state;
  }

  // Resume playing the card that triggered Charge
  const action = pc.action;
  action._chargedCount = pc.chargedCards.length;
  action._chargedYellow = chargedYellow;
  action._chargedLightCount = chargedLightCount;

  state.step = pc.returnStep;
  if (player.resources >= pc.costRequired) {
    return executePaidAction(state, pc.playerIndex, action, pc.costRequired);
  }

  state.pendingPayment = {
    playerIndex: pc.playerIndex,
    costRequired: pc.costRequired,
    action,
    returnStep: pc.returnStep,
    pitchedCount: 0,
  };
  state.step = 'PAY_COST';
  return state;
}

function handleActivateHeroReaction(state, playerIndex) {
  if (state.step !== 'REACTION' || state.reactionPriority !== playerIndex) return state;
  const player = state.players[playerIndex];
  const link = getActiveChainLink(state);
  const heroDef = getCardDef(state, player.hero);
  if (!link || !heroDef?.effects?.boltynHero || player.soul.length === 0) return state;

  const totals = computeLinkTotals(state, link);
  const basePower = getCardDef(state, link.attackCard)?.power || 0;
  if (totals.power <= basePower) return state;

  const banished = player.soul.pop();
  player.banished.push(banished);
  link.hasGoAgain = true;
  state.consecutivePasses = 0;
  state.reactionPriority = 1 - playerIndex;
  addLog(
    state,
    `${heroDef.name} banished ${getCardDef(state, banished).name} from Soul: ${getCardDef(state, link.attackCard).name} gains Go Again!`,
    'reaction'
  );
  return state;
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

  // Check if the played card has an optional "charge your soul" additional cost
  if (action._stagedCard) {
    const stagedDef = getCardDef(state, action._stagedCard);
    const chargeSpec = stagedDef?.effects?.chargeSoul;
    if (chargeSpec && player.hand.some((c) => getMaxPitchResources(player, state, [c.uid]) >= cost)) {
      state.pendingCharge = {
        playerIndex,
        maxCharges: chargeSpec === 'any' ? 99 : Number(chargeSpec),
        costRequired: cost,
        action,
        returnStep: state.step,
        chargedCards: [],
        sourceType: 'play',
        equipUid: null,
      };
      state.step = 'CHARGE_SOUL';
      return state;
    }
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
    return getWeaponCost(state, playerIndex, w);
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

    const hadRedBefore = player.turnFlags.redCardsPlayedThisTurn > 0;
    if (def.pitch === 1) {
      player.turnFlags.redCardsPlayedThisTurn += 1;
    }

    // Additional cost: discard a random card (Brute: Bloodrush Bellow, Savage Beatdown, Savage Feast, Wrecker Romp, etc.)
    let discardedSixPlusNow = false;
    if (def.effects?.discardRandomCard && player.hand.length > 0) {
      const rIdx = Math.floor(Math.random() * player.hand.length);
      const [disc] = player.hand.splice(rIdx, 1);
      discardedSixPlusNow = handleDiscardedCard(state, playerIndex, disc, { isRandom: true });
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
      return resolveNonAttackAction(state, playerIndex, card, def, { discardedSixPlusNow });
    }

    // Attack Action Card!
    if (def.class === 'Guardian' && player.seismicSurges > 0) {
      player.seismicSurges = 0; // Seismic Surge consumed
    }
    player.turnFlags.attackActionsPlayed += 1;
    return declareAttack(state, playerIndex, card, {
      chargedCount: action._chargedCount || 0,
      chargedYellow: Boolean(action._chargedYellow),
      chargedLightCount: action._chargedLightCount || 0,
      fromZone: action.from,
      hadRedBefore,
      discardedSixPlusNow,
    });
  }

  if (action.type === 'ATTACK_WEAPON') {
    const weapon = player.weapons.find((w) => w.uid === action.cardUid);
    if (!weapon) return state;
    const wDef = getCardDef(state, weapon);
    if (!wDef?.effects?.isInstantWeapon) {
      player.actionPoints = Math.max(0, player.actionPoints - 1);
    }
    weapon.usedThisTurn += 1;

    // Ranger Bow: load an Arrow from hand into empty Arsenal
    if (wDef?.effects?.bowLoadArrow) {
      const arrows = player.hand.filter((c) => getCardDef(state, c)?.subtypes?.includes('Arrow'));
      if (arrows.length === 0) return state;
      if (arrows.length === 1) {
        const idx = player.hand.findIndex((c) => c.uid === arrows[0].uid);
        const [arrowCard] = player.hand.splice(idx, 1);
        return applyBowLoadArrow(state, playerIndex, weapon, arrowCard);
      }
      state.pendingBowLoad = { playerIndex, weaponUid: weapon.uid };
      state.step = 'LOAD_ARROW';
      return state;
    }

    // Amp-only Staffs (Crucible of Aetherweave, Staff of Verdant Shoots, Volzar)
    if (wDef?.power == null && !wDef?.effects?.dealArcane && wDef?.effects?.ampArcane) {
      player.turnFlags.ampArcane += wDef.effects.ampArcane;
      if (!wDef.effects.isInstantWeapon && wDef.effects.goAgain && !player.turnFlags.noGoAgainThisTurn) {
        player.actionPoints += 1;
      }
      addLog(state, `${player.name} activated ${wDef.name}: Amp +${wDef.effects.ampArcane} Arcane!`, 'action');
      return state;
    }

    if (wDef?.power == null && wDef?.effects?.dealArcane) {
      const totalArc = wDef.effects.dealArcane + (player.turnFlags.ampArcane || 0);
      player.turnFlags.ampArcane = 0;
      addLog(state, `${player.name} activated ${wDef.name} for ${totalArc} Arcane damage!`, 'arcane');
      return triggerArcaneDamage(state, playerIndex, 1 - playerIndex, totalArc, wDef.name, {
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
    const heroDef = getCardDef(state, player.hero);
    if (heroDef?.effects?.azaleaHero) {
      if (!player.arsenal || player.deck.length === 0) return state;
      player.actionPoints = Math.max(0, player.actionPoints - 1);
      if (!player.turnFlags.noGoAgainThisTurn) player.actionPoints += 1;
      player.turnFlags.azaleaUsedThisTurn = true;

      const oldArs = player.arsenal;
      player.deck.push(oldArs);
      const topCard = player.deck.shift();
      const topDef = getCardDef(state, topCard);
      if (topDef?.subtypes?.includes('Arrow')) {
        player.arsenal = topCard;
        player.turnFlags.nextArrowBuff.dominate = true;
        addLog(
          state,
          `Azalea cycled ${getCardDef(state, oldArs).name} -> revealed ${topDef.name} (Arrow) into Arsenal with Dominate!`,
          'trigger'
        );
      } else {
        player.deck.unshift(topCard);
        player.arsenal = null;
        addLog(
          state,
          `Azalea cycled ${getCardDef(state, oldArs).name} to bottom of deck (top card was not an Arrow).`,
          'info'
        );
      }
      return state;
    }

    if (state.chainOpen) closeCombatChain(state);
    player.actionPoints = Math.max(0, player.actionPoints - 1);
    const ha = heroDef.effects.heroAction;
    if (ha.goAgain && !player.turnFlags.noGoAgainThisTurn) player.actionPoints += 1;
    if (ha.grantDominate) {
      player.turnFlags.nextAttackBuffs.push({
        minCost: ha.nextAttackMinCost || 0,
        dominate: true,
        power: 0,
      });
    }
    addLog(state, `${player.name} activated ${heroDef.name}: Next Cost ${ha.nextAttackMinCost}+ attack gains Dominate.`, 'action');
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
    if (ea.banishSoul && player.soul.length >= ea.banishSoul) {
      for (let i = 0; i < ea.banishSoul; i++) {
        player.banished.push(player.soul.pop());
      }
    }
    if (ea.yellowCostReduction) {
      player.turnFlags.yellowCostReduction += ea.yellowCostReduction;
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
    if (ea.ampArcane) {
      player.turnFlags.ampArcane += ea.ampArcane;
    }
    if (ea.grantNextLowAttackGoAgain) {
      player.turnFlags.grantNextLowAttackGoAgain = true;
    }
    if (ea.gainActionPoint && !player.turnFlags.noGoAgainThisTurn) {
      player.actionPoints += ea.gainActionPoint;
    }
    if (ea.nextArrowPowerBonus) {
      player.turnFlags.nextArrowBuff.power += ea.nextArrowPowerBonus;
    }
    if (ea.sixPlusCostReduction) {
      player.turnFlags.sixPlusCostReduction += ea.sixPlusCostReduction;
    }
    if (ea.createMight) {
      player.mightTokens = (player.mightTokens || 0) + ea.createMight;
      addLog(state, `${eqDef.name}: created ${ea.createMight} Might token(s)!`, 'trigger');
    }
    if (ea.rollResources) {
      const roll = Math.floor(Math.random() * 6) + 1;
      const gained = Math.floor(roll / 2);
      player.resources += gained;
      addLog(state, `${eqDef.name}: rolled a ${roll} — gained +${gained} Resource(s)!`, 'trigger');
    }
    if (ea.rollActionPoints) {
      const roll = Math.floor(Math.random() * 6) + 1;
      const gained = Math.floor(roll / 2);
      if (!player.turnFlags.noGoAgainThisTurn) player.actionPoints += gained;
      addLog(state, `${eqDef.name}: rolled a ${roll} — gained +${gained} Action Point(s)!`, 'trigger');
    }
    if (ea.rollIntellect) {
      const roll = Math.floor(Math.random() * 6) + 1;
      player.turnFlags.tempIntellect = roll;
      addLog(state, `${eqDef.name}: rolled a ${roll} — base Intellect is ${roll} until end of turn!`, 'trigger');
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

function resolveNonAttackAction(state, playerIndex, card, def, extraMeta = {}) {
  const player = state.players[playerIndex];
  const fx = def.effects || {};
  const pitchIdx = (def.pitch || 1) - 1;

  addLog(state, `${player.name} played ${def.name} (${PITCH_COLOR[def.pitch] || def.type}).`, 'action');

  if (fx.bloodrushBellow) {
    player.turnFlags.bruteAttackBonusThisTurn += 2;
    if (extraMeta.discardedSixPlusNow) {
      drawCards(state, playerIndex, 2);
      if (!player.turnFlags.noGoAgainThisTurn) player.actionPoints += 1;
      addLog(state, `Bloodrush Bellow discarded 6+ power: Brute attacks get +2 Power, drew 2 cards, and gained Go Again!`, 'trigger');
    } else {
      addLog(state, `Bloodrush Bellow: Brute attacks get +2 Power this turn (missed 6+ discard).`, 'info');
    }
  }
  if (fx.castBones) {
    const revealCount = Math.min(6, player.deck.length);
    const revealed = player.deck.splice(0, revealCount);
    let mightCount = 0;
    for (const c of revealed) {
      if (getCardPowerOutsideChain(state, playerIndex, c) >= 6) mightCount++;
    }
    player.mightTokens = (player.mightTokens || 0) + mightCount;
    player.deck.unshift(...shuffleArray(revealed));
    addLog(
      state,
      `Cast Bones revealed ${revealCount} card(s): ${mightCount} had 6+ power — created ${mightCount} Might token(s)!`,
      'trigger'
    );
  }
  if (fx.intimidate) {
    intimidateOpponent(state, playerIndex);
  }
  if (fx.nextArrowBuff) {
    player.turnFlags.nextArrowBuff.power += fx.nextArrowBuff.power || 0;
  }

  if (fx.gainLife) {
    player.life += fx.gainLife;
    addLog(state, `${player.name} gained ${fx.gainLife} Life (now ${player.life}).`, 'trigger');
  }
  if (fx.luminaAscension) {
    player.turnFlags.luminaAscensions += 1;
    if (player.soul.length > 0) {
      const banished = player.soul.pop();
      player.banished.push(banished);
      for (const w of player.weapons) w.extraSwings += 1;
      player.turnFlags.nextWeaponBuffs.push({ grantGoAgain: true, power: 0 });
      addLog(
        state,
        `Lumina Ascension banished ${getCardDef(state, banished).name} from Soul: weapons get +1 Power, Go Again, and an extra swing!`,
        'trigger'
      );
    } else {
      addLog(state, `Lumina Ascension: weapons get +1 Power and soul-charge on hit this turn.`, 'trigger');
    }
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

  let baseArcane = fx.dealArcane || 0;
  if (fx.blazingAether) {
    baseArcane = player.turnFlags.arcaneDamageDealtThisTurn || 0;
  }

  if (baseArcane > 0 || fx.blazingAether) {
    const totalArcane = baseArcane + (player.turnFlags.ampArcane || 0);
    player.turnFlags.ampArcane = 0;
    if (fx.aetherFlareAmp) {
      // Queue Aether Flare amp based on damage dealt (up to totalArcane)
      player.turnFlags.ampArcane += Math.max(0, totalArcane);
    }
    if (totalArcane > 0) {
      return triggerArcaneDamage(state, playerIndex, 1 - playerIndex, totalArcane, def.name, {
        nextStep: 'ACTION',
      });
    }
  } else if (fx.ampArcane) {
    player.turnFlags.ampArcane += fx.ampArcane;
  }
  return state;
}

function declareAttack(state, attackerIndex, attackCard, chargeMeta = {}) {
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
  let putIntoSoulOnHit = false;

  // Consume Agility & Might aura tokens that popped at Start of Turn
  if (atkPlayer.turnFlags.agilityGoAgainPending) {
    hasGoAgain = true;
    atkPlayer.turnFlags.agilityGoAgainPending = false;
    addLog(state, `${atkPlayer.name} gained Go Again from Agility!`, 'trigger');
  }
  if (atkPlayer.turnFlags.mightBonusPending > 0) {
    bonusPower += atkPlayer.turnFlags.mightBonusPending;
    addLog(state, `${atkPlayer.name} gained +${atkPlayer.turnFlags.mightBonusPending} Power from Might!`, 'trigger');
    atkPlayer.turnFlags.mightBonusPending = 0;
  }

  // Consume Courage and Quicken tokens on attack
  if (atkPlayer.courageTokens > 0) {
    bonusPower += atkPlayer.courageTokens;
    addLog(state, `${atkPlayer.name} consumed ${atkPlayer.courageTokens} Courage token(s) (+${atkPlayer.courageTokens} Power).`, 'trigger');
    atkPlayer.courageTokens = 0;
  }
  if (atkPlayer.quickenTokens > 0) {
    hasGoAgain = true;
    atkPlayer.quickenTokens -= 1;
    addLog(state, `${atkPlayer.name} consumed a Quicken token (Go Again).`, 'trigger');
  }

  // Charge & Soul attack payoffs
  const chargedThisTurn = atkPlayer.turnFlags.chargedThisTurn > 0;
  if (fx.bonusPowerIfYellowCharged && chargeMeta.chargedYellow) {
    bonusPower += fx.bonusPowerIfYellowCharged;
  }
  if (fx.goAgainOnHitIfYellowCharged && chargeMeta.chargedYellow) {
    goAgainOnHit = true;
  }
  if (fx.drawOnHitIfCharged && chargedThisTurn) {
    drawOnHit += fx.drawOnHitIfCharged;
  }
  if (fx.putIntoSoulOnHitIfCharged && chargedThisTurn) {
    putIntoSoulOnHit = true;
  }
  if (fx.goAgainIfCharged && chargedThisTurn) {
    hasGoAgain = true;
  }
  if (fx.bonusPowerIfCharged && chargedThisTurn) {
    bonusPower += fx.bonusPowerIfCharged;
  }
  if (fx.vanguardLightChainBonus && chargeMeta.chargedLightCount > 0) {
    atkPlayer.turnFlags.vanguardBonusThisChain += chargeMeta.chargedLightCount;
    addLog(
      state,
      `V of the Vanguard: attacks this combat chain get +${chargeMeta.chargedLightCount} Power!`,
      'trigger'
    );
  }

  // Mechanologist Boost: banish top card of deck; if Mechanologist, attack gains Go Again!
  if (fx.boost && atkPlayer.deck.length > 0) {
    atkPlayer.turnFlags.boostsThisTurn += 1;
    const boosted = atkPlayer.deck.shift();
    const bDef = getCardDef(state, boosted);
    atkPlayer.banished.push(boosted);
    if (bDef?.class === 'Mechanologist') {
      hasGoAgain = true;
      addLog(state, `Boost banished ${bDef.name} (Mechanologist) — ${def.name} gains Go Again!`, 'trigger');
    } else {
      addLog(state, `Boost banished ${bDef?.name || 'card'} (not Mechanologist).`, 'info');
    }
  }

  // Ira 2nd attack each turn +1 power & Arakni 1st Stealth attack Go Again
  const heroDef = getCardDef(state, atkPlayer.hero);
  if (heroDef?.effects?.secondAttackBonus && atkPlayer.turnFlags.attacksThisTurn === 2) {
    bonusPower += heroDef.effects.secondAttackBonus;
    addLog(state, `${heroDef.name} grants +1 power to the second attack this turn!`, 'trigger');
  }
  if (fx.stealth) {
    atkPlayer.turnFlags.stealthAttacksThisTurn += 1;
    if (heroDef?.effects?.firstStealthGoAgain && atkPlayer.turnFlags.stealthAttacksThisTurn === 1) {
      hasGoAgain = true;
      addLog(state, `${heroDef.name}: First Stealth attack gains Go Again!`, 'trigger');
    }
  }

  if (fx.bonusPowerIfDiscardedSixPlus && atkPlayer.turnFlags.discardedSixPlusThisTurn) {
    bonusPower += fx.bonusPowerIfDiscardedSixPlus;
    addLog(state, `${def.name}: +${fx.bonusPowerIfDiscardedSixPlus} Power (discarded 6+ this turn)!`, 'trigger');
  }
  if (fx.savageFeastDraw && chargeMeta.discardedSixPlusNow) {
    drawCards(state, attackerIndex, 1);
    addLog(state, `Savage Feast: discarded 6+ power — drew a card!`, 'trigger');
  }
  if (fx.savageBeatdownBonus && chargeMeta.discardedSixPlusNow) {
    bonusPower += fx.savageBeatdownBonus.power || 0;
    if (fx.savageBeatdownBonus.dominate) hasDominate = true;
    addLog(state, `Savage Beatdown: discarded 6+ power — +${fx.savageBeatdownBonus.power} Power and Dominate!`, 'trigger');
  }

  if (fx.drawDiscardOnAttack) {
    drawCards(state, attackerIndex, 1);
    let sixDisc = false;
    if (atkPlayer.hand.length > 0) {
      const rIdx = Math.floor(Math.random() * atkPlayer.hand.length);
      const [disc] = atkPlayer.hand.splice(rIdx, 1);
      sixDisc = handleDiscardedCard(state, attackerIndex, disc, { isRandom: true });
    }
    if (sixDisc) {
      const dd = fx.drawDiscardOnAttack;
      if (dd.bonusPower) bonusPower += dd.bonusPower;
      if (dd.grantGoAgain) hasGoAgain = true;
      if (dd.grantDominate) hasDominate = true;
    }
  }

  let sendPackingCard = null;
  if (fx.sendPacking && defPlayer.arsenal) {
    sendPackingCard = defPlayer.arsenal;
    defPlayer.arsenal = null;
    defPlayer.banished.push(sendPackingCard);
    addLog(state, `Send Packing banished ${defPlayer.name}'s Arsenal (${getCardDef(state, sendPackingCard).name})!`, 'trigger');
  }

  // Brute Bloodrush Bellow turn-wide bonus & Intimidate on attack
  if (def.class === 'Brute' && atkPlayer.turnFlags.bruteAttackBonusThisTurn > 0) {
    bonusPower += atkPlayer.turnFlags.bruteAttackBonusThisTurn;
  }
  if (fx.intimidate) {
    intimidateOpponent(state, attackerIndex);
  }
  if (fx.ravenousMeataxe) {
    drawCards(state, attackerIndex, 1);
    if (atkPlayer.hand.length > 0) {
      const rIdx = Math.floor(Math.random() * atkPlayer.hand.length);
      const [disc] = atkPlayer.hand.splice(rIdx, 1);
      const sixDisc = handleDiscardedCard(state, attackerIndex, disc, { isRandom: true });
      if (sixDisc) bonusPower += 2;
    }
  }

  // Draconic tracking & Searing Emberblade / Blaze Headlong / Obsidian Fire Vein
  const priorDraconic = atkPlayer.turnFlags.draconicAttacksThisChain;
  if (def.subtypes?.includes('Draconic')) {
    atkPlayer.turnFlags.draconicAttacksThisChain += 1;
  }
  if (fx.goAgainIfAnotherRedPlayed && chargeMeta.hadRedBefore) {
    hasGoAgain = true;
  }
  if (fx.searingEmberblade && priorDraconic >= 2) {
    hasGoAgain = true;
  }
  if (fx.obsidianFireVein && priorDraconic >= 1) {
    bonusPower += 1;
    hasGoAgain = true;
  }
  if (fx.mandibleClaw && atkPlayer.turnFlags.discardedSixPlusThisTurn) {
    hasGoAgain = true;
  }
  if (fx.luminarisWeapon && atkPlayer.pitch.some((c) => getCardDef(state, c)?.pitch === 2)) {
    hasGoAgain = true;
  }
  if (fx.stormOfSandikai && atkPlayer.turnFlags.redCardsPlayedThisTurn > 0) {
    hasGoAgain = true;
  }

  // Beckoning Mistblade blue attack buff
  if (def.type === 'Action' && def.pitch === 3 && (atkPlayer.turnFlags.nextBlueAttackBuff.power > 0 || atkPlayer.turnFlags.nextBlueAttackBuff.goAgain)) {
    bonusPower += atkPlayer.turnFlags.nextBlueAttackBuff.power;
    if (atkPlayer.turnFlags.nextBlueAttackBuff.goAgain) hasGoAgain = true;
    atkPlayer.turnFlags.nextBlueAttackBuff = { power: 0, goAgain: false };
  }

  // Ranger Arrow buffs (Voltaire, Shiver, Azalea, Premeditate, Lace, Bull's Eye Bracers)
  if (def.subtypes?.includes('Arrow')) {
    const ab = atkPlayer.turnFlags.nextArrowBuff;
    bonusPower += ab.power || 0;
    if (ab.dominate) hasDominate = true;
    if (ab.goAgain) hasGoAgain = true;
    atkPlayer.turnFlags.nextArrowBuff = { power: 0, dominate: false, goAgain: false };
  }

  // Snapdragon Scalers Go Again on Cost <= 1 Attack Action
  if (
    atkPlayer.turnFlags.grantNextLowAttackGoAgain &&
    def.type === 'Action' &&
    def.subtypes?.includes('Attack') &&
    (def.cost || 0) <= 1
  ) {
    hasGoAgain = true;
    atkPlayer.turnFlags.grantNextLowAttackGoAgain = false;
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
    putIntoSoulOnHit,
    putIntoSoul: false,
    bonusDefense: 0,
    comboActive,
    sendPackingCardUid: sendPackingCard?.uid || null,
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

  // Trigger Rosetta Thorn / Rupture / Runechants arcane bursts on attack!
  let attackArcane = 0;
  let attackArcaneSource = 'Runechants';
  if (atkPlayer.runechants > 0) {
    attackArcane += atkPlayer.runechants;
    atkPlayer.runechants = 0;
  }
  if (
    fx.rosettaThorn &&
    atkPlayer.turnFlags.attackActionsPlayed > 0 &&
    atkPlayer.turnFlags.nonAttackActionsPlayed > 0
  ) {
    attackArcane += 2;
    attackArcaneSource = 'Rosetta Thorn';
    addLog(state, `Rosetta Thorn triggers for 2 Arcane damage!`, 'arcane');
  }
  if (fx.ruptureArcane && state.combatChain.length >= 4) {
    attackArcane += fx.ruptureArcane;
    attackArcaneSource = `${def.name} (Rupture)`;
    addLog(state, `Rupture triggered on ${def.name} (Chain Link ${state.combatChain.length})!`, 'arcane');
  }
  if (attackArcane > 0) {
    const totalArc = attackArcane + (atkPlayer.turnFlags.ampArcane || 0);
    atkPlayer.turnFlags.ampArcane = 0;
    if (attackArcaneSource === 'Runechants') {
      addLog(state, `${atkPlayer.name}'s ${totalArc} Runechant/Arcane burst pops for ${totalArc} Arcane damage!`, 'arcane');
    }
    return triggerArcaneDamage(state, attackerIndex, 1 - attackerIndex, totalArc, attackArcaneSource, {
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

  let chargeEquipUid = null;
  let crownTriggered = false;
  for (const sel of selections) {
    if (sel.from === 'hand') {
      const idx = defender.hand.findIndex((c) => c.uid === sel.uid);
      if (idx >= 0) {
        const [card] = defender.hand.splice(idx, 1);
        link.defendingCards.push({ card, from: 'hand' });
        if (getCardDef(state, card)?.type === 'Action' && defender.turnFlags.solflareDefenseBonus > 0) {
          link.bonusDefense = (link.bonusDefense || 0) + defender.turnFlags.solflareDefenseBonus;
          addLog(state, `Solflare bonus: +${defender.turnFlags.solflareDefenseBonus} Defense on ${getCardDef(state, card).name}!`, 'trigger');
          defender.turnFlags.solflareDefenseBonus = 0;
        }
      }
    } else if (sel.from === 'equipment') {
      const eq = defender.equipment.find((e) => e.uid === sel.uid && !e.destroyed);
      if (eq) {
        link.defendingCards.push({ card: eq, from: 'equipment' });
        const eqDef = getCardDef(state, eq);
        if (eqDef?.effects?.chargeOnDefend && !chargeEquipUid) {
          chargeEquipUid = eq.uid;
        }
        if (eqDef?.effects?.crownCycleOnDefend && defender.hand.length > 0) {
          crownTriggered = true;
        }
      }
    }
  }

  state.pendingDefend = { cards: [] };

  if (link.defendingCards.length > 0) {
    const names = link.defendingCards.map((d) => getCardDef(state, d.card).name).join(', ');
    const totals = computeLinkTotals(state, link);
    addLog(state, `${defender.name} defended with ${names} (${totals.defense} Defense).`, 'defend');

    // Resolve "When this defends" triggers (Clash, Apex Bonebreaker, Battlefront Bastion)
    const atkDef = getCardDef(state, link.attackCard);
    const hasSixPlusHandDefender = link.defendingCards.some((d) => {
      if (d.from !== 'hand') return false;
      return getCardPowerOutsideChain(state, defenderIndex, d.card) >= 6;
    });

    for (const d of link.defendingCards) {
      const defCard = getCardDef(state, d.card);
      const fx = defCard?.effects || {};
      if (fx.clashOnDefend) {
        if (!fx.clashOnDefend.requiresGuardianAttack || atkDef?.class === 'Guardian') {
          resolveClash(state, defenderIndex, defCard.name, fx.clashOnDefend.reward, link.attackCard);
        }
      }
      if (fx.apexBonebreaker && hasSixPlusHandDefender) {
        defender.mightTokens = (defender.mightTokens || 0) + 1;
        addLog(state, `Apex Bonebreaker: defended together with a 6+ power card — created a Might token!`, 'trigger');
      }
      if (fx.battlefrontBastion && link.defendingCards.length === 1) {
        link.bonusDefense = (link.bonusDefense || 0) + 1;
        addLog(state, `Battlefront Bastion: defending alone — prevents 1 damage (+1 Defense)!`, 'trigger');
      }
    }

    if (atkDef?.effects?.pulpingGoAgainCheck) {
      const nonEquipDefenders = link.defendingCards.filter((d) => d.from === 'hand').length;
      if (nonEquipDefenders < 2) {
        link.hasGoAgain = true;
        addLog(state, `Pulping: defended by fewer than 2 non-equipment cards — gains Go Again!`, 'trigger');
      }
    }
  } else {
    const atkDef = getCardDef(state, link.attackCard);
    if (atkDef?.effects?.pulpingGoAgainCheck) {
      link.hasGoAgain = true;
      addLog(state, `Pulping: defended by fewer than 2 non-equipment cards — gains Go Again!`, 'trigger');
    }
    addLog(state, `${defender.name} declared no blocks.`, 'defend');
  }

  if (chargeEquipUid && defender.hand.length > 0) {
    state.pendingCharge = {
      playerIndex: defenderIndex,
      maxCharges: 1,
      costRequired: 0,
      action: null,
      returnStep: 'REACTION',
      chargedCards: [],
      sourceType: 'defend_equip',
      equipUid: chargeEquipUid,
    };
    state.step = 'CHARGE_SOUL';
    return state;
  }

  if (crownTriggered && defender.hand.length > 0) {
    state.pendingSink = {
      playerIndex: defenderIndex,
      sourceName: 'Crown of Providence',
      returnStep: 'REACTION',
      nextPriority: state.turnPlayer,
      resetPasses: true,
    };
    state.step = 'SINK_CARD';
    return state;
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
    if (fx.reactionPowerIfCharged && player.turnFlags.chargedThisTurn > 0) {
      addedPower += fx.reactionPowerIfCharged[pitchIdx] || 0;
    }
    if (fx.repriseReactionPower && hadHandDef) {
      addedPower += fx.repriseReactionPower[pitchIdx] || 0;
    } else if (fx.baseReactionPower && !hadHandDef) {
      addedPower += fx.baseReactionPower[pitchIdx] || 0;
    }
    link.bonusPower += addedPower;

    if (fx.reactionCreateCourageIfCharged && player.turnFlags.chargedThisTurn > 0) {
      player.courageTokens += fx.reactionCreateCourageIfCharged;
      addLog(state, `${def.name}: Created a Courage token!`, 'trigger');
    }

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
    if (fx.reduceAttackIfCharged && player.turnFlags.chargedThisTurn > 0) {
      link.bonusPower -= fx.reduceAttackIfCharged;
      addLog(
        state,
        `${player.name} played Defense Reaction ${def.name} (+${def.defense} Defense, -${fx.reduceAttackIfCharged} Attack Power).`,
        'reaction'
      );
    } else {
      addLog(
        state,
        `${player.name} played Defense Reaction ${def.name} (+${def.defense} Defense).`,
        'reaction'
      );
    }
    if (fx.cycleOnResolve && player.hand.length > 0) {
      state.pendingSink = {
        playerIndex,
        sourceName: def.name,
        returnStep: 'REACTION',
        nextPriority: 1 - playerIndex,
        resetPasses: true,
      };
      state.step = 'SINK_CARD';
      return state;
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

    // Beckoning Mistblade on hit: next blue attack gets +1 power and Go Again
    if (fx.beckoningMistblade) {
      atkPlayer.turnFlags.nextBlueAttackBuff.power += 1;
      atkPlayer.turnFlags.nextBlueAttackBuff.goAgain = true;
      addLog(state, `Beckoning Mistblade hit: next Blue attack gains +1 Power and Go Again!`, 'trigger');
    }

    // Miller's Grindstone: Clash on hit
    if (fx.clashOnHit) {
      resolveClash(state, link.attackerIndex, atkDef.name, fx.clashOnHit.reward, link.attackCard);
    }

    // Galaxxi Black on hit: 1 Arcane damage
    if (fx.galaxxiBlack) {
      applyArcaneDamageAmount(state, link.attackerIndex, 1 - link.attackerIndex, 1, 0);
      if (state.step === 'GAME_OVER') return state;
    }

    // Contract / Art of Desire: banish top card of defender's deck on hit
    if (fx.banishTopDeckOnHit && defPlayer.deck.length > 0) {
      const banishedTop = defPlayer.deck.shift();
      const bDef = getCardDef(state, banishedTop);
      defPlayer.banished.push(banishedTop);
      addLog(state, `${atkDef.name} banished ${bDef?.name || 'top card'} from ${defPlayer.name}'s deck!`, 'trigger');
      if (fx.artOfDesirePitch && bDef?.pitch === fx.artOfDesirePitch) {
        drawCards(state, link.attackerIndex, 1);
        atkPlayer.life += 1;
        addLog(state, `${atkDef.name} matched pitch — ${atkPlayer.name} drew a card and gained 1 Life!`, 'trigger');
      }
    }

    // Hot Streak: defended by attack action -> Go Again
    if (fx.hotStreak) {
      const defendedByAtk = link.defendingCards.some((d) => {
        const dd = getCardDef(state, d.card);
        return dd?.type === 'Action' && dd?.subtypes?.includes('Attack');
      });
      if (defendedByAtk) link.hasGoAgain = true;
    }
    if (fx.destroyArsenalOnHit && defPlayer.arsenal) {
      const arsDef = getCardDef(state, defPlayer.arsenal);
      defPlayer.graveyard.push(defPlayer.arsenal);
      defPlayer.arsenal = null;
      addLog(state, `Command and Conquer destroyed ${defPlayer.name}'s Arsenal (${arsDef.name})!`, 'trigger');
    }

    if (fx.destroyArsenalDReactOnHit && defPlayer.arsenal) {
      const arsDef = getCardDef(state, defPlayer.arsenal);
      if (arsDef?.type === 'Defense Reaction') {
        defPlayer.graveyard.push(defPlayer.arsenal);
        defPlayer.arsenal = null;
        addLog(state, `Wreck Havoc destroyed Defense Reaction ${arsDef.name} in ${defPlayer.name}'s Arsenal!`, 'trigger');
      }
    }

    if (fx.strengthRulesAll && defPlayer.arsenal) {
      const arsDef = getCardDef(state, defPlayer.arsenal);
      if (
        arsDef?.type === 'Action' &&
        arsDef?.subtypes?.includes('Attack') &&
        getCardPowerOutsideChain(state, defPlayer.index, defPlayer.arsenal) < totals.netDamage
      ) {
        defPlayer.banished.push(defPlayer.arsenal);
        defPlayer.arsenal = null;
        addLog(state, `Strength Rules All banished ${arsDef.name} from ${defPlayer.name}'s Arsenal!`, 'trigger');
      }
    }

    if (fx.humbleOnHit) {
      defPlayer.nextTurnEffects.humbleNoAbilities = true;
      addLog(state, `Humble! ${defPlayer.name} loses all hero abilities until the end of their next turn!`, 'trigger');
    }

    // Draw on hit (Snatch / Combo / Steelblade Supremacy)
    if (link.drawOnHit > 0) {
      drawCards(state, link.attackerIndex, link.drawOnHit);
      addLog(state, `${atkPlayer.name} drew ${link.drawOnHit} card(s) on hit.`, 'trigger');
    }

    // Gain resources on hit (Spoils of War / Solflare Banneret of Vigor)
    const solflareRes = atkPlayer.turnFlags.solflareResourceOnHit || 0;
    if (solflareRes > 0) {
      atkPlayer.resources += solflareRes;
      atkPlayer.turnFlags.solflareResourceOnHit = 0;
      addLog(state, `Solflare triggered on hit: ${atkPlayer.name} gained +${solflareRes} resource!`, 'trigger');
    }
    if (link.gainResourceOnHit > 0) {
      atkPlayer.resources += link.gainResourceOnHit;
      addLog(state, `${atkPlayer.name} gained +${link.gainResourceOnHit} resource on hit.`, 'trigger');
    }

    // Engulfing Light: put into hero's soul on hit
    if (link.putIntoSoulOnHit) {
      link.putIntoSoul = true;
      addLog(state, `${atkDef.name} hit — it will go into ${atkPlayer.name}'s Soul!`, 'trigger');
    }

    // Lumina Ascension weapon hit trigger: reveal top card -> if Light, put into soul & gain 1 life
    if (atkDef.type === 'Weapon' && atkPlayer.turnFlags.luminaAscensions > 0) {
      for (let i = 0; i < atkPlayer.turnFlags.luminaAscensions; i++) {
        if (atkPlayer.deck.length === 0) break;
        const top = atkPlayer.deck[0];
        const topDef = getCardDef(state, top);
        if (topDef?.subtypes?.includes('Light') || topDef?.class === 'Light') {
          atkPlayer.soul.push(atkPlayer.deck.shift());
          atkPlayer.life += 1;
          addLog(
            state,
            `Lumina Ascension revealed ${topDef.name} (Light) — put into Soul & gained 1 Life!`,
            'trigger'
          );
        } else {
          addLog(state, `Lumina Ascension revealed ${topDef?.name || 'card'} (not Light).`, 'info');
        }
      }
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
    if (link.sendPackingCardUid) {
      const bIdx = defPlayer.banished.findIndex((c) => c.uid === link.sendPackingCardUid);
      if (bIdx >= 0) {
        const [ret] = defPlayer.banished.splice(bIdx, 1);
        defPlayer.hand.push(ret);
        addLog(state, `Send Packing missed — returned ${getCardDef(state, ret).name} to ${defPlayer.name}'s hand.`, 'info');
      }
    }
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
      if (link.putIntoSoul) {
        atkPlayer.soul.push(link.attackCard);
      } else {
        atkPlayer.graveyard.push(link.attackCard);
      }
    }
    if (atkDef?.effects?.swingBigQuickenOnMiss && !link.hit) {
      defPlayer.quickenTokens = (defPlayer.quickenTokens || 0) + 1;
      addLog(state, `Swing Big didn't hit — ${defPlayer.name} created a Quicken token!`, 'trigger');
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
  for (const p of state.players) {
    p.turnFlags.vanguardBonusThisChain = 0;
    p.turnFlags.draconicAttacksThisChain = 0;
  }
  addLog(state, 'Combat chain closed.', 'info');
}

function handleEndTurn(state) {
  if (state.step !== 'ACTION') return state;
  if (state.chainOpen) closeCombatChain(state);
  restoreIntimidatedCards(state);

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
