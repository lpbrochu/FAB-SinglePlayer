import { CARD_DATABASE, PITCH_COLOR, findCardInDatabase } from '../cards/cardDatabase.js';
import { lookupOfficialFabCard } from '../cards/fullCardCatalog.js';

const STORAGE_KEY = 'fab_singleplayer_custom_decks_v1';

const PITCH_NAME_MAP = {
  red: 1,
  r: 1,
  '1': 1,
  'pitch 1': 1,
  yellow: 2,
  yel: 2,
  y: 2,
  '2': 2,
  'pitch 2': 2,
  blue: 3,
  blu: 3,
  b: 3,
  '3': 3,
  'pitch 3': 3,
};

export function isFabraryUrl(text) {
  return /^https?:\/\/(?:www\.)?(?:fabrary\.net|thefabrary\.com)\/decks\/([A-Za-z0-9_-]+)/i.test(
    (text || '').trim()
  );
}

export function extractFabraryDeckId(urlOrId) {
  const trimmed = (urlOrId || '').trim();
  const urlMatch = trimmed.match(/(?:fabrary\.net|thefabrary\.com)\/decks\/([A-Za-z0-9_-]+)/i);
  if (urlMatch) return urlMatch[1];
  if (/^01[A-Z0-9]{20,}$/i.test(trimmed)) return trimmed;
  return null;
}

/**
 * Attempt to fetch a deck directly from a Fabrary URL via the local server helper (/api/fabrary).
 */
export async function fetchFabraryDeckByUrl(urlOrId) {
  const deckId = extractFabraryDeckId(urlOrId);
  if (!deckId) {
    throw new Error('Please enter a valid Fabrary deck URL (e.g. https://fabrary.net/decks/01...).');
  }
  const canonicalUrl = `https://fabrary.net/decks/${deckId}`;

  let resp;
  try {
    resp = await fetch(`/api/fabrary?deckId=${encodeURIComponent(deckId)}&url=${encodeURIComponent(canonicalUrl)}`);
  } catch {
    throw new Error(
      `Direct URL fetch requires running via ./start.sh. Open ${canonicalUrl}, click Export / Copy Decklist on Fabrary, and paste it below.`
    );
  }

  if (!resp.ok) {
    const err = new Error(
      `Direct URL fetch is unavailable on static hosting (HTTP ${resp.status}). Click "Open Deck on Fabrary" below, choose Copy Decklist, and click "Paste from Clipboard".`
    );
    err.fabraryUrl = canonicalUrl;
    throw err;
  }

  const payload = await resp.json();
  if (payload.deck) {
    return parseFabraryDeck(JSON.stringify(payload.deck));
  }
  if (payload.deckText) {
    return parseFabraryDeck(payload.deckText);
  }

  const err = new Error(
    payload.message ||
      'Fabrary renders this deck client-side. Click "Open on Fabrary", choose Copy Decklist, then click "Paste from Clipboard".'
  );
  err.fabraryUrl = canonicalUrl;
  err.needsClipboardPaste = true;
  throw err;
}

/**
 * Parse a Fabrary Text ("Copy Decklist", "Export to GEM"), CSV, or JSON decklist
 * into a structured deck object compatible with the game engine.
 */
export function parseFabraryDeck(inputText) {
  const trimmed = (inputText || '').trim();
  if (!trimmed) {
    throw new Error('Decklist input is empty.');
  }

  if (isFabraryUrl(trimmed)) {
    const err = new Error(
      'Detected a Fabrary Deck URL — click "Fetch URL" above, or copy the decklist text on Fabrary and paste it here.'
    );
    err.fabraryUrl = trimmed;
    err.isUrlDetected = true;
    throw err;
  }

  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    return parseFabraryJson(trimmed);
  }

  if (/^Quantity\s*,\s*Name/i.test(trimmed.split(/\r?\n/)[0])) {
    return parseFabraryCsv(trimmed);
  }

  return parseFabraryText(trimmed);
}

function resolveCardAny(nameOrCode, pitch, customCards, statsTracker, fallbackSection = 'main') {
  // 1. Check built-in scripted database first
  const scripted = findCardInDatabase(nameOrCode, pitch);
  if (scripted) {
    statsTracker.scriptedNames.add(scripted.name);
    return scripted;
  }

  // 2. Check full 4,965-card official FAB catalog (supports both card names and printing codes like 1HP360)
  const official = lookupOfficialFabCard(nameOrCode, pitch);
  if (official) {
    // Also check if official card's canonical name + pitch is in CARD_DATABASE (e.g. when looked up by set code 1HP360!)
    const scriptedByOfficial = findCardInDatabase(official.name, official.pitch);
    if (scriptedByOfficial) {
      statsTracker.scriptedNames.add(scriptedByOfficial.name);
      return scriptedByOfficial;
    }
    customCards[official.id] = official;
    statsTracker.catalogNames.add(official.name);
    return official;
  }

  // 3. Fallback synthetic card for unknown/homebrew names
  let inferredType = 'Action';
  let inferredSubtypes = ['Attack'];
  if (fallbackSection === 'hero') {
    inferredType = 'Hero';
    inferredSubtypes = ['Adult'];
  } else if (fallbackSection === 'weapons') {
    inferredType = 'Weapon';
    inferredSubtypes = ['1H'];
  } else if (fallbackSection === 'equipment') {
    inferredType = 'Equipment';
    inferredSubtypes = ['Chest'];
  }

  const syn = createSyntheticCard({
    name: nameOrCode || 'Unknown Card',
    pitch: inferredType === 'Action' ? (pitch || 1) : null,
    type: inferredType,
    subtypes: inferredSubtypes,
    cost: inferredType === 'Equipment' || inferredType === 'Hero' ? null : 1,
    power: inferredType === 'Equipment' || inferredType === 'Hero' ? null : 3,
    defense: inferredType === 'Weapon' || inferredType === 'Hero' ? null : (inferredType === 'Equipment' ? 1 : 3),
  });
  if (inferredType === 'Hero') {
    syn.life = 40;
    syn.intellect = 4;
  }
  customCards[syn.id] = syn;
  statsTracker.syntheticNames.add(syn.name);
  return syn;
}

function createSyntheticCard({
  name,
  pitch = 1,
  type = 'Action',
  subtypes = ['Attack'],
  cls = 'Generic',
  cost = 1,
  power = null,
  defense = 3,
  keywords = [],
  text = '',
}) {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
  const color = pitch ? PITCH_COLOR[pitch] : 'none';
  const id = `custom_${slug}_${color}`;
  const isAttack = type === 'Action' && subtypes.includes('Attack');
  const computedPower = power !== null ? power : (isAttack ? Math.max(2, 5 - (pitch || 1)) : null);

  return {
    id,
    name,
    class: cls,
    type,
    subtypes,
    pitch,
    cost: type === 'Equipment' || type === 'Hero' ? null : cost,
    power: computedPower,
    defense,
    keywords,
    text: text || 'Imported custom card (standard stat profile).',
    effects: keywords.some((k) => k.toLowerCase() === 'go again') ? { goAgain: true } : {},
    isSynthetic: true,
  };
}

function parsePitchToken(token) {
  if (token == null) return null;
  return PITCH_NAME_MAP[String(token).trim().toLowerCase()] ?? null;
}

function isNonPlayableMetaCard(cardDef) {
  const st = cardDef.subtypes || [];
  return st.includes('Event') || st.includes('Macro') || st.includes('Placeholder Card');
}

function createStatsTracker() {
  return {
    scriptedNames: new Set(),
    catalogNames: new Set(),
    syntheticNames: new Set(),
  };
}

function parseFabraryJson(jsonText) {
  let data;
  try {
    data = JSON.parse(jsonText);
  } catch (err) {
    throw new Error(`Invalid JSON deck export: ${err.message}`);
  }

  const root = Array.isArray(data) ? { cards: data } : (data.deck || data.data?.deck || data);
  const deckName = root.name || root.title || 'Imported Fabrary Deck';
  const rawHero = root.hero || root.heroName || root.heroIdentifier || root.heroCard || null;

  let heroId = null;
  const customCards = {};
  const weapons = [];
  const equipment = [];
  const mainCards = [];
  const inventoryCards = [];
  const tracker = createStatsTracker();

  if (rawHero) {
    const heroStr = typeof rawHero === 'string' ? rawHero : (rawHero.name || rawHero.cardIdentifier || '');
    const heroDef = resolveCardAny(heroStr, null, customCards, tracker, 'hero');
    if (heroDef) heroId = heroDef.id;
  }

  const pushEntry = (entry, section = 'main') => {
    if (!entry) return;
    if (entry.isMaybeboard || entry.maybeboard) return;

    const rawName = typeof entry === 'string'
      ? entry
      : (entry.cardIdentifier || entry.identifier || entry.id || entry.name || entry.cardName || entry.title || '');
    if (!rawName) return;

    const pitch = entry.pitch != null ? Number(entry.pitch) : parsePitchToken(entry.color || entry.pitchColor);
    const cardDef = resolveCardAny(rawName, pitch, customCards, tracker, section);
    if (!cardDef || isNonPlayableMetaCard(cardDef)) return;

    const mainQty = Number(entry.quantity ?? entry.count ?? entry.total ?? 1);
    const sideQty = Number(entry.sideboardQuantity ?? entry.inventoryQuantity ?? 0);
    const isSide = Boolean(entry.isSideboard || entry.sideboard || section === 'inventory');

    if (cardDef.type === 'Hero') {
      heroId = cardDef.id;
      return;
    }
    if (cardDef.type === 'Weapon') {
      const target = isSide ? inventoryCards : weapons;
      for (let i = 0; i < Math.max(1, mainQty); i++) target.push(cardDef.id);
      return;
    }
    if (cardDef.type === 'Equipment') {
      const target = isSide ? inventoryCards : equipment;
      for (let i = 0; i < Math.max(1, mainQty); i++) target.push(cardDef.id);
      return;
    }

    if (isSide) {
      for (let i = 0; i < mainQty; i++) inventoryCards.push(cardDef.id);
    } else {
      for (let i = 0; i < mainQty; i++) mainCards.push(cardDef.id);
      for (let i = 0; i < sideQty; i++) inventoryCards.push(cardDef.id);
    }
  };

  if (Array.isArray(root.weapons)) root.weapons.forEach((w) => pushEntry(w, 'weapons'));
  if (Array.isArray(root.equipment)) root.equipment.forEach((e) => pushEntry(e, 'equipment'));
  if (Array.isArray(root.deckCards)) root.deckCards.forEach((c) => pushEntry(c, 'main'));
  if (Array.isArray(root.inventory)) root.inventory.forEach((c) => pushEntry(c, 'inventory'));

  if (Array.isArray(root.cards)) {
    root.cards.forEach((c) => pushEntry(c, 'main'));
  } else if (root.cards && typeof root.cards === 'object') {
    if (Array.isArray(root.cards.weapons)) root.cards.weapons.forEach((w) => pushEntry(w, 'weapons'));
    if (Array.isArray(root.cards.equipment)) root.cards.equipment.forEach((e) => pushEntry(e, 'equipment'));
    if (Array.isArray(root.cards.main)) root.cards.main.forEach((m) => pushEntry(m, 'main'));
    if (Array.isArray(root.cards.deck)) root.cards.deck.forEach((m) => pushEntry(m, 'main'));
    if (Array.isArray(root.cards.inventory)) root.cards.inventory.forEach((m) => pushEntry(m, 'inventory'));
  }

  return finalizeParsedDeck({
    name: deckName,
    hero: heroId || 'ira_scarlet_revenger',
    weapons,
    equipment,
    cards: mainCards,
    inventory: inventoryCards,
    customCards,
    tracker,
  });
}

function parseFabraryCsv(csvText) {
  const lines = csvText.split(/\r?\n/).filter((l) => l.trim());
  let heroId = null;
  const weapons = [];
  const equipment = [];
  const mainCards = [];
  const customCards = {};
  const tracker = createStatsTracker();

  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(',').map((s) => s.replace(/^"|"$/g, '').trim());
    if (cols.length < 2) continue;
    const count = Number(cols[0]) || 1;
    const name = cols[1];
    const pitch = parsePitchToken(cols[2]);
    const code = cols[3] || null;
    const cardDef = resolveCardAny(code || name, pitch, customCards, tracker, 'main');
    if (!cardDef || isNonPlayableMetaCard(cardDef)) continue;

    if (cardDef.type === 'Hero') heroId = cardDef.id;
    else if (cardDef.type === 'Weapon') for (let k = 0; k < count; k++) weapons.push(cardDef.id);
    else if (cardDef.type === 'Equipment') for (let k = 0; k < count; k++) equipment.push(cardDef.id);
    else for (let k = 0; k < count; k++) mainCards.push(cardDef.id);
  }

  return finalizeParsedDeck({
    name: 'Imported Fabrary CSV Deck',
    hero: heroId || 'ira_scarlet_revenger',
    weapons,
    equipment,
    cards: mainCards,
    inventory: [],
    customCards,
    tracker,
  });
}

function parseFabraryText(text) {
  const lines = text.split(/\r?\n/);
  let deckName = null;
  let heroId = null;
  let section = 'main'; // 'arena' | 'weapons' | 'equipment' | 'main' | 'inventory' | 'ignore'
  const weapons = [];
  const equipment = [];
  const mainCards = [];
  const inventoryCards = [];
  const customCards = {};
  const tracker = createStatsTracker();

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('//') || line.startsWith('#')) continue;

    // Ignore Fabrary signature footer / URLs / metadata lines
    if (/deck built with .*fabrary/i.test(line)) continue;
    if (/^https?:\/\//i.test(line)) continue;
    if (/^(?:Author|Player|Date|Event|Result|Decklist\s*link|Link|Format|Class|Talents?)\s*:/i.test(line)) continue;

    // Dashed section headers from Fabrary "Copy Decklist" (e.g. "-- Equipment & Weapons --", "-- Deck --", "-- Maybe Board --")
    const dashedMatch = line.match(/^-{2,}\s*(.+?)\s*-{2,}$/);
    if (dashedMatch) {
      const h = dashedMatch[1].trim().toLowerCase();
      if (/maybe|token|considering/.test(h)) section = 'ignore';
      else if (/inventory|sideboard|side/.test(h)) section = 'inventory';
      else if (/equipment.*weapon|weapon.*equipment|arena/.test(h)) section = 'arena';
      else if (/^weapons?$/.test(h)) section = 'weapons';
      else if (/^equipment$/.test(h)) section = 'equipment';
      else if (/deck|main/.test(h)) section = 'main';
      continue;
    }

    // Metadata headers
    const nameMatch = line.match(/^(?:Deck\s*Name|Name|Deck)\s*:\s*(.+)$/i);
    if (nameMatch) {
      deckName = nameMatch[1].trim();
      continue;
    }

    const heroMatch = line.match(/^Hero(?:\s*\/\s*Young\s*Hero)?\s*:\s*(.+)$/i);
    if (heroMatch) {
      const heroName = heroMatch[1].trim();
      const heroCard = resolveCardAny(heroName, null, customCards, tracker, 'hero');
      if (heroCard) heroId = heroCard.id;
      continue;
    }

    // Inline Weapons: or Equipment: headers
    const weaponsInline = line.match(/^Weapons?\s*:\s*(.+)$/i);
    if (weaponsInline && weaponsInline[1].trim()) {
      const items = weaponsInline[1].split(',').map((s) => s.trim()).filter(Boolean);
      items.forEach((item) => addParsedCard(item, 1, 'weapons', null));
      continue;
    }

    const equipInline = line.match(/^Equipment\s*:\s*(.+)$/i);
    if (equipInline && equipInline[1].trim()) {
      const items = equipInline[1].split(',').map((s) => s.trim()).filter(Boolean);
      items.forEach((item) => addParsedCard(item, 1, 'equipment', null));
      continue;
    }

    // Plain section headers (GEM / Fabrary tournament format)
    if (/^(?:Arena\s*cards|Weapons?\s*(?:\/|&)\s*Equipment)\s*:?$/i.test(line)) {
      section = 'arena';
      continue;
    }
    if (/^Weapons?\s*:?$/i.test(line)) {
      section = 'weapons';
      continue;
    }
    if (/^Equipment\s*:?$/i.test(line)) {
      section = 'equipment';
      continue;
    }
    if (/^(?:Deck\s*cards|Mainboard|Main\s*Deck|Deck)\s*:?$/i.test(line)) {
      section = 'main';
      continue;
    }
    if (/^(?:Inventory(?:\s*cards)?|Sideboard)\s*:?$/i.test(line)) {
      section = 'inventory';
      continue;
    }
    if (/^(?:Maybe\s*Board|Maybeboard|Tokens?)\s*:?$/i.test(line)) {
      section = 'ignore';
      continue;
    }

    if (section === 'ignore') continue;

    const parsed = parseCardLine(line);
    if (parsed) {
      addParsedCard(parsed.code || parsed.name, parsed.count, section, parsed.pitch, parsed.name);
    }
  }

  function addParsedCard(lookupKey, count, targetSection, parsedPitch = null, displayName = null) {
    const cardDef = resolveCardAny(lookupKey, parsedPitch, customCards, tracker, targetSection);
    if (!cardDef || isNonPlayableMetaCard(cardDef)) return;

    // If lookupKey was a code that didn't match, retry with displayName
    if (cardDef.isSynthetic && displayName && displayName !== lookupKey) {
      delete customCards[cardDef.id];
      tracker.syntheticNames.delete(cardDef.name);
      return addParsedCard(displayName, count, targetSection, parsedPitch, null);
    }

    if (cardDef.type === 'Hero') {
      heroId = cardDef.id;
      return;
    }
    if (targetSection === 'inventory') {
      for (let i = 0; i < count; i++) inventoryCards.push(cardDef.id);
      return;
    }
    if (cardDef.type === 'Weapon') {
      for (let i = 0; i < count; i++) weapons.push(cardDef.id);
      return;
    }
    if (cardDef.type === 'Equipment') {
      for (let i = 0; i < count; i++) equipment.push(cardDef.id);
      return;
    }
    for (let i = 0; i < count; i++) mainCards.push(cardDef.id);
  }

  // Default deck name based on Hero if none provided (standard for Fabrary "Copy Decklist")
  const resolvedHero = customCards[heroId] || CARD_DATABASE[heroId];
  const finalName = deckName || (resolvedHero ? `${resolvedHero.name} (Fabrary)` : 'Imported Fabrary Deck');

  return finalizeParsedDeck({
    name: finalName,
    hero: heroId || 'ira_scarlet_revenger',
    weapons,
    equipment,
    cards: mainCards,
    inventory: inventoryCards,
    customCards,
    tracker,
  });
}

function parseCardLine(line) {
  let remaining = line.trim();
  // Strip bullet points if pasted from markdown
  remaining = remaining.replace(/^[-*•]\s+/, '');

  let count = 1;
  let code = null;

  // Leading set code bracket: "[1HP360] 3x Command and Conquer"
  const leadingCode = remaining.match(/^\[([A-Z0-9]{5,8})\]\s*(.+)$/i);
  if (leadingCode) {
    code = leadingCode[1].toUpperCase();
    remaining = leadingCode[2].trim();
  }

  // Match leading "(3) " or "3x " or "3 "
  const countMatch = remaining.match(/^(?:\((\d+)\)|(\d+)\s*x?)\s+(.+)$/i);
  if (countMatch) {
    count = Number(countMatch[1] || countMatch[2]);
    remaining = countMatch[3].trim();
  }

  // Trailing set code bracket: "Command and Conquer [1HP360]"
  const trailingCode = remaining.match(/\s*\[([A-Z0-9]{5,8})\]\s*$/i);
  if (trailingCode) {
    code = trailingCode[1].toUpperCase();
    remaining = remaining.slice(0, trailingCode.index).trim();
  }

  let pitch = null;
  // Trailing "(red)" / "(1)" / "(yellow)" / "(blue)" / "(pitch 1)" or "- Red"
  const pitchParen = remaining.match(/\(\s*(red|yellow|yel|blue|blu|1|2|3|r|y|b|pitch\s*[123])\s*\)\s*$/i);
  if (pitchParen) {
    pitch = parsePitchToken(pitchParen[1]);
    remaining = remaining.slice(0, pitchParen.index).trim();
  } else {
    const pitchDash = remaining.match(/\s+-\s+(red|yellow|blue|1|2|3)\s*$/i);
    if (pitchDash) {
      pitch = parsePitchToken(pitchDash[1]);
      remaining = remaining.slice(0, pitchDash.index).trim();
    }
  }

  if (!remaining) return null;
  if (!code && /^[A-Z]{3}\d{3}$/i.test(remaining)) {
    code = remaining.toUpperCase();
  }
  return { count: Math.max(1, count), name: remaining, pitch, code };
}

/**
 * Automatically separate extra sideboard equipment/weapons into inventory so
 * an 80-card Fabrary CC list equips 1 Head, 1 Chest, 1 Arms, 1 Legs, and <=2 hands cleanly!
 */
function normalizeArenaLoadout(weapons, equipment, inventory, customCards) {
  const lookup = (id) => customCards[id] || CARD_DATABASE[id];
  const activeWeapons = [];
  const activeEquipment = [];
  const extraInventory = [...inventory];

  let handsUsed = 0;
  for (const wid of weapons) {
    const w = lookup(wid);
    const hands = w?.subtypes?.includes('2H') ? 2 : 1;
    if (handsUsed + hands <= 2) {
      activeWeapons.push(wid);
      handsUsed += hands;
    } else {
      extraInventory.push(wid);
    }
  }

  const filledSlots = {};
  for (const eid of equipment) {
    const eq = lookup(eid);
    if (eq?.subtypes?.includes('Off-Hand') || eq?.subtypes?.includes('Quiver')) {
      if (handsUsed + 1 <= 2 || eq?.subtypes?.includes('Quiver')) {
        activeEquipment.push(eid);
        if (eq?.subtypes?.includes('Off-Hand')) handsUsed += 1;
      } else {
        extraInventory.push(eid);
      }
      continue;
    }
    const slot = ['Head', 'Chest', 'Arms', 'Legs'].find((s) => eq?.subtypes?.includes(s));
    if (slot) {
      if (!filledSlots[slot]) {
        filledSlots[slot] = eid;
        activeEquipment.push(eid);
      } else {
        extraInventory.push(eid);
      }
    } else {
      activeEquipment.push(eid);
    }
  }

  return {
    weapons: activeWeapons,
    equipment: activeEquipment,
    inventory: extraInventory,
  };
}

function computeDeckAnalytics(deck) {
  const lookup = (id) => deck.customCards?.[id] || CARD_DATABASE[id];
  const pitchCounts = { 1: 0, 2: 0, 3: 0, 0: 0 };
  const groupMap = new Map();

  for (const id of deck.cards) {
    const def = lookup(id);
    const p = def?.pitch || 0;
    pitchCounts[p] = (pitchCounts[p] || 0) + 1;
    if (!groupMap.has(id)) {
      groupMap.set(id, { id, count: 0 });
    }
    groupMap.get(id).count += 1;
  }

  return {
    pitchCounts,
    groupedMain: [...groupMap.values()],
  };
}

function finalizeParsedDeck({
  name,
  hero,
  weapons,
  equipment,
  cards,
  inventory = [],
  customCards = {},
  tracker,
}) {
  const normalizedArena = normalizeArenaLoadout(weapons, equipment, inventory, customCards);
  const baseDeck = {
    id: `custom_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
    name,
    hero,
    weapons: normalizedArena.weapons,
    equipment: normalizedArena.equipment,
    cards,
    inventory: normalizedArena.inventory,
    customCards,
    matchedCount: tracker.scriptedNames.size + tracker.catalogNames.size,
    scriptedCount: tracker.scriptedNames.size,
    catalogCount: tracker.catalogNames.size,
    syntheticNames: [...tracker.syntheticNames],
  };

  const analytics = computeDeckAnalytics(baseDeck);
  const warnings = validateClassicConstructedDeck(baseDeck);
  return {
    ...baseDeck,
    ...analytics,
    warnings,
  };
}

/**
 * Validate Classic Constructed legality rules and return clear diagnostic messages.
 */
export function validateClassicConstructedDeck(deck, extraCardMap = {}) {
  const lookup = (id) => extraCardMap[id] || deck.customCards?.[id] || CARD_DATABASE[id];
  const warnings = [];

  const hero = lookup(deck.hero);
  if (!hero || hero.type !== 'Hero') {
    warnings.push('No valid Hero found; defaulted to Ira, Scarlet Revenger.');
  } else if (hero.subtypes?.includes('Young')) {
    warnings.push(`"${hero.name}" is a Young Hero (Classic Constructed uses Adult Heroes).`);
  }

  if (deck.cards.length < 60) {
    warnings.push(`Main deck has ${deck.cards.length} cards (Classic Constructed requires at least 60).`);
  }

  const totalPool =
    deck.cards.length +
    deck.weapons.length +
    deck.equipment.length +
    (deck.inventory?.length || 0);
  if (totalPool > 80) {
    warnings.push(`Total card pool is ${totalPool} (Classic Constructed limit is 80 including Arena & Inventory).`);
  }

  // Check copy limit (max 3 per unique card ID)
  const counts = {};
  for (const id of deck.cards) {
    counts[id] = (counts[id] || 0) + 1;
    if (counts[id] === 4) {
      const c = lookup(id);
      warnings.push(`"${c?.name || id}" exceeds the 3-copy Classic Constructed limit.`);
    }
  }

  // Check weapon hands
  let handsUsed = 0;
  for (const wid of deck.weapons) {
    const w = lookup(wid);
    handsUsed += w?.subtypes?.includes('2H') ? 2 : 1;
  }
  for (const eid of deck.equipment) {
    const eq = lookup(eid);
    if (eq?.subtypes?.includes('Off-Hand')) handsUsed += 1;
  }
  if (handsUsed > 2) {
    warnings.push(`Equipped weapons/off-hands use ${handsUsed} hands (maximum 2 hands allowed).`);
  }

  // Check equipment slots
  const slots = {};
  for (const eid of deck.equipment) {
    const eq = lookup(eid);
    const slot = ['Head', 'Chest', 'Arms', 'Legs'].find((s) => eq?.subtypes?.includes(s));
    if (slot) {
      if (slots[slot]) {
        warnings.push(`Multiple equipment items in ${slot} slot.`);
      }
      slots[slot] = eid;
    }
  }

  return warnings;
}

/**
 * Auto-pad a partial deck up to 60 cards using balanced Generic staples so users
 * can test short or incomplete pasted lists immediately.
 */
export function padDeckTo60(deck) {
  const fillers = [
    'wounding_blow_red',
    'wounding_blow_yellow',
    'wounding_blow_blue',
    'ravenous_rabble_red',
    'ravenous_rabble_yellow',
    'ravenous_rabble_blue',
    'scar_for_a_scar_red',
    'scar_for_a_scar_yellow',
    'scar_for_a_scar_blue',
    'snatch_red',
    'snatch_yellow',
    'snatch_blue',
    'enlightened_strike_red',
    'enlightened_strike_yellow',
    'enlightened_strike_blue',
    'sink_below_red',
    'sink_below_yellow',
    'sink_below_blue',
    'fate_foreseen_red',
    'fate_foreseen_yellow',
    'fate_foreseen_blue',
    'razor_reflex_red',
    'razor_reflex_yellow',
    'razor_reflex_blue',
  ];
  const padded = [...deck.cards];
  const counts = {};
  for (const id of padded) counts[id] = (counts[id] || 0) + 1;

  // First try pulling non-equipment cards from inventory if present
  const remainingInventory = [];
  for (const invId of deck.inventory || []) {
    const def = deck.customCards?.[invId] || CARD_DATABASE[invId];
    if (padded.length < 60 && def && def.type !== 'Weapon' && def.type !== 'Equipment' && (counts[invId] || 0) < 3) {
      padded.push(invId);
      counts[invId] = (counts[invId] || 0) + 1;
    } else {
      remainingInventory.push(invId);
    }
  }

  for (const fid of fillers) {
    while (padded.length < 60 && (counts[fid] || 0) < 3) {
      padded.push(fid);
      counts[fid] = (counts[fid] || 0) + 1;
    }
    if (padded.length >= 60) break;
  }

  const updated = {
    ...deck,
    cards: padded,
    inventory: remainingInventory,
  };
  return {
    ...updated,
    ...computeDeckAnalytics(updated),
    warnings: validateClassicConstructedDeck(updated),
  };
}

/**
 * Trim a >60 card mainboard down to 60 cards (moving excess cards into inventory),
 * useful when a Fabrary CC list exports all 68 main+sideboard cards together.
 */
export function trimDeckTo60(deck) {
  if (deck.cards.length <= 60) return deck;
  const kept = deck.cards.slice(0, 60);
  const moved = deck.cards.slice(60);
  const updated = {
    ...deck,
    cards: kept,
    inventory: [...(deck.inventory || []), ...moved],
  };
  return {
    ...updated,
    ...computeDeckAnalytics(updated),
    warnings: validateClassicConstructedDeck(updated),
  };
}

export function loadSavedCustomDecks() {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function saveCustomDeck(deck) {
  try {
    if (typeof localStorage === 'undefined') return;
    const existing = loadSavedCustomDecks().filter((d) => d.id !== deck.id);
    existing.unshift(deck);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(existing.slice(0, 20)));
  } catch {
    // Ignore storage quota errors
  }
}

export function deleteCustomDeck(deckId) {
  try {
    if (typeof localStorage === 'undefined') return;
    const next = loadSavedCustomDecks().filter((d) => d.id !== deckId);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore
  }
}

export const SAMPLE_FABRARY_TEXT = `1 Katsu, the Wanderer (1)

-- Equipment & Weapons --
1 Breaking Scales (1)
1 Breeze Rider Boots (1)
1 Fyendal's Spring Tunic (1)
2 Harmonized Kodachi (1)
1 Mask of Momentum (1)
1 Nullrune Boots (1)

-- Deck --
3 Ancestral Empowerment (1)
3 Art of War (2)
3 Bonds of Ancestry (1)
3 Command and Conquer (1)
3 Descendent Gustwave (1)
3 Descendent Gustwave (3)
3 Enlightened Strike (1)
3 Fluster Fist (3)
3 Head Jab (1)
3 Head Jab (3)
3 Leg Tap (1)
3 Leg Tap (3)
3 Mugenshi: RELEASE (2)
3 Razor Reflex (1)
3 Sink Below (1)
3 Snatch (1)
3 Surging Strike (1)
3 Surging Strike (3)
3 Whelming Gustwave (1)
3 Whelming Gustwave (3)

-- Maybe Board --
1 Fate Foreseen (1)

Deck built with ❤️ at the FaBrary`;
