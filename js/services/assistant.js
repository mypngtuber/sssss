/**
 * assistant.js — AI Editing Assistant engine.
 * Natural-language editing: the user chats, Gemini reads a compact snapshot
 * of the project and returns STRICT JSON operations which are applied to the
 * timeline (with a single undo step per request).
 * Also: music prompt generator based on full project context.
 */
import { callGemini } from './gemini.js';
import { state, pushHistory, markDirty, emit, recalcDuration, createClip } from '../store.js';
import { VIDEO, TRANSITIONS, ANIMATIONS } from '../config.js';

/* ============================================================
 * project snapshot — compact, token-efficient context
 * ============================================================ */
export function projectSnapshot() {
  const p = state.project;
  if (!p) return null;
  return {
    name: p.name,
    format: { width: p.video.width, height: p.video.height, aspect: p.video.aspect, fps: p.video.fps },
    duration: p.duration,
    playhead: +state.playhead.toFixed(2),
    selectedClipIds: state.selection,
    tracks: p.tracks.map((tr, i) => ({
      id: tr.id, name: tr.name?.en || tr.id, kind: tr.kind, layerIndex: i,
      hidden: !!tr.hidden, locked: !!tr.locked, muted: !!tr.muted, solo: !!tr.solo, opacity: tr.opacity ?? 100,
    })),
    clips: p.clips.map(c => ({
      id: c.id, trackId: c.trackId, name: c.name || undefined, text: c.text || undefined,
      start: +c.start.toFixed(2), duration: +c.duration.toFixed(2),
      x: Math.round(c.x), y: Math.round(c.y), scale: +(c.scale ?? 100).toFixed(1),
      rotation: c.rotation || 0, opacity: c.opacity ?? 100,
      transitionIn: c.transitionIn, transitionOut: c.transitionOut, transDur: c.transDur,
      animation: c.animation, volume: c.volume, muted: !!c.muted,
      fadeIn: c.fadeIn || 0, fadeOut: c.fadeOut || 0,
    })),
    captionStyle: {
      x: Math.round(p.captionStyle.x), y: Math.round(p.captionStyle.y),
      scale: p.captionStyle.scale, fontSize: p.captionStyle.fontSize,
      activeColor: p.captionStyle.activeColor, inactiveColor: p.captionStyle.inactiveColor,
      font: p.captionStyle.font, outlineWidth: p.captionStyle.outlineWidth,
    },
    vtuber: p.vtuber.assetId ? { x: Math.round(p.vtuber.x), y: Math.round(p.vtuber.y), scale: p.vtuber.scale, chromaEnabled: !!p.vtuber.chroma?.enabled } : null,
    aiSummary: p.aiAnalysis?.summary || null,
  };
}

/* ============================================================
 * assistant prompt
 * ============================================================ */
const ASSISTANT_PROMPT = `
You are an AI VIDEO EDITING ASSISTANT inside a timeline editor (like Premiere Pro).
You receive: (1) a JSON snapshot of the current project, (2) the user's request in natural language (may be Arabic or English).

You must respond with STRICT JSON ONLY (no markdown):
{
 "reply": "short friendly explanation of what you did / will do — SAME LANGUAGE as the user",
 "operations": [ ... ]
}

Supported operations (use ONLY these):
- {"op":"updateClip","id":"<clipId>","set":{<props>}}            // any of: start,duration,x,y,scale,rotation,opacity,transitionIn,transitionOut,transDur,animation,volume,muted,fadeIn,fadeOut,text
- {"op":"updateClipsWhere","trackId":"<trackId>","set":{<props>}} // apply to ALL clips on a track
- {"op":"shiftClips","trackId":"<trackId|null>","from":<sec>,"delta":<sec>} // move clips at/after "from" by delta (null trackId = all tracks)
- {"op":"deleteClip","id":"<clipId>"}
- {"op":"addClip","trackId":"<trackId>","clip":{name,start,duration,x,y,scale,text}}   // caption/text clips need "text"
- {"op":"updateCaptionStyle","set":{x,y,scale,fontSize,activeColor,inactiveColor,outlineWidth}} // affects ALL captions
- {"op":"updateTrack","trackId":"<trackId>","set":{hidden,locked,muted,solo,opacity}}
- {"op":"updateVtuber","set":{x,y,scale}}
- {"op":"setChroma","enabled":true|false}

RULES:
- Frame size is given in snapshot.format (x/y are absolute pixels, center-based).
- "higher/أعلى" means smaller y. "lower/أوطى" means bigger y. Small nudge ≈ 5% of height.
- "faster transitions" → reduce transDur (min 0.1). "slower" → increase (max 1.5).
- Valid transitions: ${TRANSITIONS.join(',')}. Valid animations: ${ANIMATIONS.join(',')}.
- Removing "dead moments/silence" → use shiftClips to close gaps, or shorten clip durations.
- If the request is ambiguous or impossible, return operations:[] and ask for clarification in "reply".
- NEVER invent clip ids — only use ids present in the snapshot.
- Keep edits minimal and precise. Volume in dB (-48..12).`;

/**
 * Ask the assistant. Returns {reply, operations, applied:[descriptions]}.
 * Operations are validated and applied atomically with ONE history entry.
 */
export async function askAssistant(userMessage, { history = [], signal } = {}) {
  const snapshot = projectSnapshot();
  if (!snapshot) throw new Error('No project open');

  const convo = history.slice(-6).map(h => `${h.role === 'user' ? 'USER' : 'ASSISTANT'}: ${h.text}`).join('\n');
  const parts = [{
    text: `${ASSISTANT_PROMPT}\n\nPROJECT SNAPSHOT:\n${JSON.stringify(snapshot)}\n\n${convo ? 'RECENT CONVERSATION:\n' + convo + '\n\n' : ''}USER REQUEST:\n${userMessage}`,
  }];
  const raw = await callGemini(parts, { signal });
  let parsed;
  try { parsed = JSON.parse(raw); }
  catch {
    const m = raw.match(/\{[\s\S]*\}/);
    if (!m) throw new Error('Assistant returned invalid JSON');
    parsed = JSON.parse(m[0]);
  }
  const reply = String(parsed.reply || '');
  const operations = Array.isArray(parsed.operations) ? parsed.operations : [];
  return { reply, operations };
}

/* ============================================================
 * apply operations — validated, one undo step
 * ============================================================ */
const CLIP_PROPS = new Set(['start','duration','x','y','scale','rotation','opacity','transitionIn','transitionOut','transDur','animation','volume','muted','fadeIn','fadeOut','text','name','inPoint','loop']);
const TRACK_PROPS = new Set(['hidden','locked','muted','solo','opacity']);
const CAPSTYLE_PROPS = new Set(['x','y','scale','fontSize','activeColor','inactiveColor','outlineWidth','outlineColor','font']);

function sanitizeSet(set, allowed) {
  const out = {};
  for (const [k, v] of Object.entries(set || {})) if (allowed.has(k)) out[k] = v;
  return out;
}

/** Apply assistant operations. Returns array of human-readable change strings. */
export function applyOperations(operations, label = 'AI Assistant') {
  const p = state.project;
  if (!p || !operations.length) return [];
  pushHistory(label);
  const changes = [];

  for (const op of operations) {
    try {
      switch (op.op) {
        case 'updateClip': {
          const c = p.clips.find(cl => cl.id === op.id);
          if (!c) break;
          const set = sanitizeSet(op.set, CLIP_PROPS);
          Object.assign(c, set);
          if (set.text !== undefined && c.words) {
            // re-time words for edited caption text
            const words = String(set.text).trim().split(/\s+/);
            const span = c.duration / Math.max(words.length, 1);
            c.words = words.map((w, i) => ({ w, s: c.start + i * span, e: c.start + (i + 1) * span }));
          }
          changes.push(`clip ${c.name || c.text?.slice(0, 14) || c.id.slice(0, 6)}: ${Object.keys(set).join(', ')}`);
          break;
        }
        case 'updateClipsWhere': {
          const set = sanitizeSet(op.set, CLIP_PROPS);
          let n = 0;
          for (const c of p.clips) if (c.trackId === op.trackId) { Object.assign(c, set); n++; }
          if (op.trackId === 'captions' && (set.x !== undefined || set.y !== undefined || set.scale !== undefined)) {
            if (set.x !== undefined) p.captionStyle.x = set.x;
            if (set.y !== undefined) p.captionStyle.y = set.y;
            if (set.scale !== undefined) p.captionStyle.scale = set.scale;
          }
          if (n) changes.push(`${n} clips @${op.trackId}: ${Object.keys(set).join(', ')}`);
          break;
        }
        case 'shiftClips': {
          const delta = +op.delta || 0;
          if (!delta) break;
          let n = 0;
          for (const c of p.clips) {
            if (op.trackId && c.trackId !== op.trackId) continue;
            if (c.start >= (+op.from || 0)) { c.start = Math.max(0, c.start + delta); n++; }
          }
          if (n) changes.push(`shifted ${n} clips by ${delta}s`);
          break;
        }
        case 'deleteClip': {
          const before = p.clips.length;
          p.clips = p.clips.filter(c => c.id !== op.id);
          if (p.clips.length < before) changes.push('deleted 1 clip');
          break;
        }
        case 'addClip': {
          const tr = p.tracks.find(t2 => t2.id === op.trackId);
          if (!tr) break;
          const data = op.clip || {};
          const clip = createClip(op.trackId, {
            name: data.name || 'AI clip',
            start: Math.max(0, +data.start || state.playhead),
            duration: Math.max(0.1, +data.duration || 2),
            x: +data.x || VIDEO.width / 2, y: +data.y || VIDEO.height / 2,
            scale: +data.scale || 100,
            text: data.text || '',
            aiGen: true,
          });
          if (clip.text) {
            const words = clip.text.trim().split(/\s+/);
            const span = clip.duration / Math.max(words.length, 1);
            clip.words = words.map((w, i) => ({ w, s: clip.start + i * span, e: clip.start + (i + 1) * span }));
          }
          p.clips.push(clip);
          changes.push(`added clip on ${op.trackId}`);
          break;
        }
        case 'updateCaptionStyle': {
          const set = sanitizeSet(op.set, CAPSTYLE_PROPS);
          Object.assign(p.captionStyle, set);
          // captions share position/scale — sync clips
          for (const c of p.clips) {
            if (c.trackId !== 'captions') continue;
            if (set.x !== undefined) c.x = set.x;
            if (set.y !== undefined) c.y = set.y;
            if (set.scale !== undefined) c.scale = set.scale;
          }
          changes.push(`caption style: ${Object.keys(set).join(', ')}`);
          break;
        }
        case 'updateTrack': {
          const tr = p.tracks.find(t2 => t2.id === op.trackId);
          if (!tr) break;
          const set = sanitizeSet(op.set, TRACK_PROPS);
          Object.assign(tr, set);
          changes.push(`track ${op.trackId}: ${Object.keys(set).join(', ')}`);
          break;
        }
        case 'updateVtuber': {
          const set = sanitizeSet(op.set, new Set(['x', 'y', 'scale']));
          Object.assign(p.vtuber, set);
          const vc = p.clips.find(c => c.trackId === 'vtuber');
          if (vc) Object.assign(vc, set);
          changes.push(`vtuber: ${Object.keys(set).join(', ')}`);
          break;
        }
        case 'setChroma': {
          if (p.vtuber.chroma) { p.vtuber.chroma.enabled = op.enabled === true; changes.push(`chroma ${op.enabled ? 'on' : 'off'}`); }
          break;
        }
      }
    } catch (e) { console.warn('op failed', op, e); }
  }

  recalcDuration();
  markDirty();
  emit('timeline'); emit('project'); emit('selection');
  return changes;
}

/* ============================================================
 * Music prompt generator
 * ============================================================ */
const MUSIC_PROMPT = `
You are a professional MUSIC SUPERVISOR for short-form video content.
Analyze the given project context (script/captions, pacing, emotions, editing style, platform)
and produce ONE high-quality prompt for an AI music generator (e.g. Suno/Udio-style).

Respond with STRICT JSON ONLY:
{
 "genre": "...",
 "mood": "...",
 "tempo": "e.g. 135 BPM",
 "instruments": "comma separated",
 "energyCurve": "e.g. Slow Intro → Build → High Energy → Clean Ending",
 "loopFriendly": true|false,
 "avoid": "what to avoid",
 "prompt": "the final polished English prompt paragraph, ready to copy into a music generator"
}
The "prompt" must be in English (music generators expect English), detailed, single paragraph.
Respect the requested mood/duration/platform/loop settings given by the user.`;

export async function generateMusicPrompt({ mood = 'auto', duration = 30, platform = 'YouTube Shorts', loop = true, signal } = {}) {
  const p = state.project;
  if (!p) throw new Error('No project open');
  const captionsText = p.clips.filter(c => c.trackId === 'captions' && c.text).map(c => c.text).join(' ').slice(0, 1500);
  const scenes = (p.aiAnalysis?.scenes || []).map(s => ({ title: s.title, emotion: s.emotion, energy: s.energy, editingSpeed: s.editingSpeed }));
  const context = {
    projectName: p.name,
    videoDuration: p.duration,
    aspect: p.video.aspect,
    script: captionsText || null,
    summary: p.aiAnalysis?.summary || null,
    scenes: scenes.slice(0, 20),
    musicRecommendation: p.aiAnalysis?.musicRecommendation || null,
    clipCount: p.clips.length,
    avgClipLen: p.clips.length ? +(p.clips.reduce((s, c) => s + c.duration, 0) / p.clips.length).toFixed(1) : null,
    userSettings: { mood, musicDuration: duration, platform, loopFriendly: loop },
  };
  const raw = await callGemini([{ text: `${MUSIC_PROMPT}\n\nPROJECT CONTEXT:\n${JSON.stringify(context)}` }], { signal });
  let parsed;
  try { parsed = JSON.parse(raw); }
  catch {
    const m = raw.match(/\{[\s\S]*\}/);
    if (!m) throw new Error('Invalid music prompt response');
    parsed = JSON.parse(m[0]);
  }
  return parsed;
}
