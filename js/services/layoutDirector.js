/**
 * layoutDirector.js — AI Layout Director (standalone).
 * Samples rendered frames at a configurable interval, sends them to Gemini
 * vision for composition analysis (rule of thirds, balance, clutter…) and
 * returns per-frame scores + concrete apply-able suggestions.
 * IMPORTANT: the VTuber character and captions/text are LOCKED — the Layout
 * Director never analyzes-for-change nor moves them. It only adjusts the
 * other visual elements (background, b-roll, images, memes, overlays).
 */
import { callGemini } from './gemini.js';
import { state, pushHistory, markDirty, emit } from '../store.js';
import { VIDEO, LAYOUT_INTERVALS } from '../config.js';
import { Renderer } from '../engine/renderer.js';

export { LAYOUT_INTERVALS };

/** Render project frames offline at the given interval → JPEG base64 list */
export async function sampleFrames(interval = 1, { maxFrames = 24, onProgress, signal } = {}) {
  const p = state.project;
  if (!p) throw new Error('No project open');
  const canvas = document.createElement('canvas');
  canvas.width = VIDEO.width; canvas.height = VIDEO.height;
  const renderer = new Renderer(canvas);
  // downscale for token efficiency
  const out = document.createElement('canvas');
  const scale = 512 / Math.max(VIDEO.width, VIDEO.height);
  out.width = Math.round(VIDEO.width * scale);
  out.height = Math.round(VIDEO.height * scale);
  const octx = out.getContext('2d');

  const times = [];
  for (let t = 0; t < p.duration && times.length < maxFrames; t += interval) times.push(+t.toFixed(2));

  const frames = [];
  for (let i = 0; i < times.length; i++) {
    if (signal?.aborted) throw new DOMException('aborted', 'AbortError');
    const t = times[i];
    await renderer.render(p, t, false);
    // let paused video seeks settle for accuracy
    await new Promise(r => setTimeout(r, 60));
    await renderer.render(p, t, false);
    octx.drawImage(canvas, 0, 0, out.width, out.height);
    const dataUrl = out.toDataURL('image/jpeg', 0.72);
    frames.push({ t, b64: dataUrl.split(',')[1] });
    onProgress?.((i + 1) / times.length);
  }
  renderer.pauseAll();
  return frames;
}

const LAYOUT_PROMPT = `
You are a professional LAYOUT & COMPOSITION DIRECTOR for short-form vertical/horizontal video.
You receive numbered frames sampled from a video edit (frame index → timestamp given below) plus, for each frame, the list of EDITABLE ELEMENTS (background, b-roll, images, memes, overlays) with their current position/scale.

HARD CONSTRAINTS:
- The main character (VTuber) and ALL captions/text are LOCKED. NEVER suggest moving, scaling, hiding or restyling them, and never base a suggestion on them. Ignore them completely.
- You may ONLY adjust the editable elements listed for each frame, referenced by their "e" index.

For EVERY frame, evaluate composition like a cinematographer (considering only the editable elements):
- rule of thirds, visual balance, empty space, clutter, focal point strength
- element placement, overlap, framing, brightness/contrast issues
Give concrete, apply-able suggestions with pixel deltas relative to the frame size ${'{W}'}x${'{H}'}.
Prioritize: mobile-first readability, strong focal point, retention.

Respond with STRICT JSON ONLY:
{
 "frames": [
  {"index":0,"timestamp":sec,
   "scores":{"composition":0-100,"balance":0-100,"clutter":0-100,"visualInterest":0-100,"overall":0-100},
   "subjects":["what you see"],
   "problems":["short problem descriptions"],
   "suggestions":[{"element":eIndex,"action":"move|scale",
                   "dx":px,"dy":px,"scalePct":+-percent,
                   "text":"human readable suggestion"}],
   "confidence":0-1}
 ],
 "globalSuggestions":["overall advice for the whole edit"],
 "averageScore":0-100
}
Only include suggestions that meaningfully improve the frame and that target a listed element index. Frames that look good need no suggestions. If a frame has no editable elements, return scores only.`;

/** Editable visual elements at time t — excludes VTuber, captions, text, fx and audio */
function frameElements(p, t) {
  const els = [];
  for (const c of p.clips) {
    if (t < c.start || t >= c.start + c.duration) continue;
    if (c.trackId === 'vtuber' || c.trackId === 'captions') continue;
    if (c.fx || c.text || c.textStyle) continue;
    const tr = p.tracks.find(x => x.id === c.trackId);
    if (!tr) continue;
    if (['music', 'sfx', 'transitions', 'effects'].includes(tr.id)) continue;
    if (tr.kind === 'audio' || tr.kind === 'fx' || tr.kind === 'text') continue;
    els.push({
      clipId: c.id,
      track: tr.id,
      name: (c.name || tr.id).slice(0, 30),
      x: Math.round(c.x), y: Math.round(c.y), scale: +(+c.scale).toFixed(1),
      isBackground: !!c.isBackground,
    });
  }
  return els;
}

export async function analyzeLayout(interval = 1, { onProgress, signal } = {}) {
  const p = state.project;
  const frames = await sampleFrames(interval, { onProgress: r => onProgress?.(r * 0.6), signal });
  if (!frames.length) throw new Error('No frames to analyze');

  // editable elements per frame (VTuber & captions excluded — they are locked)
  const elementsByFrame = frames.map(f => frameElements(p, f.t));

  const parts = [{
    text: LAYOUT_PROMPT.replaceAll('{W}', VIDEO.width).replaceAll('{H}', VIDEO.height) +
      `\n\nPROJECT CONTEXT:\n${JSON.stringify({
        aspect: p.video.aspect, width: VIDEO.width, height: VIDEO.height,
        summary: p.aiAnalysis?.summary || null,
      })}\n\nFRAME TIMESTAMPS + EDITABLE ELEMENTS:\n${frames.map((f, i) =>
        `frame ${i} = ${f.t}s | elements: ${elementsByFrame[i].length
          ? JSON.stringify(elementsByFrame[i].map((e2, j) => ({ e: j, track: e2.track, name: e2.name, x: e2.x, y: e2.y, scale: e2.scale, bg: e2.isBackground || undefined })))
          : 'none'}`).join('\n')}`,
  }];
  for (const f of frames) parts.push({ inlineData: { mimeType: 'image/jpeg', data: f.b64 } });

  onProgress?.(0.65);
  const raw = await callGemini(parts, { signal });
  onProgress?.(0.95);
  let parsed;
  try { parsed = JSON.parse(raw); }
  catch {
    const m = raw.match(/\{[\s\S]*\}/);
    if (!m) throw new Error('Layout Director returned invalid JSON');
    parsed = JSON.parse(m[0]);
  }
  const result = {
    frames: (Array.isArray(parsed.frames) ? parsed.frames : []).map((f, i) => {
      const idx = f.index ?? i;
      return {
        index: idx,
        timestamp: isFinite(f.timestamp) ? +f.timestamp : (frames[idx]?.t ?? 0),
        scores: f.scores || {},
        subjects: Array.isArray(f.subjects) ? f.subjects : [],
        problems: Array.isArray(f.problems) ? f.problems : [],
        suggestions: Array.isArray(f.suggestions) ? f.suggestions : [],
        elements: elementsByFrame[idx] || [],
        confidence: Math.max(0, Math.min(1, +f.confidence || 0.7)),
      };
    }),
    globalSuggestions: Array.isArray(parsed.globalSuggestions) ? parsed.globalSuggestions : [],
    averageScore: Math.round(+parsed.averageScore || 0),
    interval,
  };
  onProgress?.(1);
  return result;
}

/**
 * Apply one frame's suggestions to the timeline (single undo step).
 * Targets ONLY the editable elements captured at analysis time —
 * the VTuber and captions are never touched.
 */
export function applyLayoutSuggestions(frame) {
  const p = state.project;
  if (!p || !frame?.suggestions?.length) return [];
  // resolve targets first (skip anything not mapping to a live editable clip)
  const ops = [];
  for (const s of frame.suggestions) {
    const ref = frame.elements?.[+s.element];
    if (!ref) continue;
    const clip = p.clips.find(c => c.id === ref.clipId);
    if (!clip || clip.trackId === 'vtuber' || clip.trackId === 'captions') continue;
    if (s.action !== 'move' && s.action !== 'scale') continue;
    ops.push({ clip, s, ref });
  }
  if (!ops.length) return [];
  pushHistory('AI Layout');
  const applied = [];
  for (const { clip, s, ref } of ops) {
    if (s.action === 'move') {
      const dx = +s.dx || 0, dy = +s.dy || 0;
      clip.x = +(clip.x + dx).toFixed(1);
      clip.y = +(clip.y + dy).toFixed(1);
      applied.push(s.text || `${ref.name} → ${dx},${dy}`);
    } else {
      const mul = 1 + (+s.scalePct || 0) / 100;
      clip.scale = Math.max(2, +(clip.scale * mul).toFixed(1));
      applied.push(s.text || `${ref.name} scale ${s.scalePct}%`);
    }
  }
  markDirty(); emit('timeline'); emit('project'); emit('selection');
  return applied;
}
