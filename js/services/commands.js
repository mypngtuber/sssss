/**
 * commands.js — global command registry + customizable keyboard shortcuts.
 * Every registered action gets: id, label (i18n key), icon, default shortcut,
 * category, run(). Custom bindings persist in localStorage and override the
 * defaults. The Command Palette (Ctrl+K) searches this registry.
 */

const registry = new Map(); // id -> {id, labelKey, icon, category, shortcut, run, when}

const LS_KEY = 'vt_shortcuts';
let custom = {};
try { custom = JSON.parse(localStorage.getItem(LS_KEY) || '{}'); } catch { custom = {}; }

export function registerCommand(cmd) {
  registry.set(cmd.id, cmd);
}
export function registerCommands(list) { for (const c of list) registerCommand(c); }
export function getCommands() { return [...registry.values()]; }
export function getCommand(id) { return registry.get(id); }
export function runCommand(id) {
  const c = registry.get(id);
  if (c && (!c.when || c.when())) { c.run(); return true; }
  return false;
}

/** Effective shortcut string for a command (custom overrides default) */
export function shortcutOf(id) {
  return custom[id] !== undefined ? custom[id] : (registry.get(id)?.shortcut || '');
}
export function setShortcut(id, combo) {
  if (combo === null || combo === (registry.get(id)?.shortcut || '')) delete custom[id];
  else custom[id] = combo;
  localStorage.setItem(LS_KEY, JSON.stringify(custom));
}
export function resetShortcuts() {
  custom = {};
  localStorage.removeItem(LS_KEY);
}
export function exportShortcuts() { return JSON.stringify(custom, null, 2); }
export function importShortcuts(json) {
  const data = JSON.parse(json);
  if (typeof data !== 'object' || Array.isArray(data)) throw new Error('Invalid shortcuts file');
  custom = data;
  localStorage.setItem(LS_KEY, JSON.stringify(custom));
}

/** Normalize a KeyboardEvent to a combo string like "Ctrl+Shift+K" */
export function comboFromEvent(e) {
  const parts = [];
  if (e.ctrlKey || e.metaKey) parts.push('Ctrl');
  if (e.shiftKey) parts.push('Shift');
  if (e.altKey) parts.push('Alt');
  let k = e.key;
  if (k === ' ') k = 'Space';
  if (k.length === 1) k = k.toUpperCase();
  if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return null; // modifier only
  parts.push(k);
  return parts.join('+');
}

/** Find a command whose EFFECTIVE shortcut matches the event (custom first) */
export function matchShortcut(e) {
  const combo = comboFromEvent(e);
  if (!combo) return null;
  for (const c of registry.values()) {
    if (shortcutOf(c.id) === combo && (!c.when || c.when())) return c;
  }
  return null;
}

/** Detect conflicts: other command using the same combo */
export function shortcutConflict(id, combo) {
  if (!combo) return null;
  for (const c of registry.values()) {
    if (c.id !== id && shortcutOf(c.id) === combo) return c;
  }
  return null;
}
