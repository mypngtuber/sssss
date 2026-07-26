/**
 * aiPanel.js — THE unified AI Director panel.
 * ONE director = video editor + SFX/VFX director + music director:
 * 1) "Full Analysis" — a single pass that analyzes the video, plans ALL
 *    effects/SFX/camera/grade (so nothing is layered twice), composes the
 *    synced music prompt, and turns every need (images, videos, SFX, the
 *    generated song) into ONE materials request list.
 * 2) User resolves the request cards (Search / Upload / Extract / Skip).
 * 3) "Execute" — builds the complete edit in one shot: timeline + effects
 *    + SFX + color grade + music, as ONE undo step. Everything editable.
 */
import { el, fmtDur } from '../../utils.js';
import { t } from '../../i18n.js';
import { ACCEPTED } from '../../config.js';
import { state, settings, saveProject, pushHistory, markDirty, emit } from '../../store.js';
import { analyzeAudio, extractAudio, improveScene } from '../../services/gemini.js';
import { generateTimeline } from '../../services/timelineGenerator.js';
import { importFile } from '../../services/assets.js';
import { aiPickSegment, extractAudioAsset, captureFrameAsset, saveVideoSegmentAsset } from '../../services/mediaExtract.js';
import { db, assetUrl } from '../../services/db.js';
import { toast, pickFiles, stars } from '../components.js';
import { renderFxSection, openMusicDirectorDialog } from './fxPanel.js';
import { analyzeFx, applyFxPlan, findSfxAsset } from '../../services/fxDirector.js';
import { generateMusicDirectorPrompt } from '../../services/musicDirector.js';

let busy = false;
let busyLabel = '';

export function renderAiPanel(host, ctx2) {
  host.innerHTML = '';
  const p = state.project;
  const a = p?.aiAnalysis;

  /* ---------- unified analyze button (video + fx + music in ONE pass) ---------- */
  const analyzeBtn = el('button', { class: 'btn btn-primary btn-block', disabled: busy },
    el('i', { class: `fa-solid ${busy ? 'fa-spinner spin' : 'fa-wand-magic-sparkles'}` }),
    busy ? (busyLabel || t('analyzing')) : t('analyzeFull'));
  analyzeBtn.onclick = () => runAnalysis(host, ctx2);
  host.append(analyzeBtn);

  if (!a) {
    host.append(el('div', { class: 'empty-state' },
      el('i', { class: 'fa-solid fa-robot' }), t('noAnalysis')));
    // FX & Music Director are part of the smart director — available even before analysis
    renderFxSection(host, ctx2 || {});
    return;
  }

  /* ---------- summary + hook ---------- */
  host.append(el('div', { class: 'scene-card', style: { marginTop: '12px' } },
    el('div', { class: 'scene-head' },
      el('span', { class: 'scene-title' }, '🎬 ', a.summary || ''),
    ),
    el('div', { class: 'scene-meta' },
      el('span', { class: 'chip' }, `${fmtDur(a.totalDuration || 0)}`),
      el('span', { class: 'chip' }, `${(a.words || []).length} ${t('wordsL')}`),
      el('span', { class: 'chip purpose' }, `${t('musicMood')}: ${a.musicRecommendation?.mood || '—'}`)),
  ));
  if (a.hook) {
    host.append(el('div', { class: 'scene-card' },
      el('div', { class: 'scene-head' },
        el('span', { class: 'scene-title' }, '🪝 ', t('hook')), stars(a.hook.strength || 3)),
      a.hook.suggestion && (a.hook.strength || 3) < 4
        ? el('p', { style: { fontSize: '11px', color: 'var(--orange)' } }, '💡 ', a.hook.suggestion) : ''));
  }

  /* ---------- planned FX + music summary (from the same analysis pass) ---------- */
  if (p.fxPlan?.events?.length) {
    const fxN = p.fxPlan.events.reduce((n, ev) => n + (ev.effects?.length || 0) + (ev.camera ? 1 : 0), 0);
    const sfxN = p.fxPlan.events.reduce((n, ev) => n + (ev.sfx?.length || 0), 0);
    host.append(el('div', { class: 'scene-card' },
      el('div', { class: 'scene-head' },
        el('span', { class: 'scene-title' }, '✨ ', t('fxPlanReady'))),
      el('div', { class: 'scene-meta' },
        el('span', { class: 'chip' }, `${fxN} VFX`),
        el('span', { class: 'chip' }, `${sfxN} SFX`),
        p.fxPlan.colorGrade && p.fxPlan.colorGrade !== 'none'
          ? el('span', { class: 'chip purpose' }, `🎨 ${p.fxPlan.colorGrade}`) : ''),
      p.fxPlan.summary ? el('p', { style: { fontSize: '11px', color: 'var(--text-2)', marginTop: '5px' } }, p.fxPlan.summary) : ''));
  }
  if (p.musicDirectorResult) {
    const m = p.musicDirectorResult;
    const promptBtn = el('button', { class: 'btn btn-sm' },
      el('i', { class: 'fa-solid fa-music' }), ' ', t('viewMusicPrompt'));
    promptBtn.onclick = () => openMusicDirectorDialog(m);
    host.append(el('div', { class: 'scene-card' },
      el('div', { class: 'scene-head' },
        el('span', { class: 'scene-title' }, '🎵 ', m.title || t('musicDirector'))),
      el('div', { class: 'scene-meta' },
        el('span', { class: 'chip' }, m.genre || ''),
        el('span', { class: 'chip' }, `${m.bpm || ''} BPM`),
        el('span', { class: 'chip' }, `${m.duration || ''}s`)),
      el('div', { style: { marginTop: '6px' } }, promptBtn)));
  }

  /* ---------- materials queue ---------- */
  const materials = p.materials || [];
  const required = materials.filter(m => m.priority === 'required');
  const requiredReady = required.every(m => ['uploaded', 'ready', 'skipped'].includes(m.status));

  if (materials.length) {
    host.append(el('h4', { style: { margin: '14px 0 8px', fontSize: '11px', textTransform: 'uppercase', color: 'var(--text-2)', letterSpacing: '.06em' } },
      `📦 ${t('materialsNeeded')} (${materials.filter(m => ['uploaded', 'ready'].includes(m.status)).length}/${materials.length})`));

    for (const m of materials) {
      const statusChip = el('span', { class: `material-status st-${m.status}` }, t(m.status));

      const searchBtn = el('button', { class: 'btn btn-sm' }, el('i', { class: 'fa-solid fa-magnifying-glass' }), ' ', t('search'));
      searchBtn.onclick = () => {
        const q = m.searchQueries?.image || m.searchQueries?.google || m.description;
        const engine = m.type === 'gif' ? `https://www.google.com/search?tbm=isch&q=${encodeURIComponent(m.searchQueries?.gif || q)}`
          : m.type === 'video' ? `https://www.youtube.com/results?search_query=${encodeURIComponent(m.searchQueries?.youtube || q)}`
          : `https://www.google.com/search?tbm=isch&q=${encodeURIComponent(q)}`;
        window.open(engine, '_blank');
      };

      const matCategory = m.type === 'music' ? 'music' : m.type === 'sfx' ? 'sfx' : m.type === 'meme' || m.type === 'gif' ? 'meme' : 'broll';
      const assignAsset = async (asset) => {
        pushHistory('Assign material');
        m.assetId = asset.id; m.status = 'uploaded';
        markDirty(); await saveProject(true);
        toast(`${asset.name} ✓`, 'success');
        renderAiPanel(host, ctx2);
      };

      const uploadBtn = el('button', { class: 'btn btn-sm btn-primary' }, el('i', { class: 'fa-solid fa-upload' }), ' ', t('upload'));
      uploadBtn.onclick = async () => {
        // audio materials also accept a VIDEO — the audio track gets extracted automatically
        const accept = m.type === 'sfx' || m.type === 'music' ? ACCEPTED.audio + ',' + ACCEPTED.video : m.type === 'video' ? ACCEPTED.video : ACCEPTED.image;
        const files = await pickFiles(accept, false);
        if (!files.length) return;
        try {
          const f = files[0];
          let asset;
          if ((m.type === 'sfx' || m.type === 'music') && f.type.startsWith('video/')) {
            toast(t('extracting'), 'info');
            asset = await extractAudioAsset(f, matCategory, f.name.replace(/\.[^.]+$/, ''));
            toast(t('audioExtracted'), 'success');
          } else {
            asset = await importFile(f, matCategory);
          }
          await assignAsset(asset);
        } catch (e) { toast(e.message, 'error'); }
      };

      /* "Extract from Video" — donor video → Gemini analyzes audio+frames → best segment auto-cut */
      const extractBtn = el('button', { class: 'btn btn-sm', title: t('extractFromVideo') },
        el('i', { class: 'fa-solid fa-scissors' }), ' ', t('extractFromVideo'));
      extractBtn.onclick = async () => {
        const files = await pickFiles(ACCEPTED.video, false);
        if (!files.length) return;
        const f = files[0];
        extractBtn.disabled = true;
        extractBtn.innerHTML = `<i class="fa-solid fa-spinner spin"></i> ${t('extracting')}`;
        try {
          const pick = await aiPickSegment(f, m.description || m.type, () => {});
          const baseName = (pick.suggestedName || m.id).replace(/[^\w\u0600-\u06FF-]+/g, '-').slice(0, 40);
          let asset;
          if (!pick.found) {
            // AI found no match — fall back sensibly (full audio / middle frame)
            toast(pick.reason || 'No exact match — using fallback', 'warn');
            pick.start = 0; pick.end = Math.min(8, 999);
          } else {
            toast(`✓ ${t('segmentFound')}: ${pick.start.toFixed(1)}s → ${pick.end.toFixed(1)}s`, 'success');
          }
          if (m.type === 'sfx' || m.type === 'music') {
            asset = await extractAudioAsset(f, matCategory, baseName, { start: pick.start, end: pick.end });
          } else if (m.type === 'video' || m.type === 'gif') {
            asset = await saveVideoSegmentAsset(f, pick.start, pick.end, matCategory, baseName, (r) => {
              extractBtn.innerHTML = `<i class="fa-solid fa-spinner spin"></i> ${(Math.min(r, 1) * 100).toFixed(0)}%`;
            });
          } else {
            // image / png / meme / screenshot / sticker / logo → capture best frame (middle of segment)
            asset = await captureFrameAsset(f, (pick.start + pick.end) / 2, matCategory, baseName);
            toast(t('captureFrame'), 'success');
          }
          await assignAsset(asset);
        } catch (e) {
          toast(e.message === 'NO_API_KEY' ? t('needApiKey') : String(e.message).slice(0, 140), 'error');
        } finally {
          extractBtn.disabled = false;
          extractBtn.innerHTML = `<i class="fa-solid fa-scissors"></i> ${t('extractFromVideo')}`;
        }
      };

      // generated-song request card → button to view the AI-composed prompt
      const promptViewBtn = m.fromMusicDirector && p.musicDirectorResult
        ? el('button', { class: 'btn btn-sm', onclick: () => openMusicDirectorDialog(p.musicDirectorResult) },
            el('i', { class: 'fa-solid fa-music' }), ' ', t('viewMusicPrompt'))
        : null;

      const skipBtn = el('button', { class: 'btn btn-sm btn-ghost' }, t('skip'));
      skipBtn.onclick = async () => {
        pushHistory('Skip material');
        m.status = 'skipped'; m.assetId = null;
        markDirty(); await saveProject(true);
        renderAiPanel(host, ctx2);
      };

      const thumb = el('div', { style: { width: '44px', height: '44px', borderRadius: '6px', background: 'var(--bg-3)', display: 'grid', placeItems: 'center', overflow: 'hidden', flex: 'none' } },
        el('i', { class: `fa-solid ${iconForType(m.type)}`, style: { color: 'var(--text-2)' } }));
      if (m.assetId) assetUrl(m.assetId).then(u => {
        if (u) { thumb.innerHTML = ''; thumb.append(el('img', { src: u, style: { width: '100%', height: '100%', objectFit: 'cover' } })); }
      });

      host.append(el('div', { class: 'material-card' },
        el('div', { class: 'row', style: { alignItems: 'flex-start' } },
          thumb,
          el('div', { class: 'grow' },
            el('div', { class: 'row', style: { justifyContent: 'space-between', marginBottom: '4px' } },
              el('span', { class: 'chip purpose' }, m.type), statusChip),
            el('p', { style: { fontSize: '11px', color: 'var(--text-1)', lineHeight: '1.5', userSelect: 'text' } }, m.description || ''))),
        el('div', { class: 'row', style: { marginTop: '8px', gap: '5px', flexWrap: 'wrap' } },
          ...(promptViewBtn ? [promptViewBtn] : []), searchBtn, uploadBtn, extractBtn, skipBtn),
      ));
    }

    /* ---------- EXECUTE: build the whole edit from the saved plan ---------- */
    const genBtn = el('button', {
      class: 'btn btn-primary btn-block', disabled: !requiredReady,
      style: { marginTop: '6px', marginBottom: '12px' },
    }, el('i', { class: 'fa-solid fa-bolt' }), t('executeEdit'));
    genBtn.onclick = () => runExecute(genBtn, host, ctx2);
    host.append(genBtn);
  }

  /* ---------- scenes ---------- */
  if (a.scenes?.length) {
    host.append(el('h4', { style: { margin: '10px 0 8px', fontSize: '11px', textTransform: 'uppercase', color: 'var(--text-2)', letterSpacing: '.06em' } },
      `🎞 ${t('scenes')} (${a.scenes.length})`));
    for (const s of a.scenes) {
      const card = el('div', { class: 'scene-card' },
        el('div', { class: 'scene-head' },
          el('span', { class: 'scene-title' }, `${s.sceneNumber}. ${s.title || ''}`),
          stars(s.score)),
        el('div', { class: 'scene-meta' },
          el('span', { class: 'chip' }, `${fmtDur(s.startTime)} → ${fmtDur(s.endTime)}`),
          el('span', { class: 'chip purpose' }, s.purpose || ''),
          el('span', { class: 'chip emotion' }, s.emotion || ''),
          el('span', { class: 'chip energy' }, `${s.energy || ''} · ${s.editingSpeed || ''}`)),
      );
      if (s.suggestion && s.score < 4) {
        card.append(el('p', { style: { fontSize: '11px', color: 'var(--orange)', marginTop: '6px' } }, '💡 ', s.suggestion));
      }
      if (s.score < 4) {
        const impBtn = el('button', { class: 'btn btn-sm', style: { marginTop: '7px' } },
          el('i', { class: 'fa-solid fa-arrows-rotate' }), ' ', t('improveScene'));
        impBtn.onclick = () => runImproveScene(s.sceneNumber, host, ctx2, impBtn);
        card.append(impBtn);
      }
      // click scene → jump playhead
      card.style.cursor = 'pointer';
      card.onclick = (e) => {
        if (e.target.closest('button')) return;
        import('../../store.js').then(({ setPlayhead }) => setPlayhead(s.startTime));
      };
      host.append(card);
    }
  }

  /* ---------- FX & Music Director (part of the smart director) ---------- */
  renderFxSection(host, ctx2 || {});
}

/* ============================================================
 * EXECUTE — builds the COMPLETE edit from the plan produced by the ONE
 * unified analysis. NO new AI calls, NO re-analysis (so effects are never
 * planned twice or stacked on top of old ones):
 *   timeline (clips/captions/b-roll/music track) + planned VFX/SFX/camera
 *   + color grade — applied together as ONE undo step.
 * ============================================================ */
async function runExecute(btn, host, ctx2) {
  const p = state.project;
  btn.disabled = true;
  btn.innerHTML = `<i class="fa-solid fa-spinner spin"></i> ${t('executing')}`;
  try {
    await saveProject(true); // save before generation

    // 1) timeline — generateTimeline() removes previous AI clips first,
    //    so re-executing never duplicates or stacks anything
    generateTimeline();

    // 2) planned effects/SFX/camera/grade from the SAME analysis pass
    //    (skipHistory → the whole execute is one undo step)
    if (p.fxPlan?.events?.length) {
      const events = p.fxPlan.events.filter(ev => ev.confidence >= 0.4);
      const { fxCount, sfxCount, missingSfx } = await applyFxPlan(events, {
        applySfx: true,
        applyGrade: p.fxPlan.colorGrade !== 'none',
        colorGrade: p.fxPlan.colorGrade,
        skipHistory: true,
      });
      toast(`✓ ${fxCount} VFX · ${sfxCount} SFX${p.fxPlan.colorGrade !== 'none' ? ' · 🎨 ' + p.fxPlan.colorGrade : ''}`, 'success');
      if (missingSfx.length) {
        toast(`${t('sfxMissing')}: ${missingSfx.map(m => m.tags.join('/')).slice(0, 4).join(' · ')}`, 'warn');
      }
    }

    await saveProject(true);
    toast(t('fullEditDone'), 'success');
  } catch (e) {
    toast(String(e.message).slice(0, 140), 'error');
  } finally {
    btn.disabled = false;
    btn.innerHTML = `<i class="fa-solid fa-bolt"></i> ${t('executeEdit')}`;
    ctx2?.renderFrame?.();
    emit('timeline');
  }
}

function iconForType(type) {
  return {
    image: 'fa-image', png: 'fa-image', meme: 'fa-face-laugh-squint', gif: 'fa-film',
    video: 'fa-video', sticker: 'fa-note-sticky', sfx: 'fa-volume-high',
    music: 'fa-music', logo: 'fa-certificate', screenshot: 'fa-camera',
  }[type] || 'fa-file';
}

/* ============================================================
 * THE unified analysis — ONE button, ONE director, ONE pass:
 * 1/3 video analysis (transcript, scenes, hook, materials)
 * 2/3 SFX & VFX plan (effects, camera, grade — planned ONCE, stored,
 *     applied later on Execute so nothing ever stacks twice)
 * 3/3 music composition synced to the planned edit
 * Then every need becomes ONE requests list: images, videos, missing
 * SFX, and the generated song — resolve them, then press Execute.
 * ============================================================ */
async function runAnalysis(host, ctx2) {
  const p = state.project;
  if (!settings.apiKey) return toast(t('needApiKey'), 'warn');
  if (!p.vtuber.assetId) return toast(t('needVtuber'), 'warn');
  if (busy) return;
  busy = true;
  const stage = (label) => { busyLabel = label; renderAiPanel(host, ctx2); };
  try {
    /* ---- 1/3 video analysis ---- */
    stage(t('anStepVideo'));
    const asset = await db.getAsset(p.vtuber.assetId);
    // cache: reuse previous extraction if same asset
    const cacheKey = `audio_${p.vtuber.assetId}`;
    let audio = await db.kvGet(cacheKey);
    if (!audio) {
      audio = await extractAudio(asset.blob);
      await db.kvSet(cacheKey, audio);
    }
    const analysis = await analyzeAudio(audio.blob, audio.mime);
    if (!analysis.totalDuration) analysis.totalDuration = audio.duration;
    pushHistory('AI Analysis');
    p.aiAnalysis = analysis;
    p.materials = analysis.materials || [];
    p.fxPlan = null;
    p.musicDirectorResult = null;
    markDirty();

    /* ---- 2/3 effects & sound design plan (same pass, planned once) ---- */
    stage(t('anStepFx'));
    try {
      const plan = await analyzeFx();
      p.fxPlan = plan;
      // SFX the plan needs but the library doesn't have → request cards
      let sfxIdx = 0;
      for (const ev of plan.events) {
        for (const s of ev.sfx || []) {
          const found = await findSfxAsset(s.tags || []);
          if (found) continue;
          const id = `mat_sfx_${sfxIdx++}`;
          s.materialId = id;
          p.materials.push({
            id, type: 'sfx', priority: 'optional', status: 'waiting', assetId: null,
            description: `SFX: ${(s.tags || []).join(', ')} — ${s.reason || ev.label}`,
            searchQueries: { google: `${(s.tags || []).join(' ')} sound effect free download` },
          });
        }
      }
      markDirty();
    } catch (e) {
      toast(`FX: ${String(e.message).slice(0, 100)}`, 'warn');
    }

    /* ---- 3/3 music composition (synced to the planned edit) ---- */
    stage(t('anStepMusic'));
    try {
      const music = await generateMusicDirectorPrompt({ fxPlan: p.fxPlan });
      p.musicDirectorResult = music;
      // the generated song = a request card like everything else
      if (!(p.materials || []).some(m => m.fromMusicDirector)) {
        p.materials.push({
          id: 'mat_music_director', type: 'music', priority: 'optional',
          status: 'waiting', assetId: null, fromMusicDirector: true,
          description: `🎵 ${music.title || 'Music'} — ${music.genre || ''} · ${music.bpm || ''} BPM · ${music.duration || ''}s`,
          searchQueries: { google: 'suno ai music generator' },
        });
      }
      markDirty();
    } catch (e) {
      toast(`🎵 ${String(e.message).slice(0, 100)}`, 'warn');
    }

    await saveProject(true);
    // cache analysis
    await db.kvSet(`analysis_${p.id}`, { time: Date.now(), analysis });
    toast('✓ ' + t('analysisDone'), 'success');
  } catch (e) {
    console.error(e);
    toast(e.message === 'NO_API_KEY' ? t('needApiKey') : `${t('apiFail')}: ${String(e.message).slice(0, 140)}`, 'error');
  } finally {
    busy = false; busyLabel = '';
    renderAiPanel(host, ctx2);
    emit('project');
  }
}

/* ---------------- improve ONE scene ---------------- */
async function runImproveScene(sceneNumber, host, ctx2, btn) {
  const p = state.project;
  if (!settings.apiKey) return toast(t('needApiKey'), 'warn');
  btn.disabled = true;
  btn.innerHTML = `<i class="fa-solid fa-spinner spin"></i> ${t('improveScene')}`;
  try {
    const cacheKey = `audio_${p.vtuber.assetId}`;
    const audio = await db.kvGet(cacheKey);
    const result = await improveScene(p.aiAnalysis, sceneNumber, audio?.blob, audio?.mime);
    pushHistory('Improve scene');
    const scene = p.aiAnalysis.scenes.find(s => s.sceneNumber === sceneNumber);
    if (result.scene) Object.assign(scene, result.scene, { sceneNumber });
    // merge scene-scoped materials/plans: replace items inside the scene range only
    const inRange = (x) => x >= scene.startTime - 0.01 && x <= scene.endTime + 0.01;
    if (Array.isArray(result.materials) && result.materials.length) {
      p.materials = p.materials.filter(m => !(m.sceneNumber === sceneNumber));
      result.materials.forEach((m, i) => { m.id = m.id || `mat_s${sceneNumber}_${i}`; m.status = 'waiting'; m.assetId = null; m.sceneNumber = sceneNumber; });
      p.materials.push(...result.materials);
    }
    if (Array.isArray(result.brollPlan) && result.brollPlan.length) {
      p.aiAnalysis.brollPlan = p.aiAnalysis.brollPlan.filter(b => !inRange(b.startTime));
      p.aiAnalysis.brollPlan.push(...result.brollPlan);
    }
    if (Array.isArray(result.soundEffects) && result.soundEffects.length) {
      p.aiAnalysis.soundEffects = p.aiAnalysis.soundEffects.filter(s => !inRange(s.time));
      p.aiAnalysis.soundEffects.push(...result.soundEffects);
    }
    markDirty();
    await saveProject(true);
    // regenerate timeline ONLY inside that scene
    generateTimeline({ scope: { start: scene.startTime, end: scene.endTime } });
    toast('✓ ' + t('regenScene'), 'success');
  } catch (e) {
    toast(`${t('apiFail')}: ${String(e.message).slice(0, 120)}`, 'error');
  } finally {
    renderAiPanel(host, ctx2);
    ctx2?.renderFrame?.();
  }
}
