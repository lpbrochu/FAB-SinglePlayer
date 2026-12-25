import {
  canDefendWithCard,
  computeLinkTotals,
  getActiveChainLink,
  getCardCost,
  getCardDef,
  getEffectiveDefense,
  getLegalActions,
  getMaxPitchResources,
  getWeaponCost,
  isAttackCard,
  isNonAttackAction,
} from '../engine/gameEngine.js';

/**
 * Tactical Heuristic AI for Flesh and Blood Classic Constructed.
 * Evaluates hand retention vs. damage/on-hit prevention, pitch efficiency,
 * Go Again chains, combo sequencing, reactions, and arsenal selection.
 */
export function chooseAIAction(state, aiIndex = 1) {
  const step = state.step;

  if (step === 'SINK_CARD') {
    return chooseBestSink(state, aiIndex);
  }
  if (step === 'LOAD_ARROW') {
    return chooseBestArrowToLoad(state, aiIndex);
  }
  if (step === 'CHARGE_SOUL') {
    return chooseBestCharge(state, aiIndex);
  }
  if (step === 'PAY_COST') {
    return chooseBestPitchAction(state, aiIndex);
  }
  if (step === 'DEFEND') {
    return chooseBestDefense(state, aiIndex);
  }
  if (step === 'REACTION') {
    return chooseBestReaction(state, aiIndex);
  }
  if (step === 'ARCANE_BARRIER') {
    return chooseArcaneBarrier(state, aiIndex);
  }
  if (step === 'KATSU_TUTOR') {
    return chooseKatsuTutor(state, aiIndex);
  }
  if (step === 'END_PHASE_ARSENAL') {
    return chooseBestArsenal(state, aiIndex);
  }
  if (step === 'ACTION') {
    return chooseBestOffensiveAction(state, aiIndex);
  }

  return null;
}

// =========================================================================
// 1. PITCH SELECTION (PAY_COST)
// =========================================================================

function chooseBestPitchAction(state, aiIndex) {
  const legal = getLegalActions(state, aiIndex);
  const pitchActions = legal.filter((a) => a.type === 'PITCH_CARD');
  if (pitchActions.length === 0) return legal[0] || null;

  const ai = state.players[aiIndex];
  const pay = state.pendingPayment;
  const needed = Math.max(1, pay.costRequired - ai.resources);
  const heroDef = getCardDef(state, ai.hero);
  const hasKodachi = ai.weapons.some((w) => getCardDef(state, w)?.effects?.weaponGoAgainIfPitchCostZero);
  const hasAnothos = ai.weapons.some((w) => getCardDef(state, w)?.effects?.anothosPitchCheck);

  let bestAction = pitchActions[0];
  let bestScore = -Infinity;

  for (const act of pitchActions) {
    const card = ai.hand.find((c) => c.uid === act.cardUid);
    const def = getCardDef(state, card);
    const pitchVal = def.pitch || 1;
    let score = 0;

    // Prefer exact-fit or sufficient pitch without massive overkill unless blue is spare
    if (pitchVal >= needed) {
      score += 12 - (pitchVal - needed) * 2.5;
    } else {
      score += pitchVal * 3;
    }

    // Strongly prefer pitching Blues over Reds (keep high-power Reds for attacks/blocks!)
    score += pitchVal * 4.5;

    // Keep Defense Reactions & Attack Reactions if we want to defend/react
    if (def.type === 'Defense Reaction') score -= 4;
    if (def.type === 'Attack Reaction') score -= 2.5;

    // Keep Go Again enablers if we still have AP or plan to chain
    if (def.effects?.goAgain && ai.actionPoints >= 1) score -= 3.5;

    // Kodachi synergy: pitching a 0-cost card turns on Kodachi Go Again
    if (hasKodachi && (def.cost ?? 99) === 0 && !ai.pitch.some((c) => (getCardDef(state, c)?.cost ?? 99) === 0)) {
      score += 5.5;
    }

    // Anothos synergy: pitching cost 3+ cards buffs Anothos to 6 power
    if (hasAnothos && (def.cost || 0) >= 3) {
      score += 4.0;
    }

    // Penalty for pitching high-power attacks (e.g., C&C, Crippling Crush red, Snatch red)
    if (def.power != null) {
      score -= def.power * 0.7;
    }
    if (def.effects?.destroyArsenalOnHit || def.effects?.drawOnHit) {
      score -= 3;
    }
    // Slight preference to pitch higher cost cards when resources are tight in Guardian
    if (heroDef?.class === 'Guardian' && pitchVal === 3) score += 2;

    if (score > bestScore) {
      bestScore = score;
      bestAction = act;
    }
  }

  return bestAction;
}

// =========================================================================
// 2. OFFENSE & ACTION PHASE SEQUENCING
// =========================================================================

function chooseBestOffensiveAction(state, aiIndex) {
  const legal = getLegalActions(state, aiIndex);
  if (legal.length === 0) return null;

  const ai = state.players[aiIndex];
  const opp = state.players[1 - aiIndex];
  const heroDef = getCardDef(state, ai.hero);
  const lastLink = state.combatChain.length > 0 ? state.combatChain[state.combatChain.length - 1] : null;
  const lastAtkName = lastLink ? getCardDef(state, lastLink.attackCard)?.name : null;

  // Check if Tunic is at 3 counters and would unlock an expensive play
  const tunicAct = legal.find((a) => a.type === 'ACTIVATE_TUNIC');
  if (tunicAct && ai.resources === 0 && ai.hand.length > 0) {
    return tunicAct;
  }

  const actionable = legal.filter((a) => a.type !== 'END_TURN' && a.type !== 'CLOSE_CHAIN');
  if (actionable.length === 0) {
    return legal.find((a) => a.type === 'END_TURN') || legal[0];
  }

  const handCards = ai.hand.map((c) => ({ card: c, def: getCardDef(state, c), from: 'hand' }));
  const allPlayables = [
    ...handCards,
    ...(ai.arsenal ? [{ card: ai.arsenal, def: getCardDef(state, ai.arsenal), from: 'arsenal' }] : []),
  ];

  // Count how many attacks we could potentially chain
  const canFollowUp = countFollowUpAttacks(state, aiIndex);

  let bestAct = null;
  let bestScore = -Infinity;

  for (const act of actionable) {
    let score = 0;

    if (act.type === 'ACTIVATE_HERO') {
      if (heroDef?.effects?.azaleaHero) {
        // Azalea: cycle non-arrow Arsenal for a chance at a Dominated Arrow!
        const arsDef = ai.arsenal ? getCardDef(state, ai.arsenal) : null;
        score = arsDef && !arsDef.subtypes?.includes('Arrow') ? 16 : -5;
      } else {
        // Bravo Dominate: only worth activating if we hold a 3+ cost attack action AND can afford 2 + attack cost!
        const bigAttack = allPlayables.find(
          (x) => isAttackCard(x.def) && (x.def.cost || 0) >= 3
        );
        if (bigAttack) {
          const totalNeeded = 2 + getCardCost(state, aiIndex, bigAttack.card, bigAttack.from);
          const avail = getMaxPitchResources(ai, state, bigAttack.from === 'hand' ? [bigAttack.card.uid] : []);
          if (avail >= totalNeeded) {
            score = 18 + (opp.hand.length >= 2 ? 4 : 1);
          } else {
            score = -10;
          }
        } else {
          score = -15;
        }
      }
    } else if (act.type === 'DISCARD_WINDUP') {
      const card = ai.hand.find((c) => c.uid === act.cardUid);
      const def = getCardDef(state, card);
      // Prefer discarding a Windup for a free token + Kayo Might trigger when we don't want to spend 3 res attacking with it
      score = ai.hand.length >= 2 && !ai.turnFlags.discardedSixPlusThisTurn ? 13 : 4;
      if (def?.pitch === 3 && ai.hand.length <= 2) score -= 5;
    } else if (act.type === 'ACTIVATE_EQUIPMENT') {
      const eq = ai.equipment.find((e) => e.uid === act.cardUid);
      const eqDef = getCardDef(state, eq);
      const ea = eqDef.effects.equipAction;

      if (ea.destroySelf) {
        // Don't crack Goliath/Crater Fist/Breeze Rider/Ironweave unless we have the qualifying payoff right now!
        if (ea.nextAttackMinCost != null) {
          const target = allPlayables.find(
            (x) =>
              x.def.type === 'Action' &&
              x.def.subtypes?.includes('Attack') &&
              (x.def.cost || 0) >= ea.nextAttackMinCost &&
              getMaxPitchResources(ai, state, x.from === 'hand' ? [x.card.uid] : []) >=
                (ea.cost || 0) + getCardCost(state, aiIndex, x.card, x.from)
          );
          score = target ? 14 : -20;
        } else if (ea.nextAttackClass) {
          const target = allPlayables.find(
            (x) =>
              x.def.class === ea.nextAttackClass &&
              x.def.subtypes?.includes('Attack') &&
              getMaxPitchResources(ai, state, x.from === 'hand' ? [x.card.uid] : []) >=
                (ea.cost || 0) + getCardCost(state, aiIndex, x.card, x.from)
          );
          score = target ? 14 : -20;
        } else if (ea.grantNinjaGoAgain) {
          const ninjaAttacks = allPlayables.filter(
            (x) => x.def.class === 'Ninja' && x.def.subtypes?.includes('Attack') && !x.def.effects?.goAgain
          );
          score = ninjaAttacks.length >= 2 ? 15 : -15;
        } else if (ea.gainResources) {
          score = ai.hand.some((c) => (getCardDef(state, c)?.cost || 0) >= 2) ? 13 : -10;
        } else if (ea.requiresWeaponHit) {
          const weaponReady = ai.weapons.some((w) => w.usedThisTurn < 1 + (w.extraSwings || 0));
          score = weaponReady ? 11 : -10;
        } else if (ea.ampArcane) {
          const hasArcaneSpell = allPlayables.some((x) => x.def.effects?.dealArcane || x.def.effects?.blazingAether);
          score = hasArcaneSpell ? 15 : -15;
        } else if (ea.grantNextLowAttackGoAgain) {
          const lowAttacks = allPlayables.filter(
            (x) => x.def.type === 'Action' && x.def.subtypes?.includes('Attack') && (x.def.cost || 0) <= 1 && !x.def.effects?.goAgain
          );
          score = lowAttacks.length >= 1 && ai.hand.length >= 2 ? 14 : -15;
        } else if (ea.gainActionPoint) {
          score = ai.actionPoints === 0 && countFollowUpAttacks(state, aiIndex) > 0 ? 18 : -15;
        } else if (ea.nextArrowPowerBonus) {
          const hasArrow = allPlayables.some((x) => x.def.subtypes?.includes('Arrow'));
          score = hasArrow ? 14 : -15;
        } else if (ea.sixPlusCostReduction) {
          const sixAttacks = allPlayables.filter(
            (x) => x.def.type === 'Action' && x.def.subtypes?.includes('Attack') && (x.def.power || 0) >= 5
          );
          score = sixAttacks.length >= 2 ? 15 : -15;
        } else if (ea.createMight) {
          score = 16;
        } else if (ea.rollResources) {
          score = ai.hand.some((c) => (getCardDef(state, c)?.cost || 0) >= 2) ? 12 : -15;
        } else if (ea.rollActionPoints) {
          score = ai.hand.length >= 2 && ai.actionPoints <= 1 ? 10 : -12;
        } else if (ea.rollIntellect) {
          score = -15;
        }
      } else {
        // Repeatable equipment actions (Braveforge Bracers, Tectonic Plating, Grasp of Arknight)
        if (ea.createSeismicSurge) {
          score = ai.hand.length >= 2 ? 9 : 4;
        } else if (ea.createRunechants) {
          score = 8.5;
        } else if (ea.nextWeaponBonus) {
          const weaponReady = ai.weapons.some((w) => w.usedThisTurn < 1 + (w.extraSwings || 0));
          score = weaponReady ? 12 : -5;
        }
      }
    } else if (act.type === 'PLAY_ACTION_CARD') {
      const card = act.from === 'arsenal'
        ? ai.arsenal
        : ai.hand.find((c) => c.uid === act.cardUid);
      const def = getCardDef(state, card);
      const cost = getCardCost(state, aiIndex, card, act.from);

      if (isNonAttackAction(def)) {
        const fx = def.effects || {};
        const hasUsefulEffect = Boolean(
          fx.nextWeaponBuff ||
          fx.nextGuardianBuff ||
          fx.nextAttackClassBonus ||
          fx.nextArrowBuff ||
          fx.bloodrushBellow ||
          fx.intimidate ||
          fx.ampArcane ||
          fx.blazingAether ||
          fx.createRunechants ||
          fx.createRunechantsByPitch ||
          fx.createSeismicSurge ||
          fx.draw ||
          fx.dealArcane ||
          fx.luminaAscension ||
          fx.gainLife
        );
        if (!fx.goAgain && !fx.dealArcane && !fx.blazingAether && !fx.draw) {
          // Never throw away our only Action Point on a non-Go-Again passive item/aura
          score = -5;
        } else if (!hasUsefulEffect) {
          score = -2;
        } else {
          // Play Go Again Non-Attack Action setups or high-damage Wizard Arcane burn!
          const arcaneDmg = fx.blazingAether
            ? (ai.turnFlags.arcaneDamageDealtThisTurn || 0)
            : (fx.dealArcane || 0);
          if (arcaneDmg > 0) {
            score = (arcaneDmg + (ai.turnFlags.ampArcane || 0)) * 2.4 - cost * 0.9 + (fx.aetherFlareAmp ? 4 : 0);
            if (fx.blazingAether && ai.hand.some((c) => c.uid !== card.uid && getCardDef(state, c)?.effects?.dealArcane)) {
              // Hold Blazing Aether until after other arcane spells this turn!
              score -= 8;
            }
          } else {
            score = 15 - cost * 1.2 + (fx.bloodrushBellow ? 6 : 0);
          }
        }
        if (fx.nextWeaponBuff) {
          const canSwingWeapon = ai.weapons.some(
            (w) =>
              getMaxPitchResources(ai, state, act.from === 'hand' ? [card.uid] : []) >=
              cost + (getCardDef(state, w)?.cost || 0)
          );
          score += canSwingWeapon ? 6 : -12;
        }
        if (fx.nextGuardianBuff) {
          const hasGuardianAtk = allPlayables.some(
            (x) => x.card.uid !== card.uid && x.def.class === 'Guardian' && x.def.subtypes?.includes('Attack')
          );
          score += hasGuardianAtk ? 7 : -10;
        }
        if (heroDef?.effects?.viseraiRunechant && def.class === 'Runeblade') {
          score += 2.5;
        }
        if (act.from === 'arsenal') score += 1.5;
      } else {
        // Attack Action Card
        const power = def.power || 0;
        let hasGoAgain = Boolean(def.effects?.goAgain) ||
          Boolean(def.effects?.boost) ||
          (ai.turnFlags.ninjaAttacksGoAgain && def.class === 'Ninja') ||
          (def.effects?.goAgainIfLessLife && ai.life < opp.life) ||
          (def.effects?.goAgainIfNonAttackPlayed && ai.turnFlags.nonAttackActionsPlayed > 0);

        // Combo bonus check!
        const comboMatches = def.effects?.comboRequires && lastAtkName && def.effects.comboRequires.includes(lastAtkName);
        if (comboMatches) {
          score += 10 + (def.effects.comboBonusPower || 0) * 2;
          if (def.effects.comboGoAgain) hasGoAgain = true;
          if (def.effects.comboDrawOnHit) score += 3.5;
        }

        // If this card is a combo payoff whose starter is in hand, wait for the starter first!
        if (def.effects?.comboRequires && !comboMatches) {
          const starterInHand = allPlayables.some(
            (x) => x.card.uid !== card.uid && def.effects.comboRequires.includes(x.def.name)
          );
          if (starterInHand) score -= 12;
        }

        score += power * 1.4 - cost * 0.8;

        // Prioritize Go Again attacks earlier when we have follow-up plays!
        if (hasGoAgain) {
          score += canFollowUp > 1 ? 8.5 : 3.5;
        } else if (canFollowUp > 1 && ai.hand.length >= 2) {
          // Hold non-go-again finishers until last link!
          score -= 4.5;
        }

        // Ira 2nd attack bonus
        if (heroDef?.effects?.secondAttackBonus && ai.turnFlags.attacksThisTurn === 1) {
          score += 2;
        }

        // High-impact on-hits
        if (def.effects?.destroyArsenalOnHit && opp.arsenal) score += 4.5;
        if (def.effects?.drawOnHit) score += 3.0;
        if (def.effects?.crushDiscard && power >= 8) score += 4.0;
        if (def.effects?.crushNoGoAgainNextTurn && power >= 7) score += 2.5;
        if (def.effects?.runechantsOnHit) score += def.effects.runechantsOnHit * 1.2;

        // Don't burn a strong Arsenal card for low-tempo chip on Turn 1 unless it's strong
        if (act.from === 'arsenal') score += 1.0;

        // If we are Guardian with a 7-cost Crippling Crush, make sure we actually have enough resources
        const pitchAvail = getMaxPitchResources(ai, state, act.from === 'hand' ? [card.uid] : []);
        if (pitchAvail < cost) score -= 50;
      }
    } else if (act.type === 'ATTACK_WEAPON') {
      const weapon = ai.weapons.find((w) => w.uid === act.cardUid);
      const wDef = getCardDef(state, weapon);
      const wCost = getWeaponCost(state, aiIndex, weapon);

      if (wDef.effects?.bowLoadArrow) {
        score = 16 + (wDef.effects.bowDrawOnLoad ? 3 : 1) - wCost;
      } else if (wDef.power == null && wDef.effects?.ampArcane && !wDef.effects?.dealArcane) {
        const hasArcaneSpell = allPlayables.some((x) => x.def.effects?.dealArcane || x.def.effects?.blazingAether);
        score = hasArcaneSpell ? 17 - wCost : -8;
      } else if (wDef.power == null && wDef.effects?.dealArcane) {
        score = (wDef.effects.dealArcane + (ai.turnFlags.ampArcane || 0)) * 2.3 - wCost * 0.8;
      } else {
        let effectivePower = (wDef.power || 0) + (weapon.powerCounters || 0);
        for (const wb of ai.turnFlags.nextWeaponBuffs) effectivePower += wb.power || 0;
        if (
          wDef.effects?.rosettaThorn &&
          ai.turnFlags.attackActionsPlayed > 0 &&
          ai.turnFlags.nonAttackActionsPlayed > 0
        ) {
          effectivePower += 2.5;
        }

        // Kodachi & conditional weapon Go Again checks
        let weaponGoAgain = Boolean(wDef.effects?.goAgain);
        if (wDef.effects?.weaponGoAgainIfPitchCostZero) {
          const hasZeroPitch = ai.pitch.some((c) => (getCardDef(state, c)?.cost ?? 99) === 0);
          const canPitchZero = ai.hand.some((c) => (getCardDef(state, c)?.cost ?? 99) === 0);
          if (hasZeroPitch) weaponGoAgain = true;
          else if (canPitchZero && ai.hand.length >= 2) {
            score -= 3;
          }
        }
        if (wDef.effects?.searingEmberblade && ai.turnFlags.draconicAttacksThisChain >= 2) weaponGoAgain = true;
        if (wDef.effects?.mandibleClaw && ai.turnFlags.discardedSixPlusThisTurn) weaponGoAgain = true;
        if (ai.turnFlags.nextWeaponBuffs.some((wb) => wb.grantGoAgain)) weaponGoAgain = true;

        if (wDef.effects?.anothosPitchCheck) {
          const bigInPitch = ai.pitch.filter((c) => (getCardDef(state, c)?.cost || 0) >= 3).length;
          if (bigInPitch >= 2) effectivePower += 2;
        }

        score += effectivePower * 1.5 - wCost * 0.6;
        if (weaponGoAgain) score += 6;
        if (wDef.effects?.dawnbladeCounters) score += 4.5;
        if (wDef.effects?.nebulaBlade) score += 2.5;

        const hasWeaponBuffNAA = allPlayables.some(
          (x) => isNonAttackAction(x.def) && x.def.effects?.nextWeaponBuff
        );
        if (hasWeaponBuffNAA) score -= 9;

        if (wCost >= 3 && ai.hand.length <= 1 && ai.resources < wCost) {
          score -= 20;
        }
      }
    }

    if (score > bestScore) {
      bestScore = score;
      bestAct = act;
    }
  }

  // Turn 1 / Tempo check: if best offensive play has poor value and we'd rather save a card for Arsenal/Defense
  if (!bestAct || bestScore < 0.5) {
    return legal.find((a) => a.type === 'END_TURN') || legal[0];
  }

  return bestAct;
}

function countFollowUpAttacks(state, aiIndex) {
  const ai = state.players[aiIndex];
  let count = 0;
  for (const c of ai.hand) {
    if (isAttackCard(getCardDef(state, c))) count++;
  }
  if (ai.arsenal && isAttackCard(getCardDef(state, ai.arsenal))) count++;
  for (const w of ai.weapons) {
    if (w.usedThisTurn < 1 + (w.extraSwings || 0)) count++;
  }
  return count;
}

// =========================================================================
// 3. DEFENSE EVALUATION (DEFEND STEP)
// =========================================================================

function chooseBestDefense(state, aiIndex) {
  const ai = state.players[aiIndex];
  const opp = state.players[1 - aiIndex];
  const link = getActiveChainLink(state);
  if (!link) return { type: 'SUBMIT_DEFEND', stagedCards: [] };

  const atkDef = getCardDef(state, link.attackCard);
  const totals = computeLinkTotals(state, link);
  const incomingPower = totals.power;

  // Estimate on-hit threat penalty if attack hits (netDamage >= 1 or >= 4 for Crush)
  const estimateOnHitPenalty = (netDmg) => {
    if (netDmg <= 0) return 0;
    let pen = 0;
    const fx = atkDef.effects || {};
    if (fx.destroyArsenalOnHit && ai.arsenal) pen += 4.8;
    if (fx.drawOnHit || link.drawOnHit) pen += 3.2;
    if (fx.dawnbladeCounters) pen += 3.8;
    if (getCardDef(state, opp.hero)?.effects?.dorintheaDoubleSwing && atkDef.type === 'Weapon' && !opp.turnFlags.dorintheaTriggeredThisTurn) {
      pen += 2.6;
    }
    if (fx.nebulaBlade || link.runechantsOnHit) pen += 1.6;
    if (link.goAgainOnHit || fx.goAgainOnHit) pen += opp.hand.length > 0 ? 2.2 : 0.5;
    if (netDmg >= 4) {
      if (link.crushDiscard || fx.crushDiscard) pen += 5.8;
      if (fx.crushNoGoAgainNextTurn) pen += 3.0;
      if (fx.crushWeakenNextAttack) pen += 2.4;
      if (fx.crushWeakenEquipment) pen += 1.8;
    }
    // Mask of Momentum 3rd consecutive hit
    const hasMask = opp.equipment.some((e) => !e.destroyed && getCardDef(state, e)?.effects?.maskOfMomentum);
    if (hasMask && atkDef.type === 'Action' && opp.turnFlags.consecutiveHits >= 2) {
      pen += 3.5;
    }
    return pen;
  };

  // Evaluate how valuable each hand card is to KEEP for AI's upcoming turn
  const handCardKeepValue = (card) => {
    const def = getCardDef(state, card);
    let val = 2.6;
    if (def.pitch === 3) val += 0.9; // Blues enable big turns
    if (def.effects?.goAgain) val += 1.1;
    if ((def.power || 0) >= 5) val += 1.2;
    if (def.type === 'Defense Reaction') val -= 0.4; // Defensive card anyway
    if (def.effects?.destroyArsenalOnHit || def.effects?.drawOnHit) val += 1.4;
    if (state.turnNumber === 1) val -= 2.2; // Turn 1 dual-draw! Blocking on Turn 1 is virtually FREE!
    return Math.max(0.4, val);
  };

  // Eligible blockers from hand and equipment
  const handBlockers = ai.hand
    .filter((c) => canDefendWithCard(state, aiIndex, c, 'hand'))
    .map((c) => ({ card: c, from: 'hand', defVal: getCardDef(state, c)?.defense || 0 }));

  const equipBlockers = ai.equipment
    .filter((e) => !e.destroyed && getEffectiveDefense(state, aiIndex, e) > 0 && canDefendWithCard(state, aiIndex, e, 'equipment'))
    .map((e) => ({ card: e, from: 'equipment', defVal: getEffectiveDefense(state, aiIndex, e) }));

  const allBlockers = [...handBlockers, ...equipBlockers];
  const n = Math.min(allBlockers.length, 9); // Cap subset search at 9 items (512 states max)

  let bestSubset = [];
  let bestUtility = -Infinity;

  // Check if AI has a Defense Reaction in hand/arsenal that could cover small leak later
  const hasZeroCostDReact =
    !atkDef.effects?.noDefenseReactions &&
    (ai.hand.some((c) => getCardDef(state, c)?.type === 'Defense Reaction' && (getCardDef(state, c)?.cost || 0) === 0) ||
      (ai.arsenal && getCardDef(state, ai.arsenal)?.type === 'Defense Reaction' && (getCardDef(state, ai.arsenal)?.cost || 0) === 0));

  for (let mask = 0; mask < (1 << n); mask++) {
    let totalDef = 0;
    let handUsed = 0;
    let actionUsed = 0;
    let keepLost = 0;
    let equipPenalty = 0;
    const subset = [];

    let legalSubset = true;
    for (let i = 0; i < n; i++) {
      if (!(mask & (1 << i))) continue;
      const item = allBlockers[i];
      const def = getCardDef(state, item.card);

      if (item.from === 'hand') {
        handUsed += 1;
        if (link.hasDominate && handUsed > 1) {
          legalSubset = false;
          break;
        }
        if (def.type === 'Action') {
          actionUsed += 1;
          if (link.hasOverpower && actionUsed > 1) {
            legalSubset = false;
            break;
          }
        }
        keepLost += handCardKeepValue(item.card);
      } else {
        // Equipment block penalty: Battleworn is cheap; Blade Break is precious unless low life or critical hit!
        if (def.effects?.bladeBreak) {
          equipPenalty += ai.life <= 10 ? 1.5 : 4.2;
        } else if (def.effects?.battleworn) {
          equipPenalty += item.defVal >= 2 ? 0.9 : 1.4;
        }
      }

      totalDef += item.defVal;
      subset.push({ uid: item.card.uid, from: item.from });
    }

    if (!legalSubset) continue;

    // Slight buffer if attacker has cards in hand (possible Attack Reaction) when blocking an important on-hit
    const netDamage = Math.max(0, incomingPower - totalDef);
    const overblockWaste = Math.max(0, totalDef - incomingPower);
    const preventedDmg = incomingPower - netDamage;
    const onHitPen = estimateOnHitPenalty(netDamage);

    // Life pressure multiplier: when low life, every point of damage hurts much more!
    const lifeUrgency = ai.life <= 8 ? 2.2 : (ai.life <= 16 ? 1.45 : 1.0);
    const lethalPenalty = netDamage >= ai.life ? 100 : 0;

    // If opponent has 1+ cards and an on-hit (Dawnblade/Snatch), prefer overblocking by 1-2 if cheap
    const reactionRisk =
      opp.hand.length > 0 && netDamage === 0 && overblockWaste === 0 && estimateOnHitPenalty(1) > 2.5
        ? 0.8
        : 0;

    // Small bonus for using spare blocks if we have a D-React in reserve
    const dReactBonus = hasZeroCostDReact && netDamage > 0 && netDamage <= 3 ? 0.5 : 0;

    const utility =
      preventedDmg * lifeUrgency -
      onHitPen -
      keepLost -
      equipPenalty -
      overblockWaste * 0.45 -
      reactionRisk -
      lethalPenalty +
      dReactBonus;

    if (utility > bestUtility) {
      bestUtility = utility;
      bestSubset = subset;
    }
  }

  return { type: 'SUBMIT_DEFEND', stagedCards: bestSubset };
}

// =========================================================================
// 4. REACTION STEP
// =========================================================================

function chooseBestReaction(state, aiIndex) {
  const legal = getLegalActions(state, aiIndex);
  const passAct = legal.find((a) => a.type === 'PASS_REACTION') || legal[0];
  const link = getActiveChainLink(state);
  if (!link) return passAct;

  const ai = state.players[aiIndex];
  const opp = state.players[1 - aiIndex];
  const totals = computeLinkTotals(state, link);
  const atkDef = getCardDef(state, link.attackCard);

  if (aiIndex === state.turnPlayer) {
    // Boltyn Hero Attack Reaction: Banish a card from soul to give Go Again if we have a follow-up attack or Raydn!
    const heroReact = legal.find((a) => a.type === 'ACTIVATE_HERO_REACTION');
    if (heroReact && countFollowUpAttacks(state, aiIndex) > 0) {
      return heroReact;
    }

    // Attacker AI: look for reaction that pushes lethal, triggers critical on-hit, or gives strong card draw!
    const reactionActs = legal.filter(
      (a) => a.type === 'PLAY_REACTION' || a.type === 'ACTIVATE_EQUIPMENT_REACTION'
    );
    if (reactionActs.length === 0) return passAct;

    let bestAct = null;
    let bestGain = 0;

    for (const act of reactionActs) {
      if (act.type === 'ACTIVATE_EQUIPMENT_REACTION') {
        // Breaking Scales (+1): worth cracking if currently blocked by 0 or gives lethal/mask draw
        if (totals.netDamage === 0 || totals.netDamage + 1 >= opp.life) {
          if (2.5 > bestGain) {
            bestGain = 2.5;
            bestAct = act;
          }
        }
        continue;
      }

      const card = act.from === 'arsenal' ? ai.arsenal : ai.hand.find((c) => c.uid === act.cardUid);
      const def = getCardDef(state, card);
      const fx = def.effects || {};
      const pitchIdx = (def.pitch || 1) - 1;
      const cost = getCardCost(state, aiIndex, card, act.from);

      const hadHandDef = link.defendingCards.some((d) => d.from === 'hand');
      let bonus = fx.reactionPower ? (fx.reactionPower[pitchIdx] || 0) : 0;
      if (fx.repriseReactionPower && hadHandDef) bonus += fx.repriseReactionPower[pitchIdx] || 0;
      else if (fx.baseReactionPower && !hadHandDef) bonus += fx.baseReactionPower[pitchIdx] || 0;

      const newNet = Math.max(0, totals.power + bonus - totals.defense);
      const damageAdded = newNet - totals.netDamage;
      const flippedToHit = totals.netDamage === 0 && newNet > 0;

      let value = damageAdded * 1.3;
      if (flippedToHit) {
        if (atkDef.effects?.dawnbladeCounters) value += 4.5;
        if (atkDef.effects?.destroyArsenalOnHit && opp.arsenal) value += 4.5;
        if (atkDef.effects?.drawOnHit || link.drawOnHit) value += 3.5;
        if (fx.reactionGoAgainOnHit || fx.reactionGrantGoAgain) value += ai.hand.length > 1 ? 3.0 : 0.5;
      }
      if (fx.reactionDraw || (fx.repriseDraw && hadHandDef)) value += 3.2;
      if (fx.pummelDiscardOnHit && newNet > 0 && opp.hand.length > 0) value += 3.5;
      if (fx.reactionAdditionalWeaponSwing && ai.hand.length >= 1) value += 4.0;
      if (fx.repriseBounceDefender && hadHandDef) value += 3.8;
      if (newNet >= opp.life) value += 100;

      // Subtract cost of pitching cards if cost > resources
      const pitchNeeded = Math.max(0, cost - ai.resources);
      const opportunityCost = (act.from === 'hand' ? 1.8 : 1.0) + pitchNeeded * 1.4;
      const netValue = value - opportunityCost;

      if (netValue > bestGain && netValue > 1.2) {
        bestGain = netValue;
        bestAct = act;
      }
    }

    return bestAct || passAct;
  } else {
    // Defender AI: play Defense Reactions when facing significant damage, lethal, or dangerous on-hits!
    const dReacts = legal.filter((a) => a.type === 'PLAY_REACTION');
    if (dReacts.length === 0 || totals.netDamage <= 0) return passAct;

    let bestAct = null;
    let bestSave = 0;

    for (const act of dReacts) {
      const card = act.from === 'arsenal' ? ai.arsenal : ai.hand.find((c) => c.uid === act.cardUid);
      const def = getCardDef(state, card);
      const cost = getCardCost(state, aiIndex, card, act.from);
      const blockAmt = def.defense || 0;
      const blocked = Math.min(totals.netDamage, blockAmt);
      const newNet = totals.netDamage - blocked;

      let value = blocked * (ai.life <= 10 ? 2.1 : 1.25);
      if (totals.netDamage >= ai.life && newNet < ai.life) value += 100;
      if (totals.netDamage > 0 && newNet === 0) {
        if (atkDef.effects?.destroyArsenalOnHit && ai.arsenal) value += 4.5;
        if (atkDef.effects?.dawnbladeCounters) value += 3.8;
        if (atkDef.effects?.drawOnHit) value += 3.0;
      }
      if (totals.netDamage >= 4 && newNet < 4 && atkDef.keywords?.includes('Crush')) {
        value += 4.5;
      }

      const pitchNeeded = Math.max(0, cost - ai.resources);
      const cardCost = (act.from === 'hand' ? 2.2 : 0.8) + pitchNeeded * 1.8;
      const netValue = value - cardCost;

      if (netValue > bestSave && netValue > 0.6) {
        bestSave = netValue;
        bestAct = act;
      }
    }

    return bestAct || passAct;
  }
}

// =========================================================================
// 5. ARCANE BARRIER, KATSU TUTOR, AND ARSENAL
// =========================================================================

function chooseBestSink(state, aiIndex) {
  const legal = getLegalActions(state, aiIndex);
  const sinkActs = legal.filter((a) => a.type === 'SINK_TO_BOTTOM');
  const skipAct = legal.find((a) => a.type === 'SKIP_SINK') || legal[0];
  if (sinkActs.length === 0) return skipAct;

  const ai = state.players[aiIndex];
  let worstAct = null;
  let lowestScore = Infinity;

  for (const act of sinkActs) {
    const card = ai.hand.find((c) => c.uid === act.cardUid);
    const def = getCardDef(state, card);
    const score = (def.power || 0) + (def.defense || 0) + (def.effects?.goAgain ? 2 : 0) + (def.pitch === 3 ? 1.5 : 0);
    if (score < lowestScore) {
      lowestScore = score;
      worstAct = act;
    }
  }
  // Sink if the weakest card is mediocre (score <= 6), otherwise keep hand
  return worstAct && lowestScore <= 6 ? worstAct : skipAct;
}

function chooseBestArrowToLoad(state, aiIndex) {
  const legal = getLegalActions(state, aiIndex);
  const loadActs = legal.filter((a) => a.type === 'LOAD_ARROW_CARD');
  if (loadActs.length === 0) return legal[0];

  const ai = state.players[aiIndex];
  let bestAct = loadActs[0];
  let bestScore = -Infinity;
  for (const act of loadActs) {
    const card = ai.hand.find((c) => c.uid === act.cardUid);
    const def = getCardDef(state, card);
    const cost = getCardCost(state, aiIndex, card, 'arsenal');
    const affordable = getMaxPitchResources(ai, state, [card.uid]) >= cost;
    const score = (affordable ? 15 : 0) + (def.power || 0) * 1.5 - (def.pitch || 1) * 2;
    if (score > bestScore) {
      bestScore = score;
      bestAct = act;
    }
  }
  return bestAct;
}

function chooseBestCharge(state, aiIndex) {
  const legal = getLegalActions(state, aiIndex);
  const chargeActs = legal.filter((a) => a.type === 'CHARGE_CARD');
  const doneAct = legal.find((a) => a.type === 'DONE_CHARGE') || legal[0];
  if (chargeActs.length === 0) return doneAct;

  const ai = state.players[aiIndex];
  const pc = state.pendingCharge;

  // For V of the Vanguard ("any"), stop after charging 1-2 cards if hand is getting small
  if (pc.maxCharges > 1 && pc.chargedCards.length >= 2 && ai.hand.length <= 1) {
    return doneAct;
  }

  let bestAct = null;
  let bestScore = -Infinity;

  for (const act of chargeActs) {
    const card = ai.hand.find((c) => c.uid === act.cardUid);
    const def = getCardDef(state, card);
    let score = 0;

    // Strongly prefer charging Yellow (pitch 2) and Light cards (Solflare Bannerets are prime!)
    if (def.pitch === 2) score += 6;
    if (def.subtypes?.includes('Light')) score += 2.5;
    if (def.effects?.solflareDefenseBonus || def.effects?.solflareResourceOnHit) score += 7;
    if (ai.turnFlags.chargedThisTurn === 0) score += 4;

    // Don't charge away high-power Red finishers if we have a Yellow to charge instead
    if (def.pitch === 1 && (def.power || 0) >= 4) score -= 3;
    if (def.type === 'Defense Reaction') score -= 2.5;

    if (score > bestScore) {
      bestScore = score;
      bestAct = act;
    }
  }

  // Only charge if beneficial (score >= 1.5, or first charge of turn for Boltyn/Raydn synergy)
  if (bestAct && (bestScore >= 1.5 || ai.turnFlags.chargedThisTurn === 0)) {
    return bestAct;
  }
  return doneAct;
}

function chooseArcaneBarrier(state, aiIndex) {
  const legal = getLegalActions(state, aiIndex);
  const ai = state.players[aiIndex];
  const pending = state.pendingArcane;
  if (!pending) return legal[0];

  // Prevent using existing floating resources freely, or pitch blues if lethal / high arcane
  let bestPrevent = 0;
  for (const act of legal) {
    if (act.preventAmount <= ai.resources && act.preventAmount > bestPrevent) {
      bestPrevent = act.preventAmount;
    }
  }
  if (pending.amount >= ai.life) {
    // Prevent as much as possible to survive!
    bestPrevent = Math.max(...legal.map((a) => a.preventAmount));
  }
  return legal.find((a) => a.preventAmount === bestPrevent) || legal[0];
}

function chooseKatsuTutor(state, aiIndex) {
  const legal = getLegalActions(state, aiIndex);
  const ai = state.players[aiIndex];
  const tutorActs = legal.filter((a) => a.type === 'TRIGGER_KATSU_TUTOR');
  if (tutorActs.length === 0 || ai.hand.length <= 1) {
    return legal.find((a) => a.type === 'SKIP_KATSU_TUTOR') || legal[0];
  }

  // Discard weakest card (e.g., low-power blue or redundant 2-block) if we have AP or want to upgrade
  let worstAct = tutorActs[0];
  let lowestVal = Infinity;
  for (const act of tutorActs) {
    const def = getCardDef(state, ai.hand.find((c) => c.uid === act.discardUid));
    const val = (def.power || 0) + (def.defense || 0) + (def.pitch || 0);
    if (val < lowestVal) {
      lowestVal = val;
      worstAct = act;
    }
  }
  return worstAct;
}

function chooseBestArsenal(state, aiIndex) {
  const legal = getLegalActions(state, aiIndex);
  const setActs = legal.filter((a) => a.type === 'SET_ARSENAL');
  if (setActs.length === 0) return legal[0];

  const ai = state.players[aiIndex];
  let bestAct = setActs[0];
  let bestScore = -Infinity;

  for (const act of setActs) {
    const card = ai.hand.find((c) => c.uid === act.cardUid);
    const def = getCardDef(state, card);
    let score = 0;

    // Defense Reactions & 0-1 cost powerhouse Attacks are prime Arsenal targets!
    if (def.type === 'Defense Reaction') score += 10 + (def.defense || 0);
    else if (def.type === 'Attack Reaction') score += 6;
    else if (isAttackCard(def)) {
      score += 5 + (def.power || 0) - (def.cost || 0) * 1.4;
      if (def.effects?.destroyArsenalOnHit || def.effects?.drawOnHit) score += 3;
    } else if (isNonAttackAction(def)) {
      score += 4 - (def.cost || 0);
    }

    // Penalize arsenaling pure pitch Blues (you cannot pitch from Arsenal!)
    if (def.pitch === 3 && (def.cost || 0) >= 3) score -= 5;

    if (score > bestScore) {
      bestScore = score;
      bestAct = act;
    }
  }

  return bestAct;
}
