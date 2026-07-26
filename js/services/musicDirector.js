/**
 * musicDirector.js — AI Music Director.
 * Generates a professional, timeline-aware music prompt (max 30s) that matches
 * the FINAL edit: scene intensity, camera moves, VFX/SFX accents, dialogue
 * pacing, emotions and retention structure. Never generic — every section is
 * timed against real timeline events, with synchronization notes.
 */
import { callGemini } from './gemini.js';
import { state } from '../store.js';

const MAX_MUSIC_SEC = 30;

/**
 * Build a timing map of every musically-relevant event.
 * @param {object|null} fxPlan — a PLANNED fx result (from the unified director
 *   analysis) used when the effects aren't on the timeline yet, so the music
 *   is composed against the SAME planned edit in one pass.
 */
function timelineEvents(fxPlan = null) {
  const p = state.project;
  const ev = [];
  for (const c of p.clips) {
    if (c.fx) ev.push({ t: +c.start.toFixed(2), kind: 'vfx', what: c.fx, dur: +c.duration.toFixed(2) });
    else if (c.trackId === 'sfx' && c.assetId) ev.push({ t: +c.start.toFixed(2), kind: 'sfx', what: c.name || 'sfx' });
    else if (c.trackId === 'transitions') ev.push({ t: +c.start.toFixed(2), kind: 'transition', what: c.transitionType || 'fade' });
  }
  // planned (not-yet-applied) effects from the unified analysis
  if (fxPlan?.events?.length) {
    for (const e of fxPlan.events) {
      for (const f of e.effects || []) ev.push({ t: +(+f.start).toFixed(2), kind: 'vfx', what: f.fx, dur: +(+f.duration || 0.5).toFixed(2) });
      for (const s of e.sfx || []) ev.push({ t: +(+s.time || e.start).toFixed(2), kind: 'sfx', what: (s.tags || []).join('/') });
      if (e.camera) ev.push({ t: +(+e.start).toFixed(2), kind: 'vfx', what: e.camera });
    }
  }
  // scene boundaries
  for (const s of p.aiAnalysis?.scenes || []) {
    ev.push({ t: +(+s.startTime).toFixed(2), kind: 'scene', what: `${s.title || ''} [${s.emotion || ''}/${s.energy || ''}]` });
  }
  ev.sort((a, b) => a.t - b.t);
  return ev.slice(0, 90);
}

const MUSIC_DIRECTOR_PROMPT = `
You are a professional MUSIC DIRECTOR & COMPOSER for short-form video.
You receive the COMPLETE final edit timeline: scenes with emotions/energy, every VFX accent (shakes, zooms, flashes, impacts), SFX hits, transitions, captions pacing.
Compose ONE structured music brief that a generative music AI (Suno/Udio-style) can follow EXACTLY.

STRICT RULES:
- NEVER generic. Every section must reference the real timing of the edit.
- Max duration ${MAX_MUSIC_SEC} seconds. If the video is shorter, music length = video length exactly.
- Structure the music in timed sections (intro/hook/build/drop/outro style) aligned to scene changes and event clusters.
- Every major visual event (impact, flash, boss reveal, punchline) needs a musical accent (hit, stab, riser end, drop, silence-cut).
- Choose genre from: Epic Cinematic, Anime Battle, Fantasy Adventure, Dark Orchestra, Electronic, Synthwave, Dubstep, EDM, Future Bass, Rock, Metal, Hybrid Trailer, Comedy, Retro Gaming, Chiptune, Lo-fi, Emotional Piano.
- BPM must match editing speed: comedy 90-120, gaming 130-160, anime battle 150-180, epic 120-150, suspense 70-100.
- Energy curve percentages must follow the edit's real intensity.

Respond with STRICT JSON ONLY:
{
 "title": "short music title",
 "duration": seconds (<= ${MAX_MUSIC_SEC}),
 "genre": "...",
 "bpm": number,
 "mood": "...",
 "instruments": "comma separated",
 "sections": [{"start":sec,"end":sec,"label":"Intro/Build/Drop/...","description":"what happens musically","energy":0-100}],
 "energyCurve": [{"t":sec,"energy":0-100}],
 "syncNotes": [{"t":sec,"event":"what happens in the video","musicAccent":"what the music must do"}],
 "avoid": "what to avoid",
 "prompt": "final polished ENGLISH prompt paragraph for the music AI — must mention structure timings, BPM, genre, instruments, accents; ready to copy"
}`;

export async function generateMusicDirectorPrompt({ signal, fxPlan = null } = {}) {
  const p = state.project;
  if (!p) throw new Error('No project open');
  const videoDur = Math.max(p.duration || 0, p.aiAnalysis?.totalDuration || 0);
  const duration = Math.min(MAX_MUSIC_SEC, Math.ceil(videoDur) || MAX_MUSIC_SEC);
  let captions = p.clips.filter(c => c.trackId === 'captions' && c.text).map(c => c.text).join(' ').slice(0, 900);
  if (!captions && p.aiAnalysis?.words?.length) {
    captions = p.aiAnalysis.words.map(w => w.w).join(' ').slice(0, 900);
  }
  const context = {
    videoDuration: videoDur,
    musicDuration: duration,
    aspect: p.video.aspect,
    summary: p.aiAnalysis?.summary || null,
    script: captions || null,
    scenes: (p.aiAnalysis?.scenes || []).map(s => ({
      start: s.startTime, end: s.endTime, emotion: s.emotion, energy: s.energy,
      editingSpeed: s.editingSpeed, purpose: s.purpose,
    })).slice(0, 20),
    events: timelineEvents(fxPlan),
    colorGrade: p.colorGrade || 'none',
  };
  const raw = await callGemini([{ text: `${MUSIC_DIRECTOR_PROMPT}\n\nFINAL EDIT TIMELINE:\n${JSON.stringify(context)}` }], { signal });
  let parsed;
  try { parsed = JSON.parse(raw); }
  catch {
    const m = raw.match(/\{[\s\S]*\}/);
    if (!m) throw new Error('Music Director returned invalid JSON');
    parsed = JSON.parse(m[0]);
  }
  parsed.duration = Math.min(+parsed.duration || duration, MAX_MUSIC_SEC);
  parsed.sections = Array.isArray(parsed.sections) ? parsed.sections : [];
  parsed.syncNotes = Array.isArray(parsed.syncNotes) ? parsed.syncNotes : [];
  parsed.energyCurve = Array.isArray(parsed.energyCurve) ? parsed.energyCurve : [];
  return parsed;
}
