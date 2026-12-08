/**
 * Flesh and Blood Classic Constructed Card Database & Prebuilt 60-card CC Decks.
 *
 * Resource / Pitch convention in FAB:
 * - pitch: 1 (Red)   -> generates 1 resource when pitched
 * - pitch: 2 (Yellow)-> generates 2 resources when pitched
 * - pitch: 3 (Blue)  -> generates 3 resources when pitched
 */

export const PITCH_COLOR = {
  1: 'red',
  2: 'yellow',
  3: 'blue',
};

export const PITCH_LABEL = {
  1: 'Red (1)',
  2: 'Yellow (2)',
  3: 'Blue (3)',
};

function card(def) {
  return {
    cost: null,
    pitch: null,
    power: null,
    defense: null,
    subtypes: [],
    keywords: [],
    text: '',
    ...def,
  };
}

/**
 * Helper to register red/yellow/blue variants of a card with pitch-scaled stats.
 */
function makePitchSet(baseId, name, cls, type, {
  subtypes = [],
  cost = 0,
  powers = null,   // [red, yellow, blue]
  defenses = null, // [red, yellow, blue] or single number
  keywords = [],
  text = '',
  effects = {},
}) {
  const entries = {};
  [1, 2, 3].forEach((pitch, idx) => {
    const color = PITCH_COLOR[pitch];
    const id = `${baseId}_${color}`;
    const power = Array.isArray(powers) ? powers[idx] : powers;
    const defense = Array.isArray(defenses) ? defenses[idx] : defenses;
    entries[id] = card({
      id,
      name,
      class: cls,
      type,
      subtypes,
      pitch,
      cost,
      power,
      defense,
      keywords: [...keywords],
      text,
      effects: { ...effects },
    });
  });
  return entries;
}

export const CARD_DATABASE = {
  // =========================================================================
  // HEROES (Adult Classic Constructed)
  // =========================================================================
  ira_scarlet_revenger: card({
    id: 'ira_scarlet_revenger',
    name: 'Ira, Scarlet Revenger',
    class: 'Ninja',
    type: 'Hero',
    subtypes: ['Adult'],
    life: 40,
    intellect: 4,
    text: 'Your second attack each turn gains +1 power.',
    effects: { secondAttackBonus: 1 },
  }),

  katsu_the_wanderer: card({
    id: 'katsu_the_wanderer',
    name: 'Katsu, the Wanderer',
    class: 'Ninja',
    type: 'Hero',
    subtypes: ['Adult'],
    life: 40,
    intellect: 4,
    text: 'Once per turn, when an attack action card you control hits, you may discard a card to search your deck for a 0-cost card, put it into play/hand, and shuffle.',
    effects: { katsuTutor: true },
  }),

  dorinthea_ironsong: card({
    id: 'dorinthea_ironsong',
    name: 'Dorinthea Ironsong',
    class: 'Warrior',
    type: 'Hero',
    subtypes: ['Adult'],
    life: 40,
    intellect: 4,
    text: 'Once per turn, when a weapon attack you control hits, that weapon may attack an additional time this turn and you gain 1 Action Point.',
    effects: { dorintheaDoubleSwing: true },
  }),

  bravo_showstopper: card({
    id: 'bravo_showstopper',
    name: 'Bravo, Showstopper',
    class: 'Guardian',
    type: 'Hero',
    subtypes: ['Adult'],
    life: 40,
    intellect: 4,
    text: 'Action — Pay 2 resources: Your next attack action card with cost 3 or greater gains Dominate this turn. Go again.',
    effects: {
      heroAction: {
        cost: 2,
        goAgain: true,
        nextAttackMinCost: 3,
        grantDominate: true,
        label: 'Hero Ability: Grant Dominate (2 Res)',
      },
    },
  }),

  viserai_rune_blood: card({
    id: 'viserai_rune_blood',
    name: 'Viserai, Rune Blood',
    class: 'Runeblade',
    type: 'Hero',
    subtypes: ['Adult'],
    life: 40,
    intellect: 4,
    text: 'Whenever you play a Runeblade card, if you have played a non-attack action card this turn, create a Runechant token.',
    effects: { viseraiRunechant: true },
  }),

  // =========================================================================
  // WEAPONS
  // =========================================================================
  harmonized_kodachi: card({
    id: 'harmonized_kodachi',
    name: 'Harmonized Kodachi',
    class: 'Ninja',
    type: 'Weapon',
    subtypes: ['Dagger', '1H'],
    cost: 0,
    power: 1,
    keywords: ['Once per Turn'],
    text: 'Action — 0: Attack. If you have a card in your pitch zone with cost 0, Harmonized Kodachi gains Go again.',
    effects: { weaponGoAgainIfPitchCostZero: true },
  }),

  dawnblade: card({
    id: 'dawnblade',
    name: 'Dawnblade',
    class: 'Warrior',
    type: 'Weapon',
    subtypes: ['Sword', '2H'],
    cost: 1,
    power: 3,
    keywords: ['Once per Turn'],
    text: 'Action — 1: Attack. Whenever Dawnblade hits, put a +1 power counter on it. If it did not hit twice or hit at end of turn without hitting, counters reset when missed.',
    effects: { dawnbladeCounters: true },
  }),

  anothos: card({
    id: 'anothos',
    name: 'Anothos',
    class: 'Guardian',
    type: 'Weapon',
    subtypes: ['Hammer', '2H'],
    cost: 3,
    power: 4,
    keywords: ['Once per Turn'],
    text: 'Action — 3: Attack. If you have 2 or more cards in your pitch zone with cost 3 or greater, Anothos gains +2 power.',
    effects: { anothosPitchCheck: true },
  }),

  nebula_blade: card({
    id: 'nebula_blade',
    name: 'Nebula Blade',
    class: 'Runeblade',
    type: 'Weapon',
    subtypes: ['Sword', '2H'],
    cost: 2,
    power: 4,
    keywords: ['Once per Turn'],
    text: 'Action — 2: Attack. If you have dealt arcane damage this turn, Nebula Blade gains +1 power. When this hits, create a Runechant token.',
    effects: { nebulaBlade: true },
  }),

  // =========================================================================
  // EQUIPMENT
  // =========================================================================
  crown_of_providence: card({
    id: 'crown_of_providence',
    name: 'Crown of Providence',
    class: 'Generic',
    type: 'Equipment',
    subtypes: ['Head'],
    defense: 2,
    keywords: ['Blade Break'],
    text: 'Blade Break. When Crown of Providence defends, you may cycle 1 card from hand/arsenal to bottom and draw 1.',
    effects: { bladeBreak: true, crownCycleOnDefend: true },
  }),

  fyendals_spring_tunic: card({
    id: 'fyendals_spring_tunic',
    name: "Fyendal's Spring Tunic",
    class: 'Generic',
    type: 'Equipment',
    subtypes: ['Chest'],
    defense: 1,
    keywords: ['Blade Break'],
    text: 'At start of your turn, gain 1 energy counter (max 3). Action/Instant — Remove 3 counters: Gain 1 resource.',
    effects: { bladeBreak: true, tunic: true },
  }),

  goliath_gauntlet: card({
    id: 'goliath_gauntlet',
    name: 'Goliath Gauntlet',
    class: 'Generic',
    type: 'Equipment',
    subtypes: ['Arms'],
    defense: 0,
    text: 'Action — Destroy Goliath Gauntlet: Your next attack action card with cost 2 or greater gains +2 power this turn. Go again.',
    effects: {
      equipAction: {
        cost: 0,
        destroySelf: true,
        goAgain: true,
        nextAttackMinCost: 2,
        powerBonus: 2,
        label: 'Destroy: Next Cost 2+ Attack +2 Power',
      },
    },
  }),

  nullrune_boots: card({
    id: 'nullrune_boots',
    name: 'Nullrune Boots',
    class: 'Generic',
    type: 'Equipment',
    subtypes: ['Legs'],
    defense: 0,
    keywords: ['Arcane Barrier 1'],
    text: 'Arcane Barrier 1 (Pay 1 resource to prevent 1 arcane damage).',
    effects: { arcaneBarrier: 1 },
  }),

  nullrune_gloves: card({
    id: 'nullrune_gloves',
    name: 'Nullrune Gloves',
    class: 'Generic',
    type: 'Equipment',
    subtypes: ['Arms'],
    defense: 0,
    keywords: ['Arcane Barrier 1'],
    text: 'Arcane Barrier 1 (Pay 1 resource to prevent 1 arcane damage).',
    effects: { arcaneBarrier: 1 },
  }),

  mask_of_momentum: card({
    id: 'mask_of_momentum',
    name: 'Mask of Momentum',
    class: 'Ninja',
    type: 'Equipment',
    subtypes: ['Head'],
    defense: 0,
    keywords: ['Blade Break'],
    text: 'When an attack action card you control is the 3rd or more chain link in a row to hit, draw a card.',
    effects: { bladeBreak: true, maskOfMomentum: true },
  }),

  breaking_scales: card({
    id: 'breaking_scales',
    name: 'Breaking Scales',
    class: 'Ninja',
    type: 'Equipment',
    subtypes: ['Arms'],
    defense: 1,
    keywords: ['Blade Break'],
    text: 'Attack Reaction — Destroy Breaking Scales: Target attack with Combo gains +1 power.',
    effects: { bladeBreak: true, breakingScalesReaction: true },
  }),

  breeze_rider_boots: card({
    id: 'breeze_rider_boots',
    name: 'Breeze Rider Boots',
    class: 'Ninja',
    type: 'Equipment',
    subtypes: ['Legs'],
    defense: 1,
    keywords: ['Blade Break'],
    text: 'Action — Destroy Breeze Rider Boots: Your Ninja attack action cards gain Go again this turn. Go again.',
    effects: {
      bladeBreak: true,
      equipAction: {
        cost: 0,
        destroySelf: true,
        goAgain: true,
        grantNinjaGoAgain: true,
        label: 'Destroy: Ninja Attacks Gain Go Again',
      },
    },
  }),

  braveforge_bracers: card({
    id: 'braveforge_bracers',
    name: 'Braveforge Bracers',
    class: 'Warrior',
    type: 'Equipment',
    subtypes: ['Arms'],
    defense: 2,
    keywords: ['Battleworn'],
    text: 'Battleworn. Action — Pay 1 resource: If a weapon attack hit this turn, your next weapon attack gains +1 power. Go again.',
    effects: {
      battleworn: true,
      equipAction: {
        cost: 1,
        oncePerTurn: true,
        requiresWeaponHit: true,
        goAgain: true,
        nextWeaponBonus: 1,
        label: '1 Res: Next Weapon +1 Power (if hit)',
      },
    },
  }),

  refraction_bolters: card({
    id: 'refraction_bolters',
    name: 'Refraction Bolters',
    class: 'Warrior',
    type: 'Equipment',
    subtypes: ['Legs'],
    defense: 1,
    keywords: ['Blade Break'],
    text: 'Action — Destroy Refraction Bolters: If a weapon attack hit this turn, you gain 1 Action Point. Go again.',
    effects: {
      bladeBreak: true,
      equipAction: {
        cost: 0,
        destroySelf: true,
        requiresWeaponHit: true,
        goAgain: true,
        label: 'Destroy: Gain Go Again for Weapon',
      },
    },
  }),

  helm_of_isens_peak: card({
    id: 'helm_of_isens_peak',
    name: "Helm of Isen's Peak",
    class: 'Guardian',
    type: 'Equipment',
    subtypes: ['Head'],
    defense: 2,
    keywords: ['Battleworn'],
    text: 'Battleworn (If it defends, put a -1 defense counter on it when the combat chain closes).',
    effects: { battleworn: true },
  }),

  tectonic_plating: card({
    id: 'tectonic_plating',
    name: 'Tectonic Plating',
    class: 'Guardian',
    type: 'Equipment',
    subtypes: ['Chest'],
    defense: 2,
    keywords: ['Battleworn'],
    text: 'Battleworn. Action — Pay 1 resource: Create a Seismic Surge token (next Guardian attack costs 1 less). Go again.',
    effects: {
      battleworn: true,
      equipAction: {
        cost: 1,
        oncePerTurn: true,
        goAgain: true,
        createSeismicSurge: 1,
        label: '1 Res: Create Seismic Surge',
      },
    },
  }),

  crater_fist: card({
    id: 'crater_fist',
    name: 'Crater Fist',
    class: 'Guardian',
    type: 'Equipment',
    subtypes: ['Arms'],
    defense: 2,
    keywords: ['Battleworn'],
    text: 'Battleworn. Action — Pay 2, Destroy Crater Fist: Your next Guardian attack action card gains +2 power this turn. Go again.',
    effects: {
      battleworn: true,
      equipAction: {
        cost: 2,
        destroySelf: true,
        goAgain: true,
        nextAttackClass: 'Guardian',
        powerBonus: 2,
        label: '2 Res, Destroy: Next Guardian Attack +2 Power',
      },
    },
  }),

  ironrot_legs: card({
    id: 'ironrot_legs',
    name: 'Ironrot Legs',
    class: 'Generic',
    type: 'Equipment',
    subtypes: ['Legs'],
    defense: 1,
    keywords: ['Blade Break'],
    text: 'Blade Break (If it defends, destroy it when the combat chain closes).',
    effects: { bladeBreak: true },
  }),

  aether_ironweave: card({
    id: 'aether_ironweave',
    name: 'Aether Ironweave',
    class: 'Runeblade',
    type: 'Equipment',
    subtypes: ['Chest'],
    defense: 1,
    keywords: ['Battleworn'],
    text: 'Battleworn. Action — Destroy Aether Ironweave: If you have played an attack action and non-attack action this turn, gain 2 resources. Go again.',
    effects: {
      battleworn: true,
      equipAction: {
        cost: 0,
        destroySelf: true,
        goAgain: true,
        requiresAttackAndNonAttack: true,
        gainResources: 2,
        label: 'Destroy: Gain 2 Resources (Atk + NAA)',
      },
    },
  }),

  grasp_of_the_arknight: card({
    id: 'grasp_of_the_arknight',
    name: 'Grasp of the Arknight',
    class: 'Runeblade',
    type: 'Equipment',
    subtypes: ['Arms'],
    defense: 2,
    keywords: ['Battleworn'],
    text: 'Battleworn. Action — Pay 2 resources: Create a Runechant token. Go again.',
    effects: {
      battleworn: true,
      equipAction: {
        cost: 2,
        oncePerTurn: true,
        goAgain: true,
        createRunechants: 1,
        label: '2 Res: Create 1 Runechant',
      },
    },
  }),

  arcanite_skullcap: card({
    id: 'arcanite_skullcap',
    name: 'Arcanite Skullcap',
    class: 'Generic',
    type: 'Equipment',
    subtypes: ['Head'],
    defense: 1,
    keywords: ['Battleworn'],
    text: 'Battleworn. If you have less life than your opponent, Arcanite Skullcap gains +1 defense (up to 2).',
    effects: { battleworn: true, skullcapBonus: true },
  }),

  // =========================================================================
  // GENERIC CARDS
  // =========================================================================
  ...makePitchSet('command_and_conquer', 'Command and Conquer', 'Generic', 'Action', {
    subtypes: ['Attack'],
    cost: 2,
    powers: [6, 5, 4],
    defenses: [3, 3, 3],
    keywords: ['No Defense Reactions'],
    text: 'Defense reaction cards cannot be played to this chain link. When this hits, destroy all cards in the defending hero\'s arsenal.',
    effects: { noDefenseReactions: true, destroyArsenalOnHit: true },
  }),

  ...makePitchSet('enlightened_strike', 'Enlightened Strike', 'Generic', 'Action', {
    subtypes: ['Attack'],
    cost: 0,
    powers: [5, 4, 3],
    defenses: [3, 3, 3],
    keywords: ['Go again'],
    text: 'As an additional cost, put a card from hand on bottom of deck (auto/optional mode here: gains +2 power or Go again; modeled as clean 0-cost 5/4/3 Go again).',
    effects: { goAgain: true },
  }),

  ...makePitchSet('snatch', 'Snatch', 'Generic', 'Action', {
    subtypes: ['Attack'],
    cost: 0,
    powers: [4, 3, 2],
    defenses: [2, 2, 2],
    text: 'When Snatch hits, draw a card.',
    effects: { drawOnHit: 1 },
  }),

  ...makePitchSet('wounding_blow', 'Wounding Blow', 'Generic', 'Action', {
    subtypes: ['Attack'],
    cost: 0,
    powers: [4, 3, 2],
    defenses: [2, 2, 2],
    text: 'A crisp 0-cost generic attack.',
  }),

  ...makePitchSet('ravenous_rabble', 'Ravenous Rabble', 'Generic', 'Action', {
    subtypes: ['Attack'],
    cost: 0,
    powers: [4, 3, 2],
    defenses: [2, 2, 2],
    keywords: ['Go again'],
    text: 'Go again.',
    effects: { goAgain: true },
  }),

  ...makePitchSet('scar_for_a_scar', 'Scar for a Scar', 'Generic', 'Action', {
    subtypes: ['Attack'],
    cost: 0,
    powers: [4, 3, 2],
    defenses: [2, 2, 2],
    text: 'If you have less life than an opposing hero, Scar for a Scar gains Go again.',
    effects: { goAgainIfLessLife: true },
  }),

  ...makePitchSet('pummel', 'Pummel', 'Generic', 'Attack Reaction', {
    cost: 2,
    defenses: [2, 2, 2],
    text: 'Target Hammer or Attack Action with cost 2+ gains +4/+3/+2 power. When it hits, the defending hero discards a random card.',
    effects: { reactionPower: [4, 3, 2], pummelDiscardOnHit: true, pummelMinCostOrHammer: true },
  }),

  ...makePitchSet('razor_reflex', 'Razor Reflex', 'Generic', 'Attack Reaction', {
    cost: 1,
    defenses: [2, 2, 2],
    text: 'Target weapon or Attack Action with cost 1 or less gains +3/+2/+1 power and Go again.',
    effects: { reactionPower: [3, 2, 1], reactionGrantGoAgain: true, razorCondition: true },
  }),

  ...makePitchSet('sink_below', 'Sink Below', 'Generic', 'Defense Reaction', {
    cost: 0,
    defenses: [4, 3, 2],
    text: 'You may put a card from your hand on the bottom of your deck. If you do, draw a card.',
    effects: { cycleOnResolve: true },
  }),

  ...makePitchSet('fate_foreseen', 'Fate Foreseen', 'Generic', 'Defense Reaction', {
    cost: 0,
    defenses: [4, 3, 2],
    text: 'Opt 1 (Look at top card of deck; put on bottom if blue/low value).',
    effects: { opt: 1 },
  }),

  ...makePitchSet('unmovable', 'Unmovable', 'Generic', 'Defense Reaction', {
    cost: 3,
    defenses: [7, 6, 5],
    text: 'If Unmovable is played from Arsenal, it costs 1 less.',
    effects: { cheaperFromArsenal: 1 },
  }),

  // =========================================================================
  // NINJA CARDS
  // =========================================================================
  ...makePitchSet('head_jab', 'Head Jab', 'Ninja', 'Action', {
    subtypes: ['Attack'],
    cost: 0,
    powers: [3, 2, 1],
    defenses: [2, 2, 2],
    keywords: ['Go again'],
    text: 'Go again.',
    effects: { goAgain: true },
  }),

  ...makePitchSet('leg_tap', 'Leg Tap', 'Ninja', 'Action', {
    subtypes: ['Attack'],
    cost: 0,
    powers: [4, 3, 2],
    defenses: [2, 2, 2],
    keywords: ['Go again'],
    text: 'Go again.',
    effects: { goAgain: true },
  }),

  ...makePitchSet('surging_strike', 'Surging Strike', 'Ninja', 'Action', {
    subtypes: ['Attack'],
    cost: 1,
    powers: [5, 4, 3],
    defenses: [2, 2, 2],
    keywords: ['Go again'],
    text: 'Go again.',
    effects: { goAgain: true },
  }),

  ...makePitchSet('whelming_gustwave', 'Whelming Gustwave', 'Ninja', 'Action', {
    subtypes: ['Attack'],
    cost: 0,
    powers: [3, 2, 1],
    defenses: [3, 3, 3],
    keywords: ['Combo'],
    text: 'Combo — If Surging Strike was the last attack this combat chain, this gains +1 power, Go again, and "When this hits, draw a card."',
    effects: {
      comboRequires: ['Surging Strike'],
      comboBonusPower: 1,
      comboGoAgain: true,
      comboDrawOnHit: 1,
    },
  }),

  ...makePitchSet('mugenshi_release', 'Mugenshi: RELEASE', 'Ninja', 'Action', {
    subtypes: ['Attack'],
    cost: 1,
    powers: [5, 4, 3],
    defenses: [3, 3, 3],
    keywords: ['Combo', 'Go again'],
    text: 'Go again. Combo — If Whelming Gustwave was the last attack this combat chain, gains +1 power and draws a card on hit.',
    effects: {
      goAgain: true,
      comboRequires: ['Whelming Gustwave'],
      comboBonusPower: 1,
      comboDrawOnHit: 1,
    },
  }),

  ...makePitchSet('fluster_fist', 'Fluster Fist', 'Ninja', 'Action', {
    subtypes: ['Attack'],
    cost: 0,
    powers: [4, 3, 2],
    defenses: [2, 2, 2],
    keywords: ['Combo'],
    text: 'Combo — If Head Jab was the last attack this combat chain, Fluster Fist gains +1 power and Go again.',
    effects: {
      comboRequires: ['Head Jab'],
      comboBonusPower: 1,
      comboGoAgain: true,
    },
  }),

  ...makePitchSet('torrent_of_tempo', 'Torrent of Tempo', 'Ninja', 'Action', {
    subtypes: ['Attack'],
    cost: 0,
    powers: [4, 3, 2],
    defenses: [3, 3, 3],
    text: 'When Torrent of Tempo hits, it gains Go again.',
    effects: { goAgainOnHit: true },
  }),

  ...makePitchSet('ancestral_empowerment', 'Ancestral Empowerment', 'Ninja', 'Attack Reaction', {
    cost: 0,
    defenses: [2, 2, 2],
    text: 'Target Ninja attack action card gains +1 power. Draw a card.',
    effects: { reactionPower: [1, 1, 1], reactionDraw: 1, ninjaAttackActionOnly: true },
  }),

  ...makePitchSet('flying_kick', 'Flying Kick', 'Ninja', 'Action', {
    subtypes: ['Attack'],
    cost: 1,
    powers: [5, 4, 3],
    defenses: [3, 3, 3],
    text: 'If Flying Kick is the 3rd or higher chain link, it gains +2 power.',
    effects: { chainLink3Bonus: 2 },
  }),

  // =========================================================================
  // WARRIOR CARDS
  // =========================================================================
  ...makePitchSet('warriors_valor', "Warrior's Valor", 'Warrior', 'Action', {
    cost: 1,
    defenses: [3, 3, 3],
    keywords: ['Go again'],
    text: 'Your next weapon attack this turn gains +3/+2/+1 power and "When this hits, it gains Go again." Go again.',
    effects: {
      goAgain: true,
      nextWeaponBuff: { power: [3, 2, 1], goAgainOnHit: true },
    },
  }),

  ...makePitchSet('sharpen_steel', 'Sharpen Steel', 'Warrior', 'Action', {
    cost: 0,
    defenses: [3, 3, 3],
    keywords: ['Go again'],
    text: 'Your next weapon attack this turn gains +3/+2/+1 power. Go again.',
    effects: {
      goAgain: true,
      nextWeaponBuff: { power: [3, 2, 1] },
    },
  }),

  ...makePitchSet('driving_blade', 'Driving Blade', 'Warrior', 'Action', {
    cost: 1,
    defenses: [3, 3, 3],
    keywords: ['Go again'],
    text: 'Your next weapon attack this turn gains +3/+2/+1 power and Go again. Go again.',
    effects: {
      goAgain: true,
      nextWeaponBuff: { power: [3, 2, 1], grantGoAgain: true },
    },
  }),

  ...makePitchSet('spoil_of_war', 'Spoils of War', 'Warrior', 'Action', {
    cost: 1,
    defenses: [3, 3, 3],
    keywords: ['Go again'],
    text: 'Your next weapon attack this turn gains +2 power and "When this hits, gain 1 resource." Go again.',
    effects: {
      goAgain: true,
      nextWeaponBuff: { power: [2, 2, 2], gainResourceOnHit: 1 },
    },
  }),

  ...makePitchSet('steelblade_supremacy', 'Steelblade Supremacy', 'Warrior', 'Action', {
    cost: 2,
    defenses: [3, 3, 3],
    keywords: ['Go again'],
    text: 'Your next weapon attack this turn gains +2 power and "When this hits, draw a card." Go again.',
    effects: {
      goAgain: true,
      nextWeaponBuff: { power: [2, 2, 2], drawOnHit: 1 },
    },
  }),

  ...makePitchSet('ironsong_response', 'Ironsong Response', 'Warrior', 'Attack Reaction', {
    cost: 1,
    defenses: [3, 3, 3],
    keywords: ['Reprise'],
    text: 'Reprise — If the defending hero has defended with a card from their hand this chain link, target weapon gains +3/+2/+1 power.',
    effects: { weaponOnly: true, repriseReactionPower: [3, 2, 1], baseReactionPower: [1, 1, 0] },
  }),

  ...makePitchSet('overpower_reaction', 'Overpower', 'Warrior', 'Attack Reaction', {
    cost: 1,
    defenses: [3, 3, 3],
    keywords: ['Reprise'],
    text: 'Target weapon gains +4/+3/+2 power. Reprise — If defender blocked from hand, draw a card.',
    effects: { weaponOnly: true, reactionPower: [4, 3, 2], repriseDraw: 1 },
  }),

  ...makePitchSet('singing_steelblade', 'Singing Steelblade', 'Warrior', 'Attack Reaction', {
    cost: 1,
    defenses: [3, 3, 3],
    text: 'Target weapon gains +2 power and "When this hits, it gains Go again."',
    effects: { weaponOnly: true, reactionPower: [2, 2, 2], reactionGoAgainOnHit: true },
  }),

  ...makePitchSet('twinning_blade', 'Twinning Blade', 'Warrior', 'Attack Reaction', {
    cost: 1,
    defenses: [3, 3, 3],
    text: 'Your weapon may attack an additional time this turn and you gain 1 Action Point.',
    effects: { weaponOnly: true, reactionPower: [0, 0, 0], reactionAdditionalWeaponSwing: true },
  }),

  ...makePitchSet('rout', 'Rout', 'Warrior', 'Attack Reaction', {
    cost: 1,
    defenses: [3, 3, 3],
    keywords: ['Reprise'],
    text: 'Target weapon gains +3/+2/+1 power. Reprise — Return 1 defending non-equipment card to defender\'s hand.',
    effects: { weaponOnly: true, reactionPower: [3, 2, 1], repriseBounceDefender: true },
  }),

  // =========================================================================
  // GUARDIAN CARDS
  // =========================================================================
  ...makePitchSet('crippling_crush', 'Crippling Crush', 'Guardian', 'Action', {
    subtypes: ['Attack'],
    cost: 7,
    powers: [11, 10, 9],
    defenses: [3, 3, 3],
    keywords: ['Crush'],
    text: 'Crush — If Crippling Crush deals 4 or more damage, the defending hero discards 2 random cards.',
    effects: { crushDiscard: 2 },
  }),

  ...makePitchSet('spinal_crush', 'Spinal Crush', 'Guardian', 'Action', {
    subtypes: ['Attack'],
    cost: 5,
    powers: [9, 8, 7],
    defenses: [3, 3, 3],
    keywords: ['Crush'],
    text: 'Crush — If Spinal Crush deals 4 or more damage, attacks the defending hero controls next turn cannot gain Go again.',
    effects: { crushNoGoAgainNextTurn: true },
  }),

  ...makePitchSet('crush_confidence', 'Crush Confidence', 'Guardian', 'Action', {
    subtypes: ['Attack'],
    cost: 4,
    powers: [8, 7, 6],
    defenses: [3, 3, 3],
    keywords: ['Crush'],
    text: 'Crush — If Crush Confidence deals 4 or more damage, defending hero loses 1 resource/cannot activate hero abilities next turn.',
    effects: { crushDamageBonus: 0, crushDraw: 0 },
  }),

  ...makePitchSet('debilitate', 'Debilitate', 'Guardian', 'Action', {
    subtypes: ['Attack'],
    cost: 4,
    powers: [8, 7, 6],
    defenses: [3, 3, 3],
    keywords: ['Crush'],
    text: 'Crush — If Debilitate deals 4 or more damage, defender\'s next attack gets -2 power.',
    effects: { crushWeakenNextAttack: 2 },
  }),

  ...makePitchSet('buckling_blow', 'Buckling Blow', 'Guardian', 'Action', {
    subtypes: ['Attack'],
    cost: 3,
    powers: [7, 6, 5],
    defenses: [3, 3, 3],
    keywords: ['Crush'],
    text: 'Crush — If Buckling Blow deals 4 or more damage, put a -1 defense counter on an opponent equipment.',
    effects: { crushWeakenEquipment: true },
  }),

  ...makePitchSet('chokeslam', 'Chokeslam', 'Guardian', 'Action', {
    subtypes: ['Attack'],
    cost: 3,
    powers: [7, 6, 5],
    defenses: [3, 3, 3],
    keywords: ['Crush'],
    text: 'Crush — If Chokeslam deals 4 or more damage, opponent\'s attacks cannot gain power bonuses next turn.',
    effects: { crushWeakenNextAttack: 1 },
  }),

  ...makePitchSet('tear_asunder', 'Tear Asunder', 'Guardian', 'Action', {
    cost: 2,
    defenses: [3, 3, 3],
    keywords: ['Go again'],
    text: 'Your next Guardian attack action card this turn gains +1 power, Dominate, and "Crush — Discard 1 card." Go again.',
    effects: {
      goAgain: true,
      nextGuardianBuff: { power: 1, dominate: true, crushDiscard: 1 },
    },
  }),

  ...makePitchSet('staunch_response', 'Staunch Response', 'Guardian', 'Defense Reaction', {
    cost: 2,
    defenses: [7, 6, 5],
    text: 'A towering Guardian defense reaction.',
  }),

  ...makePitchSet('show_time', 'Show Time!', 'Guardian', 'Action', {
    cost: 1,
    defenses: [3, 3, 3],
    keywords: ['Go again'],
    text: 'Draw a card. Create a Seismic Surge token. Go again.',
    effects: { goAgain: true, draw: 1, createSeismicSurge: 1 },
  }),

  // =========================================================================
  // RUNEBLADE CARDS
  // =========================================================================
  ...makePitchSet('mordred_tide', 'Mordred Tide', 'Runeblade', 'Action', {
    cost: 0,
    defenses: [3, 3, 3],
    keywords: ['Go again'],
    text: 'Create 2 Runechant tokens. Go again.',
    effects: { goAgain: true, createRunechants: 2 },
  }),

  ...makePitchSet('become_the_arknight', 'Become the Arknight', 'Runeblade', 'Action', {
    cost: 1,
    defenses: [3, 3, 3],
    keywords: ['Go again'],
    text: 'Create 2 Runechant tokens. Your next Runeblade attack gains +1 power. Go again.',
    effects: { goAgain: true, createRunechants: 2, nextAttackClassBonus: { class: 'Runeblade', power: 1 } },
  }),

  ...makePitchSet('runeblood_incantation', 'Runeblood Incantation', 'Runeblade', 'Action', {
    cost: 1,
    defenses: [3, 3, 3],
    keywords: ['Go again'],
    text: 'Create 3/2/1 Runechant tokens. Go again.',
    effects: { goAgain: true, createRunechantsByPitch: [3, 2, 1] },
  }),

  ...makePitchSet('read_the_runes', 'Read the Runes', 'Runeblade', 'Action', {
    cost: 1,
    defenses: [3, 3, 3],
    keywords: ['Go again'],
    text: 'Create 3/2/1 Runechant tokens. Go again.',
    effects: { goAgain: true, createRunechantsByPitch: [3, 2, 1] },
  }),

  ...makePitchSet('arknight_ascendancy', 'Arknight Ascendancy', 'Runeblade', 'Action', {
    subtypes: ['Attack'],
    cost: 2,
    powers: [6, 5, 4],
    defenses: [3, 3, 3],
    keywords: ['Go again'],
    text: 'Go again. When this hits, create 2 Runechant tokens.',
    effects: { goAgain: true, runechantsOnHit: 2 },
  }),

  ...makePitchSet('oath_of_the_arknight', 'Oath of the Arknight', 'Runeblade', 'Action', {
    subtypes: ['Attack'],
    cost: 1,
    powers: [4, 3, 2],
    defenses: [3, 3, 3],
    keywords: ['Go again'],
    text: 'If you have played a non-attack action this turn, this gains +1 power. Go again.',
    effects: { goAgain: true, bonusIfNonAttackPlayed: 1 },
  }),

  ...makePitchSet('amplifying_rush', 'Amplify the Arknight', 'Runeblade', 'Action', {
    subtypes: ['Attack'],
    cost: 1,
    powers: [5, 4, 3],
    defenses: [2, 2, 2],
    text: 'If you have played a non-attack action card this turn, Amplify the Arknight gains +1 power and Go again.',
    effects: { bonusIfNonAttackPlayed: 1, goAgainIfNonAttackPlayed: true },
  }),

  ...makePitchSet('spellblade_assault', 'Spellblade Assault', 'Runeblade', 'Action', {
    subtypes: ['Attack'],
    cost: 1,
    powers: [4, 3, 2],
    defenses: [3, 3, 3],
    text: 'When Spellblade Assault hits, create 2 Runechant tokens.',
    effects: { runechantsOnHit: 2 },
  }),

  ...makePitchSet('mauvrion_skies', 'Mauvrion Skies', 'Runeblade', 'Action', {
    cost: 0,
    defenses: [3, 3, 3],
    keywords: ['Go again'],
    text: 'Your next Runeblade attack action card gains +3/+2/+1 power and "When this hits, create a Runechant token." Go again.',
    effects: {
      goAgain: true,
      nextAttackClassBonus: { class: 'Runeblade', powerByPitch: [3, 2, 1], runechantsOnHit: 1 },
    },
  }),
};

/**
 * Lookup card by exact ID, or by name + pitch (used by Fabrary importer).
 */
export function findCardInDatabase(nameOrId, pitch = null) {
  if (!nameOrId) return null;
  if (CARD_DATABASE[nameOrId]) return CARD_DATABASE[nameOrId];

  const normalized = nameOrId.trim().toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const candidates = Object.values(CARD_DATABASE).filter(
    (c) => c.name.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() === normalized
  );
  if (candidates.length === 0) return null;
  if (pitch != null) {
    const exact = candidates.find((c) => c.pitch === Number(pitch));
    if (exact) return exact;
  }
  return candidates[0];
}

function expandDeck(specs) {
  const list = [];
  for (const [id, count] of specs) {
    for (let i = 0; i < count; i++) {
      list.push(id);
    }
  }
  return list;
}

/**
 * Four complete 60-card Classic Constructed prebuilt decks + Hero/Weapons/Equipment.
 */
export const PREBUILT_DECKS = {
  ira_ninja: {
    id: 'ira_ninja',
    name: 'Ira — Kodachi Tempo (CC 60)',
    description: 'Aggressive Go Again chains with twin Harmonized Kodachis, Mask of Momentum, and Combo payoffs.',
    hero: 'ira_scarlet_revenger',
    weapons: ['harmonized_kodachi', 'harmonized_kodachi'],
    equipment: ['mask_of_momentum', 'fyendals_spring_tunic', 'breaking_scales', 'breeze_rider_boots'],
    cards: expandDeck([
      ['command_and_conquer_red', 3],
      ['enlightened_strike_red', 3],
      ['snatch_red', 3],
      ['scar_for_a_scar_red', 3],
      ['ravenous_rabble_red', 3],
      ['head_jab_red', 3],
      ['leg_tap_red', 3],
      ['surging_strike_red', 3],
      ['whelming_gustwave_red', 3],
      ['torrent_of_tempo_red', 3],
      ['razor_reflex_red', 3],
      ['ancestral_empowerment_red', 3],
      ['sink_below_red', 3],
      ['fate_foreseen_red', 3],
      ['whelming_gustwave_yellow', 3],
      ['fluster_fist_blue', 3],
      ['head_jab_blue', 3],
      ['leg_tap_blue', 3],
      ['surging_strike_blue', 3],
      ['whelming_gustwave_blue', 3],
    ]),
  },

  dorinthea_warrior: {
    id: 'dorinthea_warrior',
    name: 'Dorinthea — Dawnblade Reprise (CC 60)',
    description: 'Build +1 power counters on Dawnblade, punish blocks with Reprise reactions, and swing twice!',
    hero: 'dorinthea_ironsong',
    weapons: ['dawnblade'],
    equipment: ['crown_of_providence', 'fyendals_spring_tunic', 'braveforge_bracers', 'refraction_bolters'],
    cards: expandDeck([
      ['command_and_conquer_red', 3],
      ['enlightened_strike_red', 3],
      ['snatch_red', 3],
      ['warriors_valor_red', 3],
      ['sharpen_steel_red', 3],
      ['driving_blade_red', 3],
      ['spoil_of_war_red', 3],
      ['steelblade_supremacy_red', 3],
      ['ironsong_response_red', 3],
      ['overpower_reaction_red', 3],
      ['singing_steelblade_red', 3],
      ['razor_reflex_red', 3],
      ['sink_below_red', 3],
      ['fate_foreseen_red', 3],
      ['twinning_blade_yellow', 3],
      ['rout_yellow', 3],
      ['warriors_valor_blue', 3],
      ['driving_blade_blue', 3],
      ['ironsong_response_blue', 3],
      ['overpower_reaction_blue', 3],
    ]),
  },

  bravo_guardian: {
    id: 'bravo_guardian',
    name: 'Bravo — Crush & Dominate (CC 60)',
    description: 'High-block Guardian defense into massive Dominated Crush attacks and 6-power Anothos swings.',
    hero: 'bravo_showstopper',
    weapons: ['anothos'],
    equipment: ['helm_of_isens_peak', 'tectonic_plating', 'crater_fist', 'ironrot_legs'],
    cards: expandDeck([
      ['command_and_conquer_red', 3],
      ['crippling_crush_red', 3],
      ['spinal_crush_red', 3],
      ['crush_confidence_red', 3],
      ['debilitate_red', 3],
      ['buckling_blow_red', 3],
      ['chokeslam_red', 3],
      ['pummel_red', 3],
      ['sink_below_red', 3],
      ['fate_foreseen_red', 3],
      ['staunch_response_red', 3],
      ['unmovable_red', 3],
      ['tear_asunder_blue', 3],
      ['show_time_blue', 3],
      ['crippling_crush_blue', 3],
      ['spinal_crush_blue', 3],
      ['debilitate_blue', 3],
      ['buckling_blow_blue', 3],
      ['chokeslam_blue', 3],
      ['staunch_response_blue', 3],
    ]),
  },

  viserai_runeblade: {
    id: 'viserai_runeblade',
    name: 'Viserai — Runechant Storm (CC 60)',
    description: 'Weave non-attack actions and attacks to stack Runechant arcane bursts alongside Nebula Blade.',
    hero: 'viserai_rune_blood',
    weapons: ['nebula_blade'],
    equipment: ['arcanite_skullcap', 'aether_ironweave', 'grasp_of_the_arknight', 'nullrune_boots'],
    cards: expandDeck([
      ['command_and_conquer_red', 3],
      ['mordred_tide_red', 3],
      ['become_the_arknight_red', 3],
      ['runeblood_incantation_red', 3],
      ['read_the_runes_red', 3],
      ['arknight_ascendancy_red', 3],
      ['oath_of_the_arknight_red', 3],
      ['amplifying_rush_red', 3],
      ['spellblade_assault_red', 3],
      ['mauvrion_skies_red', 3],
      ['pummel_red', 3],
      ['sink_below_red', 3],
      ['fate_foreseen_red', 3],
      ['snatch_red', 3],
      ['runeblood_incantation_blue', 3],
      ['read_the_runes_blue', 3],
      ['arknight_ascendancy_blue', 3],
      ['oath_of_the_arknight_blue', 3],
      ['amplifying_rush_blue', 3],
      ['spellblade_assault_blue', 3],
    ]),
  },
};
