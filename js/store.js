/**
 * store.js — central app state + unlimited undo/redo history + autosave.
 * Event-driven: subscribe(event, fn). Events: project, timeline, selection,
 * playback, assets, settings, ai, route.
 */
import { db } from './services/db.js';
import { APP, VIDEO, applyVideoFormat, ASPECT_PRESETS, TRACK_COLORS, VTUBER_DEFAULTS, CHROMA_DEFAULTS, CAPTION_DEFAULTS, MUSIC_DEFAULTS, GEMINI_DEFAULT_MODEL, TRACKS } from './config.js';
import { uid, encryptLocal, decryptLocal } from './utils.js';

const listeners = new Map();
export function on(event, fn) {
  if (!listeners.has(event)) listeners.set(event, new Set());
  listeners.get(event).add(fn);
  return () => listeners.get(event).delete(fn);
}
export function emit(event, data) { listeners.get(event)?.forEach(fn => fn(data)); }

/* ---------------- settings ---------------- */
export const settings = {
  get apiKey() { const e = localStorage.getItem('vt_api_key'); return e ? decryptLocal(e) : ''; },
  set apiKey(v) { v ? localStorage.setItem('vt_api_key', encryptLocal(v)) : localStorage.removeItem('vt_api_key'); },
  get model() { return localStorage.getItem('vt_model') || GEMINI_DEFAULT_MODEL; },
  set model(v) { localStorage.setItem('vt_model', v); },
};

/* ---------------- project factory ---------------- */
export function createProjectData(name, aspect = '9:16') {
  const now = Date.now();
  const preset = ASPECT_PRESETS[aspect] || ASPECT_PRESETS['9:16'];
  return {
    id: uid(), name, version: APP.version,
    createdAt: now, updatedAt: now, archived: false,
    video: { width: preset.width, height: preset.height, fps: VIDEO.fps, aspect, codec: 'h264' },
    duration: 30,
    tracks: TRACKS.map(t => ({ ...t, locked: false, hidden: false, muted: false, solo: false, opacity: 100 })),
    clips: [],          // all clips across tracks
    captions: [],       // word-level: {id,start,end,text}
    captionStyle: { ...CAPTION_DEFAULTS },
    vtuber: { assetId: null, ...VTUBER_DEFAULTS, chroma: { ...CHROMA_DEFAULTS } },
    background: { assetId: null, type: 'color', color: '#101018' },
    musicSettings: { ...MUSIC_DEFAULTS },
    aiAnalysis: null,   // Gemini JSON
    materials: [],      // material requests
    markers: [],
  };
}

export function createClip(trackId, opts = {}) {
  return {
    id: uid(), trackId,
    start: 0, duration: 3, inPoint: 0,
    assetId: null, name: '',
    // transform
    x: VIDEO.width / 2, y: VIDEO.height / 2, scale: 100, rotation: 0, opacity: 100,
    flipH: false, flipV: false,
    // fx
    transitionIn: 'fade', transitionOut: 'fade', transDur: 0.3, animation: 'none',
    // audio
    volume: 0, muted: false, fadeIn: 0, fadeOut: 0, // volume in dB
    // caption clip only
    text: '', words: null,
    ...opts,
  };
}

/* ---------------- state ---------------- */
export const state = {
  route: 'dashboard',
  project: null,            // active project data (mutable current)
  selection: [],            // selected clip ids
  playhead: 0,
  playing: false,
  dirty: false,
};

/* ---------------- history (unlimited undo/redo) ---------------- */
let undoStack = [];
let redoStack = [];

function snapshot(label) {
  return { label, time: Date.now(), data: JSON.stringify(projectPersistable()) };
}
function projectPersistable() {
  const p = state.project;
  return p ? { ...p } : null;
}

/** Call BEFORE mutating project state */
export function pushHistory(label) {
  if (!state.project) return;
  undoStack.push(snapshot(label));
  redoStack = [];
  emit('history');
}
export function undo() {
  if (!undoStack.length || !state.project) return;
  redoStack.push(snapshot('current'));
  const s = undoStack.pop();
  state.project = JSON.parse(s.data);
  state.selection = state.selection.filter(id => state.project.clips.some(c => c.id === id));
  markDirty();
  emit('project'); emit('timeline'); emit('selection'); emit('history');
}
export function redo() {
  if (!redoStack.length || !state.project) return;
  undoStack.push(snapshot('current'));
  const s = redoStack.pop();
  state.project = JSON.parse(s.data);
  state.selection = state.selection.filter(id => state.project.clips.some(c => c.id === id));
  markDirty();
  emit('project'); emit('timeline'); emit('selection'); emit('history');
}
export function historyInfo() { return { undo: undoStack.map(s => s.label), redo: redoStack.map(s => s.label) }; }
function resetHistory() { undoStack = []; redoStack = []; emit('history'); }

/* ---------------- project lifecycle ---------------- */
export async function newProject(name, aspect = '9:16') {
  const p = createProjectData(name, aspect);
  await db.saveProject(p);
  await openProject(p.id);
  return p;
}
/**
 * Normalize/migrate a loaded project so stale VTuber data from older
 * versions can never break rendering (black screen causes):
 *  - vtuber object missing fields → filled with plain defaults
 *  - chroma missing/legacy → rebuilt, enabled is a strict boolean (default OFF)
 *  - vtuber clips with invalid duration (Infinity-duration WebM bug) → fixed
 */
function normalizeProject(p) {
  // ---- video format (older projects have no aspect) ----
  if (!p.video || !ASPECT_PRESETS[p.video.aspect]) {
    p.video = { width: 1080, height: 1920, fps: 30, aspect: '9:16', codec: 'h264' };
  }
  applyVideoFormat(p.video.aspect);
  // ---- tracks: fill new layer-system fields ----
  for (const tr of p.tracks || []) {
    if (tr.solo === undefined) tr.solo = false;
    if (tr.opacity === undefined) tr.opacity = 100;
    if (typeof tr.name === 'string') tr.name = { en: tr.name, ar: tr.name };
  }
  const vt = p.vtuber || {};
  p.vtuber = {
    assetId: vt.assetId ?? null,
    x: isFinite(vt.x) ? vt.x : VTUBER_DEFAULTS.x,
    y: isFinite(vt.y) ? vt.y : VTUBER_DEFAULTS.y,
    scale: isFinite(vt.scale) && vt.scale > 0 ? vt.scale : VTUBER_DEFAULTS.scale,
    rotation: vt.rotation ?? 0, opacity: vt.opacity ?? 100,
    chroma: { ...CHROMA_DEFAULTS, ...(vt.chroma || {}), enabled: vt.chroma?.enabled === true },
  };
  for (const c of p.clips || []) {
    if (!isFinite(c.duration) || c.duration <= 0) c.duration = 30;
    // legacy per-clip chroma flag is dead — keying is driven only by p.vtuber.chroma.enabled
    if ('chroma' in c) delete c.chroma;
  }
  // ---- AI FX Director fields ----
  if (!p.colorGrade) p.colorGrade = 'none';
  return p;
}

export async function openProject(id) {
  const p = await db.getProject(id);
  if (!p) throw new Error('Project not found');
  state.project = normalizeProject(p);
  state.selection = [];
  state.playhead = 0;
  state.playing = false;
  state.dirty = false;
  resetHistory();
  await db.kvSet('lastProjectId', id);
  emit('project'); emit('timeline'); emit('selection');
}
export function closeProject() {
  state.project = null; state.selection = []; state.playing = false;
  resetHistory();
  emit('project');
}

/**
 * Switch the ACTIVE project's aspect ratio (9:16 ↔ 16:9).
 * Elements are intelligently repositioned: relative (percentage) positions
 * are preserved, so nothing breaks or jumps off-screen.
 */
export function setProjectAspect(aspect) {
  const p = state.project;
  if (!p || !ASPECT_PRESETS[aspect] || p.video.aspect === aspect) return;
  pushHistory('Aspect ' + aspect);
  const oldW = p.video.width, oldH = p.video.height;
  const np = ASPECT_PRESETS[aspect];
  const rx = np.width / oldW, ry = np.height / oldH;
  // reposition all visual clips proportionally
  for (const c of p.clips) {
    if (typeof c.x === 'number') c.x *= rx;
    if (typeof c.y === 'number') c.y *= ry;
  }
  if (p.vtuber) { p.vtuber.x = (p.vtuber.x ?? oldW / 2) * rx; p.vtuber.y = (p.vtuber.y ?? oldH / 2) * ry; }
  if (p.captionStyle) { p.captionStyle.x = (p.captionStyle.x ?? oldW / 2) * rx; p.captionStyle.y = (p.captionStyle.y ?? oldH / 2) * ry; }
  p.video = { ...p.video, width: np.width, height: np.height, aspect };
  applyVideoFormat(aspect);
  markDirty();
  emit('project'); emit('timeline'); emit('format');
}

/* ---------------- track (layer) operations ---------------- */
export function addTrack({ kind = 'video', name = '', color = null, afterId = null } = {}) {
  const p = state.project; if (!p) return null;
  pushHistory('Add track');
  const n = name || `${kind[0].toUpperCase() + kind.slice(1)} ${p.tracks.filter(t2 => t2.kind === kind).length + 1}`;
  const track = {
    id: 'trk_' + uid().slice(0, 8),
    name: { en: n, ar: n },
    color: color || TRACK_COLORS[p.tracks.length % TRACK_COLORS.length],
    kind, height: kind === 'audio' ? 30 : 32,
    locked: false, hidden: false, muted: false, solo: false, opacity: 100,
  };
  const idx = afterId ? p.tracks.findIndex(t2 => t2.id === afterId) : -1;
  if (idx >= 0) p.tracks.splice(idx + 1, 0, track);
  else p.tracks.push(track);
  markDirty(); emit('timeline');
  return track;
}

export function removeTrack(trackId) {
  const p = state.project; if (!p) return;
  pushHistory('Remove track');
  p.tracks = p.tracks.filter(t2 => t2.id !== trackId);
  p.clips = p.clips.filter(c => c.trackId !== trackId);
  state.selection = state.selection.filter(id => p.clips.some(c => c.id === id));
  recalcDuration(); markDirty(); emit('timeline'); emit('selection');
}

export function moveTrack(trackId, dir) { // dir: -1 up (renders later/on top), +1 down
  const p = state.project; if (!p) return;
  const i = p.tracks.findIndex(t2 => t2.id === trackId);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= p.tracks.length) return;
  pushHistory('Reorder track');
  [p.tracks[i], p.tracks[j]] = [p.tracks[j], p.tracks[i]];
  markDirty(); emit('timeline');
}

export function updateTrack(trackId, patch, label = 'Edit track') {
  const p = state.project; if (!p) return;
  const tr = p.tracks.find(t2 => t2.id === trackId); if (!tr) return;
  pushHistory(label);
  Object.assign(tr, patch);
  markDirty(); emit('timeline');
}
export async function saveProject(silent = false) {
  if (!state.project) return;
  state.project.updatedAt = Date.now();
  await db.saveProject(JSON.parse(JSON.stringify(state.project)));
  state.dirty = false;
  if (!silent) emit('saved');
}
export function markDirty() { state.dirty = true; }

/* autosave every minute + crash recovery */
let autosaveTimer = null;
export function startAutosave() {
  clearInterval(autosaveTimer);
  autosaveTimer = setInterval(async () => {
    if (state.project && state.dirty) {
      await saveProject(true);
      await db.kvSet('autosave_' + state.project.id, { time: Date.now(), data: JSON.stringify(state.project) });
      emit('autosaved');
    }
  }, APP.autosaveIntervalMs);
  window.addEventListener('beforeunload', () => { if (state.project && state.dirty) { try { navigator.sendBeacon && saveProject(true); } catch {} } });
}

/* ---------------- clip operations ---------------- */
export function getClip(id) { return state.project?.clips.find(c => c.id === id) ?? null; }
export function addClip(clip, label = 'Add clip') {
  pushHistory(label);
  state.project.clips.push(clip);
  recalcDuration(); markDirty(); emit('timeline');
  return clip;
}
export function updateClip(id, patch, label = 'Edit clip', withHistory = true) {
  const c = getClip(id); if (!c) return;
  if (withHistory) pushHistory(label);
  Object.assign(c, patch);
  recalcDuration(); markDirty(); emit('timeline');
}
export function deleteClips(ids, label = 'Delete') {
  if (!ids.length) return;
  pushHistory(label);
  state.project.clips = state.project.clips.filter(c => !ids.includes(c.id));
  state.selection = state.selection.filter(id => !ids.includes(id));
  recalcDuration(); markDirty(); emit('timeline'); emit('selection');
}
export function duplicateClips(ids) {
  if (!ids.length) return;
  pushHistory('Duplicate');
  const copies = [];
  for (const id of ids) {
    const c = getClip(id); if (!c) continue;
    const copy = { ...JSON.parse(JSON.stringify(c)), id: uid(), start: c.start + c.duration };
    state.project.clips.push(copy); copies.push(copy.id);
  }
  state.selection = copies;
  recalcDuration(); markDirty(); emit('timeline'); emit('selection');
}
export function splitClip(id, time) {
  const c = getClip(id); if (!c) return;
  if (time <= c.start + 0.05 || time >= c.start + c.duration - 0.05) return;
  pushHistory('Split');
  const off = time - c.start;
  const right = { ...JSON.parse(JSON.stringify(c)), id: uid(), start: time, duration: c.duration - off, inPoint: (c.inPoint || 0) + off };
  c.duration = off;
  state.project.clips.push(right);
  markDirty(); emit('timeline');
}
export function setSelection(ids) { state.selection = ids; emit('selection'); }
export function recalcDuration() {
  const p = state.project; if (!p) return;
  let max = 5;
  for (const c of p.clips) max = Math.max(max, c.start + c.duration);
  for (const w of p.captions) max = Math.max(max, w.end);
  p.duration = Math.max(10, Math.ceil(max + 0.5));
}

/* ---------------- playback ---------------- */
export function setPlayhead(t) {
  state.playhead = Math.max(0, Math.min(t, state.project?.duration ?? 0));
  emit('playback');
}
export function setPlaying(v) { state.playing = v; emit('playback'); }

/* ---------------- routing ---------------- */
export function navigate(route) {
  state.route = route;
  emit('route');
}
