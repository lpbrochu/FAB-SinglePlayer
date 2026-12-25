import { PITCH_COLOR } from '../cards/cardDatabase.js';
import { getCardImageUrl } from '../cards/cardImages.js';
import { getCardCost, getCardDef, getEffectiveDefense } from '../engine/gameEngine.js';

function el(tag, className, text = null) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== null && text !== undefined) node.textContent = String(text);
  return node;
}

function createCardArtImg(def, className, { eager = false } = {}) {
  const url = getCardImageUrl(def);
  if (!url) return null;
  const img = document.createElement('img');
  img.className = className;
  img.src = url;
  img.alt = '';
  img.decoding = 'async';
  img.loading = eager ? 'eager' : 'lazy';
  img.width = 450;
  img.height = 628;
  img.addEventListener('error', () => {
    img.remove();
  });
  return img;
}

export function renderHeroCard(state, playerIndex, { playable = false, onInspect, onClick } = {}) {
  const player = state.players[playerIndex];
  const def = getCardDef(state, player.hero);

  const btn = el('button', 'hero-card');
  btn.type = 'button';
  if (playable) btn.dataset.playable = 'true';
  btn.setAttribute(
    'aria-label',
    `${player.name} Hero: ${def.name}, ${player.life} Life, ${player.intellect} Intellect`
  );

  const art = createCardArtImg(def, 'hero-card-art', { eager: true });
  if (art) {
    btn.classList.add('has-art');
    btn.append(art);
  }

  const overlay = el('div', 'hero-overlay');
  const top = el('div');
  top.append(
    el('div', 'hero-name', def.name),
    el('div', 'hero-class', `${def.class} · ${player.name}`)
  );

  const stats = el('div', 'hero-stats');
  stats.append(
    el('span', 'life-badge', `♥ ${player.life}`),
    el('span', 'intellect-badge', `✦ ${player.intellect}`)
  );

  overlay.append(top, stats);
  btn.append(overlay);

  if (onInspect) {
    btn.addEventListener('mouseenter', () => onInspect(player.hero, playerIndex));
    btn.addEventListener('focus', () => onInspect(player.hero, playerIndex));
  }
  if (onClick) {
    btn.addEventListener('click', () => onClick(player.hero, playerIndex));
  }
  return btn;
}

export function renderGearCard(state, playerIndex, cardInst, {
  playable = false,
  defending = false,
  onInspect,
  onClick,
} = {}) {
  const def = getCardDef(state, cardInst);
  const btn = el('button', `gear-card${cardInst.destroyed ? ' gear-destroyed' : ''}`);
  btn.type = 'button';
  if (playable) btn.dataset.playable = 'true';
  if (defending) btn.dataset.defending = 'true';

  const art = createCardArtImg(def, 'gear-card-art', { eager: true });
  if (art) {
    btn.classList.add('has-art');
    btn.append(art);
  }

  const slot = def.type === 'Weapon'
    ? 'WPN'
    : (['Head', 'Chest', 'Arms', 'Legs'].find((s) => def.subtypes?.includes(s)) || 'EQ');

  let rightStat = '';
  if (def.type === 'Weapon') {
    const pwr = (def.power || 0) + (cardInst.powerCounters || 0);
    rightStat = `⚔${pwr} · ◈${def.cost || 0}`;
  } else {
    const effDef = getEffectiveDefense(state, playerIndex, cardInst);
    rightStat = `🛡${effDef}`;
    if (def.effects?.tunic) rightStat += ` (${cardInst.energyCounters}/3)`;
  }

  btn.setAttribute('aria-label', `${def.name} (${slot}) ${rightStat}${cardInst.destroyed ? ' Destroyed' : ''}`);

  const overlay = el('div', 'gear-overlay');
  overlay.append(
    el('div', 'gear-name', def.name),
    (() => {
      const row = el('div', 'gear-meta');
      row.append(el('span', null, slot), el('span', null, rightStat));
      return row;
    })()
  );
  btn.append(overlay);

  if (onInspect) {
    btn.addEventListener('mouseenter', () => onInspect(cardInst, playerIndex));
    btn.addEventListener('focus', () => onInspect(cardInst, playerIndex));
  }
  if (onClick) {
    btn.addEventListener('click', () => onClick(cardInst, playerIndex));
  }
  return btn;
}

export function renderPlayableCard(state, playerIndex, cardInst, {
  from = 'hand',
  playable = false,
  defending = false,
  compact = false,
  onInspect,
  onClick,
  onContextInspect,
} = {}) {
  const def = getCardDef(state, cardInst);
  const cost = def.cost != null ? getCardCost(state, playerIndex, cardInst, from) : null;
  const pitchNum = def.pitch || 0;
  const pitchTag = pitchNum ? `${pitchNum} · ${PITCH_COLOR[pitchNum].toUpperCase()}` : 'GEAR';

  const btn = el('button', `fab-card${compact ? ' fab-card-compact' : ''}`);
  btn.type = 'button';
  if (playable) btn.dataset.playable = 'true';
  if (defending) btn.dataset.defending = 'true';

  const ariaParts = [
    def.name,
    pitchNum ? `Pitch ${pitchNum} ${PITCH_COLOR[pitchNum]}` : null,
    cost != null ? `Cost ${cost}` : null,
    def.power != null ? `Power ${def.power}` : null,
    def.defense != null ? `Defense ${def.defense}` : null,
    def.keywords?.length ? def.keywords.join(', ') : null,
  ].filter(Boolean);
  btn.setAttribute('aria-label', ariaParts.join(', '));

  const art = createCardArtImg(def, 'fab-card-art', { eager: from === 'hand' });
  if (art) {
    btn.classList.add('has-art');
    btn.append(art);
  }

  const strip = el('div', `card-pitch-strip pitch-${pitchNum}`);
  strip.append(
    el('span', null, pitchTag),
    el('span', null, cost != null ? `◈${cost}` : '')
  );

  // Text fallback body (visible when image hasn't loaded or is unavailable)
  const fallbackBody = el('div', 'card-fallback-body');
  fallbackBody.append(
    el('div', 'card-title', def.name),
    el('div', 'card-type-line', `${def.class} ${def.type}${def.subtypes?.length ? ` · ${def.subtypes.join(' ')}` : ''}`),
    el('div', 'card-keywords', def.keywords?.length ? def.keywords.join(' · ') : '')
  );

  const footer = el('div', 'card-footer-stats');
  footer.append(
    el('span', 'stat-pwr', def.power != null ? `⚔ ${def.power}` : '—'),
    el('span', 'stat-def', def.defense != null ? `🛡 ${def.defense}` : '—')
  );

  btn.append(strip, fallbackBody, footer);

  if (onInspect) {
    btn.addEventListener('mouseenter', () => onInspect(cardInst, playerIndex));
    btn.addEventListener('focus', () => onInspect(cardInst, playerIndex));
  }
  if (onContextInspect) {
    let longPressTimer = null;
    let longPressTriggered = false;
    let startX = 0;
    let startY = 0;

    const clearLongPress = () => {
      if (longPressTimer !== null) {
        clearTimeout(longPressTimer);
        longPressTimer = null;
      }
    };

    btn.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'touch') return;
      longPressTriggered = false;
      startX = e.clientX;
      startY = e.clientY;
      clearLongPress();
      longPressTimer = setTimeout(() => {
        longPressTriggered = true;
        longPressTimer = null;
        if (onInspect) onInspect(cardInst, playerIndex);
        onContextInspect(cardInst, playerIndex);
      }, 480);
    });

    btn.addEventListener('pointermove', (e) => {
      if (longPressTimer === null) return;
      if (Math.hypot(e.clientX - startX, e.clientY - startY) > 10) {
        clearLongPress();
      }
    });

    btn.addEventListener('pointerup', clearLongPress);
    btn.addEventListener('pointercancel', clearLongPress);
    btn.addEventListener('pointerleave', clearLongPress);

    btn.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      if (!longPressTriggered) {
        onContextInspect(cardInst, playerIndex);
      }
    });

    if (onClick) {
      btn.addEventListener('click', (e) => {
        if (longPressTriggered) {
          e.preventDefault();
          e.stopPropagation();
          longPressTriggered = false;
          return;
        }
        onClick(cardInst, playerIndex);
      });
    }
  } else if (onClick) {
    btn.addEventListener('click', () => onClick(cardInst, playerIndex));
  }
  return btn;
}

export function renderCardDetailsBox(state, cardInst, ownerIndex = 0, { large = false } = {}) {
  const def = getCardDef(state, cardInst);
  const wrap = el('div', `inspect-card-detail${large ? ' inspect-card-detail-large' : ''}`);
  if (!def) {
    wrap.textContent = 'No card selected.';
    return wrap;
  }

  const art = createCardArtImg(def, large ? 'inspect-art-large' : 'inspect-art-preview', { eager: true });
  if (art) {
    art.alt = def.name;
    wrap.append(art);
  }

  const infoCol = el('div', 'inspect-info-col');
  const header = el('div');
  header.append(
    el('h3', null, def.name),
    el('p', 'field-hint', `${def.class} · ${def.type}${def.subtypes?.length ? ` (${def.subtypes.join(', ')})` : ''}`)
  );

  const stats = el('div', 'inspect-stats-row');
  if (def.pitch != null) {
    stats.append(el('span', 'tag-pill', `Pitch: ${def.pitch} (${PITCH_COLOR[def.pitch]})`));
  }
  if (def.cost != null) {
    stats.append(el('span', 'tag-pill', `Cost: ${def.cost}`));
  }
  if (def.power != null) {
    const extra = cardInst?.powerCounters ? ` (+${cardInst.powerCounters})` : '';
    stats.append(el('span', 'tag-pill', `Power: ${def.power}${extra}`));
  }
  if (def.defense != null) {
    const eff = ownerIndex != null && cardInst?.uid
      ? getEffectiveDefense(state, ownerIndex, cardInst)
      : def.defense;
    stats.append(el('span', 'tag-pill', `Defense: ${eff}`));
  }
  if (def.life != null) {
    stats.append(el('span', 'tag-pill', `Base Life: ${def.life}`));
  }
  if (def.intellect != null) {
    stats.append(el('span', 'tag-pill', `Intellect: ${def.intellect}`));
  }

  const kwRow = el('div', 'inspect-stats-row');
  for (const kw of def.keywords || []) {
    kwRow.append(el('span', 'tag-pill', kw));
  }

  const rules = el('p', 'inspect-rules-text', def.text || 'No special text.');
  infoCol.append(header, stats);
  if (kwRow.childElementCount > 0) infoCol.append(kwRow);
  infoCol.append(rules);

  wrap.append(infoCol);
  return wrap;
}
