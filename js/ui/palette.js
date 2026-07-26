/**
 * palette.js — VS Code-style Command Palette (Ctrl+K).
 * Fuzzy searches the global command registry; Enter / click runs the command.
 */
import { el } from '../utils.js';
import { t } from '../i18n.js';
import { getCommands, shortcutOf } from '../services/commands.js';

let paletteEl = null;

export function openPalette() {
  if (paletteEl) return closePalette();
  const input = el('input', { class: 'palette-input', placeholder: t('paletteHint'), type: 'text' });
  const list = el('div', { class: 'palette-list' });
  const box = el('div', { class: 'palette-box' }, input, list);
  paletteEl = el('div', { class: 'palette-overlay' }, box);
  paletteEl.addEventListener('pointerdown', (e) => { if (e.target === paletteEl) closePalette(); });
  document.body.append(paletteEl);

  let items = [];
  let selIdx = 0;

  const rebuild = () => {
    const q = input.value.trim().toLowerCase();
    const cmds = getCommands().filter(c => !c.when || c.when());
    items = (q
      ? cmds.filter(c => (t(c.labelKey) + ' ' + c.id + ' ' + (c.category || '')).toLowerCase().includes(q))
      : cmds
    ).slice(0, 14);
    selIdx = 0;
    render();
  };
  const render = () => {
    list.innerHTML = '';
    if (!items.length) { list.append(el('div', { class: 'palette-empty' }, t('noResults'))); return; }
    items.forEach((c, i) => {
      const sc = shortcutOf(c.id);
      const row = el('div', { class: 'palette-item' + (i === selIdx ? ' active' : '') },
        el('i', { class: `fa-solid ${c.icon || 'fa-bolt'}` }),
        el('span', { class: 'palette-label' }, t(c.labelKey)),
        el('span', { class: 'palette-cat' }, t(c.category || '')),
        sc ? el('kbd', { class: 'palette-kbd' }, sc) : '');
      row.onclick = () => { closePalette(); c.run(); };
      row.onpointerenter = () => { selIdx = i; render(); };
      list.append(row);
    });
  };

  input.addEventListener('input', rebuild);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); selIdx = Math.min(selIdx + 1, items.length - 1); render(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); selIdx = Math.max(selIdx - 1, 0); render(); }
    else if (e.key === 'Enter') { e.preventDefault(); const c = items[selIdx]; if (c) { closePalette(); c.run(); } }
    else if (e.key === 'Escape') { closePalette(); }
    e.stopPropagation();
  });

  rebuild();
  input.focus();
}

export function closePalette() {
  paletteEl?.remove();
  paletteEl = null;
}

export function isPaletteOpen() { return !!paletteEl; }
