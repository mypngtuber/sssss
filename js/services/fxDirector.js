/**
 * fxDirector.js — AI SFX & VFX Director.
 * Behaves like a professional editor: detects meaningful events in the video
 * (from the existing Director analysis, captions, clip pacing and optionally
 * sampled frames), then generates a complete, editable effects timeline:
 *   - procedural VFX clips (camera motion + overlay effects)
 *   - smart SFX picks from the indexed sound library (semantic tag search)
 *   - scene-preset bundles, retention boosters, color grade suggestion
 * Everything returned is user-reviewable and applied with ONE undo step.
 */
import { callGemini } from './gemini.js';
import { state, pushHistory, markDirty, emit, recalcDuration, createClip } from '../store.js';
import { FX_IDS, SCENE_PRESETS, COLOR_GRADES, SFX_TAGS, VIDEO } from '../config.js';
import { listAssets } from './assets.js';
import { isCameraFx } from '../engine/effects.js';

/* ============================================================
 * context snapshot for the director
 * ============================================================ */
function fxContext() {
  const p = state.project;
  let captions = p.clips.filter(c => c.trackId === 'captions' && c.text)
    .map(c => ({ t: +c.start.toFixed(1), d: +c.duration.toFixed(1), text: c.text }));
  // pre-timeline fallback: build caption lines from the analysis transcript,
  // so the FX plan can be produced in the SAME unified analysis pass
  if (!captions.length && p.aiAnalysis?.words?.length) {
    const ws = p.aiAnalysis.words;
    for (let i = 0; i < ws.length; i += 6) {
      const seg = ws.slice(i, i + 6);
      captions.push({
        t: +(+seg[0].s).toFixed(1),
        d: +((+seg[seg.length - 1].e) - (+seg[0].s)).toFixed(1),
        text: seg.map(w => w.w).join(' '),
      });
    }
  }
  const scenes = (p.aiAnalysis?.scenes || []).map(s => ({
    n: s.sceneNumber, start: s.startTime, end: s.endTime, title: s.title,
    purpose: s.purpose, emotion: s.emotion, energy: s.energy, editingSpeed: s.editingSpeed,
  }));
  const silences = (p.aiAnalysis?.silences || []).map(s => ({ start: s.start, end: s.end, severity: s.severity }));
  const visualClips = p.clips.filter(c => !['music', 'sfx', 'captions'].includes(c.trackId) && !c.fx)
    .map(c => ({ track: c.trackId, t: +c.start.toFixed(1), d: +c.duration.toFixed(1), name: c.name || '' }));
  return {
    duration: Math.max(p.duration || 0, p.aiAnalysis?.totalDuration || 0), aspect: p.video.aspect,
    summary: p.aiAnalysis?.summary || null,
    hook: p.aiAnalysis?.hook || null,
    scenes, silences, captions: captions.slice(0, 120), clips: visualClips.slice(0, 80),
    existingFx: p.clips.filter(c => c.fx).map(c => ({ fx: c.fx, t: +c.start.toFixed(1), d: +c.duration.toFixed(1) })),
  };
}

const FX_PROMPT = `
You are a professional SFX & VFX DIRECTOR for short-form video (YouTube Shorts / TikTok / Reels).
You receive a JSON context of an edited timeline: scenes with emotion/energy, captions with timing, silences, existing clips.
Act like an experienced editor: every effect must have a clear editorial REASON (emphasis, retention, comedy beat, impact, pacing).
NEVER spam effects. One clear accent at a time. Breathing room between effects. Quality over quantity.

DETECT meaningful events (impact moments, punchlines, reveals, emotional peaks, energy spikes, dead/static moments, hook weaknesses) and output a complete effects plan.

Available procedural effects (fx ids): ${FX_IDS.join(', ')}.
Camera effects: shake, zoomPunch, zoomIn, zoomOut, pushIn, pullBack, panLeft, panRight, whipPan, dutch.
Overlay effects: flash, impactFrame, speedLines, shockwave, glowPulse, vignette, glitch, sparkBurst, energyAura, lightning, rain, snow, dust, lensFlare, lightRays, comicPop, filmBurn, motionBlur.
Scene presets (bundles): ${Object.keys(SCENE_PRESETS).join(', ')}.
Color grades: ${Object.keys(COLOR_GRADES).join(', ')}.
SFX semantic tags: ${SFX_TAGS.join(', ')}.

RULES:
- Effects timing must match the events (captions text timing + scene emotion/energy).
- shake/zoomPunch/impactFrame/flash: only at real impact moments (punchline, hit, reveal, boss, explosion word).
- Long static stretches (>4s with no clips/effects) hurt retention → add subtle pushIn/zoomIn or a light overlay.
- Comedy → comicPop, zoomPunch, flash (short). Epic → glowPulse, pushIn, lensFlare, shake. Suspense → vignette, dust, slow pushIn.
- Durations: impact fx 0.3-0.8s; ambient fx (rain/snow/lightRays/vignette) can span a scene; camera moves 1-4s.
- intensity 20-100 must follow scene energy (low=20-40, medium=40-60, high=60-85, extreme=85-100).
- For each SFX moment give semantic "tags" (from the tag list) so the app can search the user's sound library.
- retention: list weak moments with a concrete fix.

Respond with STRICT JSON ONLY:
{
 "events": [
   {"type":"punchline|impact|reveal|hook|energySpike|deadMoment|emotionalPeak|transition|other",
    "label":"short human description",
    "start": sec, "end": sec, "confidence": 0-1,
    "effects": [{"fx":"<fx id>","start":sec,"duration":sec,"intensity":20-100,"reason":"why"}],
    "sfx": [{"tags":["tag1","tag2"],"time":sec,"volumeDb":-12,"reason":"why"}],
    "camera": "none|<camera fx id>"}
 ],
 "colorGrade": "<grade id>",
 "gradeReason": "...",
 "retention": [{"start":sec,"end":sec,"problem":"...","fix":"..."}],
 "summary": "1-2 lines describing the editing style you applied — same language as the captions"
}`;

/** LEGACY — standalone FX analysis call. No longer used by the app:
 * the unified director (gemini.js DIRECTOR_PROMPT task 11) now plans all
 * effects inside the SAME single analysis call. Kept only as a fallback API. */
export async function analyzeFx({ signal } = {}) {
  const context = fxContext();
  const raw = await callGemini([{ text: `${FX_PROMPT}\n\nTIMELINE CONTEXT:\n${JSON.stringify(context)}` }], { signal });
  let parsed;
  try { parsed = JSON.parse(raw); }
  catch {
    const m = raw.match(/\{[\s\S]*\}/);
    if (!m) throw new Error('FX Director returned invalid JSON');
    parsed = JSON.parse(m[0]);
  }
  const events = (Array.isArray(parsed.events) ? parsed.events : [])
    .filter(e => isFinite(e.start))
    .map(e => ({
      type: e.type || 'other', label: e.label || e.type || 'event',
      start: Math.max(0, +e.start),
      end: Math.min(+e.end || +e.start + 1, Math.max(state.project.duration, state.project.aiAnalysis?.totalDuration || 0) || (+e.start + 1)),
      confidence: Math.max(0, Math.min(1, +e.confidence || 0.7)),
      effects: (Array.isArray(e.effects) ? e.effects : []).filter(f => FX_IDS.includes(f.fx) && isFinite(f.start)),
      sfx: Array.isArray(e.sfx) ? e.sfx : [],
      camera: e.camera && e.camera !== 'none' && FX_IDS.includes(e.camera) ? e.camera : null,
    }));
  return {
    events,
    colorGrade: COLOR_GRADES[parsed.colorGrade] ? parsed.colorGrade : 'none',
    gradeReason: parsed.gradeReason || '',
    retention: Array.isArray(parsed.retention) ? parsed.retention : [],
    summary: parsed.summary || '',
  };
}

/* ============================================================
 * Smart SFX Engine — semantic tag search over the user library
 * ============================================================ */
export async function findSfxAsset(tags = []) {
  const assets = await listAssets({ kind: 'audio' });
  const pool = assets.filter(a => a.category === 'sfx' || a.category === 'other');
  if (!pool.length) return null;
  const want = tags.map(t2 => String(t2).toLowerCase());
  let best = null, bestScore = 0;
  for (const a of pool) {
    const hay = (a.name + ' ' + (a.tags || []).join(' ')).toLowerCase();
    let score = 0;
    for (const t2 of want) if (hay.includes(t2)) score += 2;
    // generic terms boost
    if (want.includes('impact') && /(hit|boom|punch|impact)/.test(hay)) score += 1;
    if (want.includes('whoosh') && /(whoosh|swish|swoosh)/.test(hay)) score += 1;
    if (score > bestScore) { bestScore = score; best = a; }
  }
  return bestScore > 0 ? best : null;
}

/* ============================================================
 * apply plan → timeline clips (ONE undo step, fully editable)
 * ============================================================ */
export function ensureEffectsTrack() {
  const p = state.project;
  let tr = p.tracks.find(t2 => t2.id === 'effects');
  if (!tr) {
    tr = {
      id: 'effects', name: { en: 'Effects', ar: 'مؤثرات بصرية' }, color: '#54d1ff',
      kind: 'fx', height: 28, locked: false, hidden: false, muted: false, solo: false, opacity: 100,
    };
    const idx = p.tracks.findIndex(t2 => t2.id === 'transitions');
    if (idx >= 0) p.tracks.splice(idx, 0, tr); else p.tracks.push(tr);
  }
  return tr;
}

/**
 * Apply selected events to the timeline.
 * @param {Array} events events (already filtered by the user)
 * @param {object} opts {applySfx, applyGrade, colorGrade}
 * @returns {Promise<{fxCount, sfxCount, missingSfx}>}
 */
export async function applyFxPlan(events, { applySfx = true, applyGrade = true, colorGrade = 'none', skipHistory = false } = {}) {
  const p = state.project;
  if (!p || !events.length) return { fxCount: 0, sfxCount: 0, missingSfx: [] };

  // resolve SFX assets BEFORE mutating (async work outside the undo step):
  // 1) an asset uploaded on the linked material request card wins
  // 2) otherwise semantic tag search over the library
  const sfxPicks = [];
  const missingSfx = [];
  if (applySfx) {
    const audioAssets = await listAssets({ kind: 'audio' });
    for (const ev of events) {
      for (const s of ev.sfx || []) {
        let asset = null;
        if (s.materialId) {
          const mat = (p.materials || []).find(m => m.id === s.materialId);
          if (mat?.assetId) asset = audioAssets.find(a => a.id === mat.assetId) || null;
        }
        if (!asset) asset = await findSfxAsset(s.tags || []);
        if (asset) sfxPicks.push({ ev, s, asset });
        else missingSfx.push({ tags: s.tags || [], time: s.time ?? ev.start, reason: s.reason || '' });
      }
    }
  }

  if (!skipHistory) pushHistory('AI FX Director');
  ensureEffectsTrack();
  let fxCount = 0, sfxCount = 0;

  for (const ev of events) {
    for (const f of ev.effects || []) {
      const dur = Math.max(0.15, Math.min(+f.duration || 0.5, p.duration));
      p.clips.push(createClip('effects', {
        name: f.fx, fx: f.fx,
        start: Math.max(0, +f.start), duration: dur,
        intensity: Math.max(20, Math.min(100, +f.intensity || 60)),
        transitionIn: 'cut', transitionOut: 'cut', animation: 'none',
        aiGen: true, fxReason: f.reason || ev.label, confidence: ev.confidence,
        eventType: ev.type,
      }));
      fxCount++;
    }
    if (ev.camera && !(ev.effects || []).some(f2 => f2.fx === ev.camera)) {
      p.clips.push(createClip('effects', {
        name: ev.camera, fx: ev.camera,
        start: ev.start, duration: Math.max(0.4, Math.min(ev.end - ev.start, 4)),
        intensity: 55, transitionIn: 'cut', transitionOut: 'cut', animation: 'none',
        aiGen: true, fxReason: ev.label, confidence: ev.confidence, eventType: ev.type,
      }));
      fxCount++;
    }
  }

  for (const { ev, s, asset } of sfxPicks) {
    p.clips.push(createClip('sfx', {
      name: asset.name, assetId: asset.id,
      start: Math.max(0, +s.time || ev.start),
      duration: Math.min(asset.duration || 1.5, 6),
      volume: typeof s.volumeDb === 'number' ? s.volumeDb : -10,
      transitionIn: 'cut', transitionOut: 'cut', animation: 'none',
      aiGen: true, fxReason: s.reason || ev.label,
    }));
    sfxCount++;
  }

  if (applyGrade && COLOR_GRADES[colorGrade]) p.colorGrade = colorGrade;

  recalcDuration(); markDirty();
  emit('timeline'); emit('project');
  return { fxCount, sfxCount, missingSfx };
}

/** Apply a scene preset manually at a given time (toolbox helper) */
export function applyScenePreset(presetId, start, duration = 1.2) {
  const preset = SCENE_PRESETS[presetId];
  const p = state.project;
  if (!preset || !p) return 0;
  pushHistory('FX preset ' + presetId);
  ensureEffectsTrack();
  let n = 0;
  for (const fx of preset) {
    p.clips.push(createClip('effects', {
      name: fx, fx,
      start, duration: isCameraFx(fx) ? Math.max(duration, 0.6) : duration,
      intensity: 65, transitionIn: 'cut', transitionOut: 'cut', animation: 'none',
    }));
    n++;
  }
  recalcDuration(); markDirty(); emit('timeline');
  return n;
}

/** Add a single manual FX clip at the playhead */
export function addFxClip(fxId, { start = null, duration = 0.8, intensity = 60 } = {}) {
  const p = state.project; if (!p) return null;
  pushHistory('Add FX');
  ensureEffectsTrack();
  const clip = createClip('effects', {
    name: fxId, fx: fxId,
    start: start ?? state.playhead, duration,
    intensity, transitionIn: 'cut', transitionOut: 'cut', animation: 'none',
  });
  p.clips.push(clip);
  recalcDuration(); markDirty(); emit('timeline');
  return clip;
}
