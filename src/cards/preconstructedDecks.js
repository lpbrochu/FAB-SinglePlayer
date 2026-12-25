import { CARD_DATABASE, PREBUILT_DECKS, findCardInDatabase } from './cardDatabase.js';
import { getOfficialCardsBySetPrefix, lookupOfficialFabCard } from './fullCardCatalog.js';

/**
 * Official Flesh and Blood Classic Constructed Preconstructed Decks
 * (22 Armory & Classic Hero Decks + 20 Set Hero Precon Decks + 16 Tuned CC Meta Decks),
 * built from official set card lists and tournament staples in fullCardCatalog.js
 * with scripted CARD_DATABASE upgrades.
 */

const ARMORY_DECK_SPECS = [
  {
    id: 'armory_kayo',
    setCode: 'AKO',
    name: 'Armory Deck: Kayo, Armed and Dangerous',
    description: 'Brute · High-power 6+ attacks, Clash triggers, and Mandible Claw pressure.',
  },
  {
    id: 'armory_boltyn',
    setCode: 'ASB',
    name: 'Armory Deck: Ser Boltyn, Breaker of Dawn',
    description: 'Light Warrior · Charge Soul, unleash Raydn, Duskbane, and chain Go Again attacks.',
  },
  {
    id: 'armory_azalea',
    setCode: 'AAZ',
    name: 'Armory Deck: Azalea, Ace in the Hole',
    description: 'Ranger · Load arrows into Arsenal via Death Dealer and fire high-impact shots.',
  },
  {
    id: 'armory_dash_io',
    setCode: 'AIO',
    name: 'Armory Deck: Dash I/O',
    description: 'Mechanologist · Fast Boost chains, Boom Grenades, and Symbiosis Shot tempo.',
  },
  {
    id: 'armory_jarl',
    setCode: 'AJV',
    name: 'Armory Deck Origins: Jarl Vetreiði',
    description: 'Elemental Guardian · Earth & Ice disruption paired with Summit, the Unforgiving.',
  },
  {
    id: 'armory_aurora',
    setCode: 'AST',
    name: 'Armory Deck: Aurora, Shooting Star',
    description: 'Elemental Runeblade · Lightning Go Again flurries, arcane bursts, and Star Fall.',
  },
  {
    id: 'armory_maxx',
    setCode: 'AMX',
    name: "Armory Deck: Maxx 'The Hype' Nitro",
    description: 'Mechanologist · Hyper Driver ramp, Banksy swings, and relentless Boost offense.',
  },
  {
    id: 'armory_ira',
    setCode: 'ASR',
    name: 'Armory Deck: Ira, Scarlet Revenger',
    description: 'Ninja · Edge of Autumn tempo, +1 power second attacks, and efficient defense.',
  },
  {
    id: 'armory_arakni',
    setCode: 'AAC',
    name: 'Armory Deck: Arakni, 5L!p3d 7hRu 7h3 cR4X',
    description: "Assassin · Dual daggers (Hunter's Klaive & Spider's Bite), Stealth, and Attack Reactions.",
  },
  {
    id: 'armory_rhinar',
    setCode: 'ARR',
    name: 'Armory Deck: Rhinar, Reckless Rampage',
    description: 'Brute · Classic Intimidate beats with Romping Club and Goliath Gauntlet.',
  },
  {
    id: 'armory_pleiades',
    setCode: 'APS',
    name: 'Armory Deck: Pleiades, Superstar',
    description: 'Guardian · Moment Maker hammer blows, Suspense buffs, and sturdy Guardian blocks.',
  },
  {
    id: 'armory_prism',
    setCode: 'APR',
    name: 'Armory Deck: Prism, Sculptor of Arc Light',
    description: 'Light Illusionist · Heralds, Figments, and Luminaris Light tempo.',
  },
  {
    id: 'armory_gravy_bones',
    setCode: 'AGB',
    name: 'Armory Deck: Gravy Bones, Shipwrecked Looter',
    description: 'Pirate Necromancer · High Seas allies, Compass of Sunken Depths, and graveyard value.',
  },
  {
    id: 'armory_hala',
    setCode: 'AHA',
    name: 'Armory Deck: Hala, Bladesaint of the Vow',
    description: 'Warrior · Pure Zenith Blade swordplay backed by weapon buffs and sharp reactions.',
  },
  {
    id: 'armory_olympia',
    setCode: 'AOL',
    name: 'Armory Deck: Olympia, Prized Fighter',
    description: 'Warrior · Arena wagering, Golden Grail swings, and punishing combat tricks.',
  },
  {
    id: 'armory_mortimer',
    setCode: 'AMO',
    name: 'Armory Deck: Dr. Mortimer, Blight of the Pits',
    description: 'Assassin · Dual Humour Plunge daggers, Contract & Stealth disruption, and Traps.',
    dualWieldFirstWeapon: true,
  },
  {
    id: 'armory_viserai',
    setCode: 'AVS',
    name: 'Armory Deck: Viserai, Rune Blood',
    description: 'Runeblade · Nebula Blade swordplay, Runechant stacking, and Arknight Ascendancy.',
  },
  {
    id: 'armory_zyggy',
    setCode: 'AZS',
    name: 'Armory Deck: Zyggy Starlight',
    description: 'Lightning Illusionist · Aphrodias orb arcane bursts, Fragment attacks, and Ward auras.',
  },
  {
    id: 'hero_katsu',
    setCode: 'KSU',
    name: 'Classic Hero Deck: Katsu, the Wanderer',
    description: 'Ninja · Twin Harmonized Kodachis, Combo chains, and Katsu 0-cost tutoring.',
    dualWieldFirstWeapon: true,
  },
  {
    id: 'hero_bravo',
    setCode: 'BVO',
    name: 'Classic Hero Deck: Bravo, Showstopper',
    description: 'Guardian · Anothos hammer swings, Dominate, and classic Welcome to Rathe Crush attacks.',
  },
  {
    id: 'hero_rhinar',
    setCode: 'RNR',
    name: 'Classic Hero Deck: Rhinar, Reckless Rampage',
    description: 'Brute · Romping Club, Intimidate bellows, and 6+ power haymakers.',
  },
  {
    id: 'hero_dorinthea',
    setCode: 'TEA',
    name: 'Classic Hero Deck: Dorinthea Ironsong',
    description: 'Warrior · Dawnblade counters, Reprise combat reactions, and double swings.',
  },
];

const HERO_PRECON_SPECS = [
  {
    id: 'precon_cindra',
    setCode: 'CIN',
    adultHeroName: 'Cindra, Dracai of Retribution',
    name: 'The Hunted Deck: Cindra, Dracai of Retribution',
    description: 'Royal Draconic Ninja · Twin Kunai of Retribution, Blaze Headlong, and Draconic chains.',
    dualWieldFirstWeapon: true,
  },
  {
    id: 'precon_fang',
    setCode: 'FNG',
    adultHeroName: 'Fang, Dracai of Blades',
    name: 'The Hunted Deck: Fang, Dracai of Blades',
    description: 'Royal Draconic Warrior · Twin Obsidian Fire Veins, dagger reactions, and Fealty pressure.',
    dualWieldFirstWeapon: true,
  },
  {
    id: 'precon_florian',
    setCode: 'FLR',
    adultHeroName: 'Florian, Rotwood Harbinger',
    name: 'Rosetta Deck: Florian, Rotwood Harbinger',
    description: 'Earth Runeblade · Rotwood Reaper swings, Runechant generation, and Earth defense.',
  },
  {
    id: 'precon_verdance',
    setCode: 'VER',
    adultHeroName: 'Verdance, Thorn of the Rose',
    name: 'Rosetta Deck: Verdance, Thorn of the Rose',
    description: 'Earth Wizard · Staff of Verdant Shoots Amp ramp, lifegain, and Arcane burn.',
  },
  {
    id: 'precon_oscilio',
    setCode: 'OSC',
    adultHeroName: 'Oscilio, Constella Intelligence',
    name: 'Rosetta Deck: Oscilio, Constella Intelligence',
    description: 'Lightning Wizard · Volzar Amp turns, Instant spells, and rapid Arcane damage.',
  },
  {
    id: 'precon_nuu',
    setCode: 'NUU',
    adultHeroName: 'Nuu, Alluring Desire',
    name: 'Mistveil Deck: Nuu, Alluring Desire',
    description: 'Mystic Assassin · Twin Beckoning Mistblades, Stealth attacks, and deck disruption.',
    dualWieldFirstWeapon: true,
  },
  {
    id: 'precon_zen',
    setCode: 'ZEN',
    adultHeroName: 'Zen, Tamer of Purpose',
    name: 'Mistveil Deck: Zen, Tamer of Purpose',
    description: 'Mystic Ninja · Tiger Taming Khakkara, Crouching Tiger chains, and Combo payoffs.',
  },
  {
    id: 'precon_enigma',
    setCode: 'ENG',
    adultHeroName: 'Enigma, Ledger of Ancestry',
    name: 'Mistveil Deck: Enigma, Ledger of Ancestry',
    description: 'Mystic Illusionist · Cosmo scroll Ward attacks, defensive barriers, and Mystic tempo.',
  },
  {
    id: 'precon_uzuri',
    setCode: 'UZU',
    adultHeroName: 'Uzuri, Switchblade',
    name: 'Outsiders Deck: Uzuri, Switchblade',
    description: "Assassin · Dual Spider's Bite daggers, Stealth attacks, and sharp combat reactions.",
    dualWieldFirstWeapon: true,
  },
  {
    id: 'precon_riptide',
    setCode: 'RIP',
    adultHeroName: 'Riptide, Lurker of the Deep',
    name: 'Outsiders Deck: Riptide, Lurker of the Deep',
    description: 'Ranger · Barbed Castaway bow loads, punishing Traps, and buffed Arrow shots.',
  },
  {
    id: 'precon_fai',
    setCode: 'FAI',
    adultHeroName: 'Fai, Rising Rebellion',
    name: 'Uprising Deck: Fai, Rising Rebellion',
    description: 'Draconic Ninja · Searing Emberblade, Blaze Headlong, and wide Go Again turns.',
  },
  {
    id: 'precon_dromai',
    setCode: 'DRO',
    adultHeroName: 'Dromai, Ash Artist',
    name: 'Uprising Deck: Dromai, Ash Artist',
    description: 'Draconic Illusionist · Storm of Sandikai, Red pitch synergies, and Dragon attacks.',
  },
  {
    id: 'precon_briar',
    setCode: 'BRI',
    adultHeroName: 'Briar, Warden of Thorns',
    name: 'Tales of Aria Deck: Briar, Warden of Thorns',
    description: 'Elemental Runeblade · Rosetta Thorn arcane split-damage and Earth/Lightning attacks.',
  },
  {
    id: 'precon_lexi',
    setCode: 'LXI',
    adultHeroName: 'Lexi, Livewire',
    name: 'Tales of Aria Deck: Lexi, Livewire',
    description: 'Elemental Ranger · Shiver bow loads and Ice & Lightning Arrow barrages.',
  },
  {
    id: 'precon_oldhim',
    setCode: 'OLD',
    adultHeroName: 'Oldhim, Grandfather of Eternity',
    name: 'Tales of Aria Deck: Oldhim, Grandfather of Eternity',
    description: "Elemental Guardian · Titan's Fist & shield defense with Earth and Ice Crush control.",
  },
  {
    id: 'precon_chane',
    setCode: 'CHN',
    adultHeroName: 'Chane, Bound by Shadow',
    name: 'Monarch Deck: Chane, Bound by Shadow',
    description: 'Shadow Runeblade · Galaxxi Black arcane strikes, Runechants, and relentless tempo.',
  },
  {
    id: 'precon_levia',
    setCode: 'LEV',
    adultHeroName: 'Levia, Shadowborn Abomination',
    name: 'Monarch Deck: Levia, Shadowborn Abomination',
    description: 'Shadow Brute · Ravenous Meataxe swings and 6+ power Shadow Brute haymakers.',
  },
  {
    id: 'precon_kassai',
    setCode: 'KSI',
    adultHeroName: 'Kassai of the Golden Sand',
    name: 'Heavy Hitters Deck: Kassai of the Golden Sand',
    description: 'Warrior · Cintari Saber & Hot Streak dual-sword pressure with card-draw discounts.',
  },
  {
    id: 'precon_victor',
    setCode: 'VIC',
    adultHeroName: 'Victor Goldmane, High and Mighty',
    name: 'Heavy Hitters Deck: Victor Goldmane, High and Mighty',
    description: "Guardian · Miller's Grindstone & shield blocks backed by heavy Clash attacks.",
  },
  {
    id: 'precon_betsy',
    setCode: 'BET',
    adultHeroName: 'Betsy, Skin in the Game',
    name: 'Heavy Hitters Deck: Betsy, Skin in the Game',
    description: 'Guardian · High Riser hammer blows, wagering buffs, and stout Guardian defense.',
  },
];

const EXTRA_TUNED_CC_SPECS = [
  {
    id: 'fai_draconic_ninja',
    name: 'Fai — Phoenix Flame Aggro (CC 60)',
    description: 'Wide Draconic Go Again chains with Searing Emberblade, Mask of Momentum, Blaze Headlong, and Lava Burst Rupture.',
    hero: 'Fai, Rising Rebellion',
    weapons: ['Searing Emberblade'],
    equipment: ['Mask of Momentum', "Fyendal's Spring Tunic", 'Tiger Stripe Shuko', 'Snapdragon Scalers'],
    cards: [
      ['Command and Conquer', 1, 3],
      ['Enlightened Strike', 1, 3],
      ['Blaze Headlong', 1, 3],
      ['Lava Burst', 1, 3],
      ['Brand with Cinderclaw', 1, 3],
      ['Mounting Anger', 1, 3],
      ['Rising Resentment', 1, 3],
      ['Ronin Renegade', 1, 3],
      ['Lava Vein Loyalty', 1, 3],
      ['Flamecall Awakening', 1, 3],
      ['Phoenix Flame', 1, 3],
      ['Ravenous Rabble', 1, 3],
      ['Snatch', 1, 3],
      ['Sink Below', 1, 3],
      ['Salt the Wound', 2, 3],
      ['Brand with Cinderclaw', 3, 3],
      ['Mounting Anger', 3, 3],
      ['Rising Resentment', 3, 3],
      ['Ronin Renegade', 3, 3],
      ['Lava Vein Loyalty', 3, 3],
    ],
  },
  {
    id: 'nuu_mystic_assassin',
    name: 'Nuu — Stealth & Disruption (CC 60)',
    description: 'Twin Beckoning Mistblades, Art of Desire lifegain/draw, Leave No Witnesses, and Stealth disruption.',
    hero: 'Nuu, Alluring Desire',
    weapons: ['Beckoning Mistblade', 'Beckoning Mistblade'],
    equipment: ['Mask of Recurring Nightmares', 'Redback Shroud', 'Flick Knives', 'Blacktek Whisperers'],
    cards: [
      ['Command and Conquer', 1, 3],
      ['Leave No Witnesses', 1, 3],
      ['Art of Desire: Body', 1, 3],
      ['Bonds of Memory', 1, 3],
      ['Bonds of Attraction', 1, 3],
      ['Double Trouble', 1, 3],
      ['Desires of Flesh', 1, 3],
      ['Hiss', 1, 3],
      ['Venomous Bite', 1, 3],
      ['Just a Nick', 1, 3],
      ["Siren's Call", 1, 3],
      ['Sink Below', 1, 3],
      ['Fate Foreseen', 1, 3],
      ['Art of Desire: Soul', 2, 3],
      ['Surgical Extraction', 3, 3],
      ['Bonds of Agony', 3, 3],
      ['Art of Desire: Mind', 3, 3],
      ['Bonds of Memory', 3, 3],
      ['Bonds of Attraction', 3, 3],
      ['Hiss', 3, 3],
    ],
  },
  {
    id: 'zen_mystic_ninja',
    name: 'Zen — Crouching Tiger Combo (CC 60)',
    description: 'Tiger Taming Khakkara, Aspect of Tiger, Bonds of Ancestry, Descendent Gustwave, and rapid Combo chains.',
    hero: 'Zen, Tamer of Purpose',
    weapons: ['Tiger Taming Khakkara'],
    equipment: ['Traverse the Universe', 'Twelve Petal Kāṣāya', 'Tiger Eye Reflex', 'Stride of Reprisal'],
    cards: [
      ['Command and Conquer', 1, 3],
      ['Enlightened Strike', 1, 3],
      ['Aspect of Tiger: Body', 1, 3],
      ['Bonds of Ancestry', 1, 3],
      ['Descendent Gustwave', 1, 3],
      ['Hundred Winds', 1, 3],
      ['Biting Breeze', 1, 3],
      ['Breed Anger', 1, 3],
      ['Chase the Tail', 1, 3],
      ['Surging Strike', 1, 3],
      ['Whelming Gustwave', 1, 3],
      ['Ancestral Empowerment', 1, 3],
      ['Sink Below', 1, 3],
      ['Maul', 2, 3],
      ['Aspect of Tiger: Soul', 2, 3],
      ['Aspect of Tiger: Mind', 3, 3],
      ['Bonds of Ancestry', 3, 3],
      ['Descendent Gustwave', 3, 3],
      ['Hundred Winds', 3, 3],
      ['Biting Breeze', 3, 3],
    ],
  },
  {
    id: 'kayo_brute',
    name: 'Kayo — Bloodrush & Mandible Claw (CC 60)',
    description: 'Explosive Bloodrush Bellow turns, 6+ power random-discard payoffs, and Go Again Mandible Claw swings.',
    hero: 'Kayo, Armed and Dangerous',
    weapons: ['Mandible Claw'],
    equipment: ['Crown of Providence', 'Barkbone Strapping', 'Apex Bonebreaker', 'Scabskin Leathers'],
    cards: [
      ['Bloodrush Bellow', 2, 3],
      ['Beast Within', 2, 3],
      ['Send Packing', 2, 3],
      ['Command and Conquer', 1, 3],
      ['Swing Big', 1, 3],
      ['Savage Feast', 1, 3],
      ['Bare Fangs', 1, 3],
      ['Assault and Battery', 1, 3],
      ['Wild Ride', 1, 3],
      ['Pulping', 1, 3],
      ['Agile Windup', 1, 3],
      ['Mighty Windup', 1, 3],
      ['Cast Bones', 1, 3],
      ['Bare Fangs', 3, 3],
      ['Assault and Battery', 3, 3],
      ['Wild Ride', 3, 3],
      ['Wrecker Romp', 3, 3],
      ['Agile Windup', 3, 3],
      ['Mighty Windup', 3, 3],
      ['Vigorous Windup', 3, 3],
    ],
  },
  {
    id: 'dash_mechanologist',
    name: 'Dash — Teklo Boost Midrange (CC 60)',
    description: 'Relentless Mechanologist Boost chains backed by Teklo Plasma Pistol, Achilles Accelerator, and Maximum Velocity.',
    hero: 'Dash, Inventor Extraordinaire',
    weapons: ['Teklo Plasma Pistol'],
    equipment: ['Crown of Providence', 'Teklo Foundry Heart', 'Goliath Gauntlet', 'Achilles Accelerator'],
    cards: [
      ['High Octane', 1, 3],
      ['Maximum Velocity', 1, 3],
      ['Command and Conquer', 1, 3],
      ['Zero to Sixty', 1, 3],
      ['Zipper Hit', 1, 3],
      ['T-Bone', 1, 3],
      ['Throttle', 1, 3],
      ['Payload', 1, 3],
      ['Out Pace', 1, 3],
      ['Combustible Courier', 1, 3],
      ['Pedal to the Metal', 1, 3],
      ['Sink Below', 1, 3],
      ['Spark of Genius', 2, 3],
      ['Zero to Sixty', 2, 3],
      ['Zipper Hit', 2, 3],
      ['Zero to Sixty', 3, 3],
      ['Zipper Hit', 3, 3],
      ['T-Bone', 3, 3],
      ['Throttle', 3, 3],
      ['Rotary Ram', 3, 3],
    ],
  },
  {
    id: 'azalea_ranger',
    name: 'Azalea — Red in the Ledger Dominate (CC 60)',
    description: 'Load and buff Arrows via Death Dealer & Lace pumps, then cycle into Dominated Red in the Ledger shots.',
    hero: 'Azalea, Ace in the Hole',
    weapons: ['Death Dealer'],
    equipment: ['Skullbone Crosswrap', "Fyendal's Spring Tunic", "Bull's Eye Bracers", 'Perch Grapplers'],
    cards: [
      ['Red in the Ledger', 1, 3],
      ['Remorseless', 1, 3],
      ["Bolt'n' Shot", 1, 3],
      ['Drill Shot', 1, 3],
      ['Endless Arrow', 1, 3],
      ['Infecting Shot', 1, 3],
      ['Sedation Shot', 1, 3],
      ['Searing Shot', 1, 3],
      ['Battering Bolt', 1, 3],
      ['Premeditate', 1, 3],
      ['Lace with Bloodrot', 1, 3],
      ['Lace with Frailty', 1, 3],
      ['Lace with Inertia', 1, 3],
      ['Read the Glide Path', 1, 3],
      ['Codex of Frailty', 2, 3],
      ["Bolt'n' Shot", 2, 3],
      ["Bolt'n' Shot", 3, 3],
      ['Drill Shot', 3, 3],
      ['Infecting Shot', 3, 3],
      ['Nock the Deathwhistle', 3, 3],
    ],
  },
  {
    id: 'lexi_ranger',
    name: 'Lexi — Voltaire Arrow Barrage (CC 60)',
    description: 'Fire multiple Go Again Arrows per turn with Voltaire, Strike Twice, New Horizon, and Three of a Kind.',
    hero: 'Lexi, Livewire',
    weapons: ['Voltaire, Strike Twice'],
    equipment: ['New Horizon', "Fyendal's Spring Tunic", "Bull's Eye Bracers", 'Snapdragon Scalers'],
    cards: [
      ['Three of a Kind', 1, 3],
      ['Endless Arrow', 1, 3],
      ["Bolt'n' Shot", 1, 3],
      ['Chilling Icevein', 1, 3],
      ['Blizzard Bolt', 1, 3],
      ['Buzz Bolt', 1, 3],
      ['Dazzling Crescendo', 1, 3],
      ['Ice Quake', 1, 3],
      ['Weave Lightning', 1, 3],
      ['Sink Below', 1, 3],
      ['Rain Razors', 2, 3],
      ["Bolt'n' Shot", 2, 3],
      ['Light it Up', 2, 3],
      ['Chilling Icevein', 2, 3],
      ['Channel Lake Frigid', 3, 3],
      ['Chilling Icevein', 3, 3],
      ['Blizzard Bolt', 3, 3],
      ['Buzz Bolt', 3, 3],
      ['Cold Wave', 3, 3],
      ['Weave Ice', 3, 3],
    ],
  },
  {
    id: 'kano_wizard',
    name: 'Kano — Aether Wildfire Burn (CC 60)',
    description: 'Amp Arcane spells with Crucible of Aetherweave, Metacarpus Node, and Aether Flare into massive Blazing Aether finishers.',
    hero: 'Kano, Dracai of Aether',
    weapons: ['Crucible of Aetherweave'],
    equipment: ["Ragamuffin's Hat", 'Alluvion Constellas', 'Metacarpus Node', 'Storm Striders'],
    cards: [
      ['Aether Wildfire', 1, 3],
      ['Blazing Aether', 1, 3],
      ['Aether Flare', 1, 3],
      ['Aether Spindle', 1, 3],
      ['Aether Dart', 1, 3],
      ['Aether Quickening', 1, 3],
      ['Cindering Foresight', 1, 3],
      ['Reverberate', 1, 3],
      ['Scalding Rain', 1, 3],
      ['Voltic Bolt', 1, 3],
      ['Tome of Aetherwind', 1, 3],
      ['Sink Below', 1, 3],
      ['Lesson in Lava', 2, 3],
      ['Sonic Boom', 2, 3],
      ['Aether Flare', 3, 3],
      ['Aether Spindle', 3, 3],
      ['Aether Dart', 3, 3],
      ['Aether Quickening', 3, 3],
      ['Cindering Foresight', 3, 3],
      ['Gaze the Ages', 3, 3],
    ],
  },
  {
    id: 'iyslander_wizard',
    name: 'Iyslander — Frostbite Aether Control (CC 60)',
    description: 'Tax and freeze opponents with Waning Moon, Aether Icevein, Aether Hail, and stout defensive reactions.',
    hero: 'Iyslander, Stormbind',
    weapons: ['Waning Moon'],
    equipment: ['Coronet Peak', "Fyendal's Spring Tunic", 'Metacarpus Node', 'Storm Striders'],
    cards: [
      ['Aether Icevein', 1, 3],
      ['Aether Hail', 1, 3],
      ['Brain Freeze', 1, 3],
      ['Cold Snap', 1, 3],
      ['Frosting', 1, 3],
      ['Command and Conquer', 1, 3],
      ['Enlightened Strike', 1, 3],
      ['Sink Below', 1, 3],
      ['Fate Foreseen', 1, 3],
      ['Aether Icevein', 2, 3],
      ['Aether Hail', 2, 3],
      ['Channel Lake Frigid', 3, 3],
      ['Ice Eternal', 3, 3],
      ['Aether Icevein', 3, 3],
      ['Aether Hail', 3, 3],
      ['Brain Freeze', 3, 3],
      ['Cold Snap', 3, 3],
      ['Arctic Incarceration', 3, 3],
      ['Polar Blast', 3, 3],
      ['Zap', 3, 3],
    ],
  },
  {
    id: 'oldhim_guardian',
    name: "Oldhim — Winter's Wail Glacial Control (CC 60)",
    description: "Fortress defense with Rampart of the Ram's Head into Oaken Old, Endless Winter, and Spinal Crush.",
    hero: 'Oldhim, Grandfather of Eternity',
    weapons: ["Winter's Wail"],
    equipment: ["Rampart of the Ram's Head", 'Crown of Seeds', 'Tectonic Plating', 'Crater Fist', 'Ironrot Legs'],
    cards: [
      ['Oaken Old', 1, 3],
      ['Endless Winter', 1, 3],
      ['Command and Conquer', 1, 3],
      ['Spinal Crush', 1, 3],
      ['Crippling Crush', 1, 3],
      ['Glacial Footsteps', 1, 3],
      ["Autumn's Touch", 1, 3],
      ['Pulverize', 1, 3],
      ['Zealous Belting', 1, 3],
      ['Pummel', 1, 3],
      ['Sink Below', 1, 3],
      ['Staunch Response', 1, 3],
      ['Channel Lake Frigid', 3, 3],
      ["Winter's Bite", 3, 3],
      ['Polar Blast', 3, 3],
      ["Autumn's Touch", 3, 3],
      ['Glacial Footsteps', 3, 3],
      ['Tear Asunder', 3, 3],
      ['Spinal Crush', 3, 3],
      ['Buckling Blow', 3, 3],
    ],
  },
  {
    id: 'briar_runeblade',
    name: 'Briar — Rosetta Thorn Aggro (CC 60)',
    description: 'Pair Non-Attack buffs with Earth & Lightning attacks to fire Rosetta Thorn for split physical and 2 Arcane damage.',
    hero: 'Briar, Warden of Thorns',
    weapons: ['Rosetta Thorn'],
    equipment: ['Plume of Evergrowth', "Fyendal's Spring Tunic", 'Grasp of the Arknight', 'Snapdragon Scalers'],
    cards: [
      ['Channel Mount Heroic', 1, 3],
      ['Sonata Arcanix', 1, 3],
      ['Command and Conquer', 1, 3],
      ['Enlightened Strike', 1, 3],
      ['Snatch', 1, 3],
      ['Ravenous Rabble', 1, 3],
      ['Bramble Spark', 1, 3],
      ['Burgeoning', 1, 3],
      ['Earthlore Surge', 1, 3],
      ['Arcanic Shockwave', 1, 3],
      ['Electrify', 1, 3],
      ['Lightning Press', 1, 3],
      ['Mordred Tide', 1, 3],
      ['Sink Below', 1, 3],
      ['Vela Flash', 2, 3],
      ['Force of Nature', 3, 3],
      ['Bramble Spark', 3, 3],
      ['Burgeoning', 3, 3],
      ['Earthlore Surge', 3, 3],
      ['Electrify', 3, 3],
    ],
  },
  {
    id: 'kassai_warrior',
    name: 'Kassai — Twin Cintari Sabers (CC 60)',
    description: 'Draw cards to discount twin Cintari Sabers to 0 cost, then overwhelm opponents with Blood on Her Hands and Spoils of War.',
    hero: 'Kassai of the Golden Sand',
    weapons: ['Cintari Saber', 'Cintari Saber'],
    equipment: ['Hood of Red Sand', 'Courage of Bladehold', 'Braveforge Bracers', 'Valiant Dynamo'],
    cards: [
      ['Command and Conquer', 1, 3],
      ['Spoils of War', 1, 3],
      ['Blade Runner', 1, 3],
      ['Hit and Run', 1, 3],
      ['Out for Blood', 1, 3],
      ['Slice and Dice', 1, 3],
      ['Sharpen Steel', 1, 3],
      ['Driving Blade', 1, 3],
      ['Precision Press', 1, 3],
      ['In the Swing', 1, 3],
      ['Fatal Engagement', 1, 3],
      ['Sink Below', 1, 3],
      ['Blood on Her Hands', 2, 3],
      ['Raise an Army', 2, 3],
      ['Cash In', 2, 3],
      ['Blade Runner', 2, 3],
      ['Blade Runner', 3, 3],
      ['Hit and Run', 3, 3],
      ['Out for Blood', 3, 3],
      ['Driving Blade', 3, 3],
    ],
  },
];

function buildSetPreconDeck(spec, category = 'armory') {
  const rawCards = getOfficialCardsBySetPrefix(spec.setCode);
  const customCards = {};

  const resolvePreferScripted = (catCard) => {
    const scripted = findCardInDatabase(catCard.name, catCard.pitch);
    if (scripted) return scripted;
    customCards[catCard.id] = catCard;
    return catCard;
  };

  let heroId = null;
  if (spec.adultHeroName) {
    const adultCard = findCardInDatabase(spec.adultHeroName) || lookupOfficialFabCard(spec.adultHeroName);
    if (adultCard) {
      if (!CARD_DATABASE[adultCard.id]) customCards[adultCard.id] = adultCard;
      heroId = adultCard.id;
    }
  }

  const candidateWeapons = [];
  const candidateEquipment = [];
  const candidateMain = [];

  for (const raw of rawCards) {
    const subtypes = raw.subtypes || [];
    if (subtypes.includes('Token') || subtypes.includes('Macro') || subtypes.includes('Event')) {
      continue;
    }
    const card = resolvePreferScripted(raw);
    if (card.type === 'Hero') {
      if (!spec.adultHeroName && (!heroId || !subtypes.includes('Young'))) {
        heroId = card.id;
      }
    } else if (card.type === 'Weapon') {
      candidateWeapons.push(card);
    } else if (card.type === 'Equipment') {
      candidateEquipment.push(card);
    } else {
      candidateMain.push(card);
    }
  }

  // Equip up to 2 hands of weapons cleanly
  const weapons = [];
  let handsUsed = 0;
  for (const w of candidateWeapons) {
    const hands = w.subtypes?.includes('2H') ? 2 : 1;
    if (handsUsed + hands <= 2) {
      weapons.push(w.id);
      handsUsed += hands;
    }
  }
  if (spec.dualWieldFirstWeapon && weapons.length === 1 && handsUsed === 1) {
    weapons.push(weapons[0]);
    handsUsed += 1;
  }

  // Equip up to 1 Head, 1 Chest, 1 Arms, 1 Legs (+ Off-Hand/Quiver if hand free)
  const equipment = [];
  const filledSlots = {};
  for (const eq of candidateEquipment) {
    if (eq.subtypes?.includes('Off-Hand')) {
      if (handsUsed + 1 <= 2) {
        equipment.push(eq.id);
        handsUsed += 1;
      }
      continue;
    }
    if (eq.subtypes?.includes('Quiver')) {
      equipment.push(eq.id);
      continue;
    }
    const slot = ['Head', 'Chest', 'Arms', 'Legs'].find((s) => eq.subtypes?.includes(s));
    if (slot) {
      if (!filledSlots[slot]) {
        filledSlots[slot] = eq.id;
        equipment.push(eq.id);
      }
    } else {
      equipment.push(eq.id);
    }
  }

  // Build exact 60-card CC main deck (max 3 copies per card, prioritizing Attack Actions & low-cost staples)
  const cards = [];
  if (candidateMain.length > 0) {
    const counts = new Map(candidateMain.map((c) => [c.id, 0]));
    // Pass 1: at least 2 copies of every unique precon card (up to 60)
    for (let round = 0; round < 2 && cards.length < 60; round++) {
      for (const c of candidateMain) {
        if (cards.length >= 60) break;
        if (counts.get(c.id) < 3) {
          cards.push(c.id);
          counts.set(c.id, counts.get(c.id) + 1);
        }
      }
    }
    // Pass 2: fill remaining slots up to 60 with 3rd copies (prioritizing attacks and 3-block cards)
    const prioritized = [...candidateMain].sort((a, b) => {
      const aAtk = a.type === 'Action' && a.subtypes?.includes('Attack') ? 1 : 0;
      const bAtk = b.type === 'Action' && b.subtypes?.includes('Attack') ? 1 : 0;
      return bAtk - aAtk;
    });
    for (const c of prioritized) {
      while (cards.length < 60 && counts.get(c.id) < 3) {
        cards.push(c.id);
        counts.set(c.id, counts.get(c.id) + 1);
      }
      if (cards.length >= 60) break;
    }
  }

  return {
    id: spec.id,
    setCode: spec.setCode,
    category,
    name: spec.name,
    description: spec.description,
    hero: heroId || 'ira_scarlet_revenger',
    weapons,
    equipment,
    cards,
    customCards,
  };
}

function buildTunedCatalogDeck(spec) {
  const customCards = {};
  const resolveCard = (name, pitch = null) => {
    const scripted = findCardInDatabase(name, pitch);
    if (scripted) return scripted;
    const official = lookupOfficialFabCard(name, pitch);
    if (!official) {
      throw new Error(`Unknown official card "${name}" (pitch ${pitch}) in deck ${spec.id}`);
    }
    customCards[official.id] = official;
    return official;
  };

  const heroDef = resolveCard(spec.hero);
  const weapons = spec.weapons.map((wName) => resolveCard(wName).id);
  const equipment = spec.equipment.map((eName) => resolveCard(eName).id);
  const cards = [];
  for (const [cardName, pitch, qty] of spec.cards) {
    const cDef = resolveCard(cardName, pitch);
    for (let i = 0; i < qty; i++) {
      cards.push(cDef.id);
    }
  }

  return {
    id: spec.id,
    category: 'tuned',
    name: spec.name,
    description: spec.description,
    hero: heroDef.id,
    weapons,
    equipment,
    cards,
    customCards,
  };
}

export const ARMORY_DECKS = Object.fromEntries(
  ARMORY_DECK_SPECS.map((spec) => [spec.id, buildSetPreconDeck(spec, 'armory')])
);

export const HERO_PRECON_DECKS = Object.fromEntries(
  HERO_PRECON_SPECS.map((spec) => [spec.id, buildSetPreconDeck(spec, 'hero_precon')])
);

export const TUNED_CC_DECKS = {
  ...PREBUILT_DECKS,
  ...Object.fromEntries(EXTRA_TUNED_CC_SPECS.map((spec) => [spec.id, buildTunedCatalogDeck(spec)])),
};

export const ALL_DEFAULT_DECKS = {
  ...TUNED_CC_DECKS,
  ...ARMORY_DECKS,
  ...HERO_PRECON_DECKS,
};
