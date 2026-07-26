/**
 * fxPanel.js — manual FX tools + Music Director dialog.
 * The SFX/VFX and Music directors are NOT separate features anymore — they
 * run automatically as part of the unified "Generate Full Edit" flow in the
 * AI Director panel (aiPanel.js). This module keeps:
 *  - manual FX toolbox (procedural effects + scene presets at the playhead)
 *  - color grade picker
 *  - openMusicDirectorDialog(result?) — shows the saved / regenerates the music prompt
 * (The AI Layout Director lives in its own tab — layoutPanel.js.)
 */
import { el, fmtTime } from '../../utils.js';
import { t, getLang } from '../../i18n.js';
import { state, settings, markDirty, emit, pushHistory } from '../../store.js';
import { FX_TYPES, SCENE_PRESETS, COLOR_GRADES } from '../../config.js';
import { applyScenePreset, addFxClip } from '../../services/fxDirector.js';
import { generateMusicDirectorPrompt } from '../../services/musicDirector.js';
import { toast, modal, contextMenu } from '../components.js';

/** Renders the manual FX tools section into `host` (appends, doesn't clear). */
export function renderFxSection(host, ctx = {}) {
  const renderFrame = ctx.renderFrame || (() => emit('timeline'));
  const wrap = el('div', { style: { display: 'flex', flexDirection: 'column', gap: '10px', marginTop: '14px' } });

  /* ================= manual FX toolbox ================= */
  const fxGrid = el('div', { class: 'fx-grid' });
  for (const f of FX_TYPES) {
    const b = el('button', { class: 'fx-tile', title: f.id, style: { '--fxc': f.color } },
      el('i', { class: `fa-solid ${f.icon}` }), el('span', {}, f.id));
    b.onclick = () => { addFxClip(f.id); renderFrame(); toast(f.id + ' ✓', 'success'); };
    fxGrid.append(b);
  }
  const presetRow = el('div', { class: 'row', style: { flexWrap: 'wrap', gap: '6px' } },
    ...Object.keys(SCENE_PRESETS).map(pr => {
      const b = el('button', { class: 'btn btn-sm' }, el('i', { class: 'fa-solid fa-layer-group' }), ' ', pr);
      b.onclick = () => { const n = applyScenePreset(pr, state.playhead); renderFrame(); toast(`${pr}: ${n} FX ✓`, 'success'); };
      return b;
    }));

  /* ================= color grade ================= */
  const gradeSel = el('select', { class: 'input' },
    ...Object.entries(COLOR_GRADES).map(([id, g]) =>
      el('option', { value: id, selected: (state.project?.colorGrade || 'none') === id }, g.label)));
  gradeSel.onchange = () => {
    pushHistory('Color grade');
    state.project.colorGrade = gradeSel.value;
    markDirty(); emit('project'); renderFrame();
  };

  /* ================= Music Director (view saved / regenerate) ================= */
  const musicBtn = el('button', { class: 'btn btn-block' },
    el('i', { class: 'fa-solid fa-music' }), ' ', t('musicDirector'));
  musicBtn.onclick = () => openMusicDirectorDialog(state.project?.musicDirectorResult || null);

  /* ---- assemble ---- */
  wrap.append(
    sectionTitle('fa-palette', t('colorGrade')), gradeSel,
    sectionTitle('fa-bolt', t('fxToolbox')), fxGrid,
    sectionTitle('fa-layer-group', t('scenePresets')), presetRow,
    sectionTitle('fa-music', t('musicDirector')), musicBtn,
  );
  host.append(wrap);
}

function sectionTitle(icon, label) {
  return el('div', { class: 'fx-section-title' }, el('i', { class: `fa-solid ${icon}` }), ' ', label);
}

/* ============================================================
 * Music Director dialog
 * @param {object|null} initial — pre-generated result (from the unified
 *   director run). If provided it is shown immediately; otherwise the
 *   prompt is generated on open. "Regenerate" always re-runs.
 * ============================================================ */
export function openMusicDirectorDialog(initial = null) {
  if (!initial && !settings.apiKey) return toast(t('needApiKey'), 'warn');
  const output = el('div', {});
  const genBtn = el('button', { class: 'btn btn-primary' },
    el('i', { class: 'fa-solid fa-wand-magic-sparkles' }), ' ', t('generate'));
  const copyBtn = el('button', { class: 'btn', style: { display: 'none' } },
    el('i', { class: 'fa-solid fa-copy' }), ' ', t('copyPrompt'));
  let lastPrompt = '';

  const show = (r) => {
    lastPrompt = r.prompt || '';
    output.innerHTML = '';
    const row = (label, val) => el('div', { class: 'mp-row' }, el('b', {}, label), el('span', {}, String(val ?? '—')));
    output.append(
      row(t('name'), r.title), row(t('duration'), r.duration + 's'),
      row(t('genre'), r.genre), row('BPM', r.bpm), row(t('moodL'), r.mood),
      row(t('instruments'), r.instruments),
    );
    if (r.sections?.length) {
      output.append(el('div', { class: 'fx-section-title', style: { marginTop: '8px' } }, t('musicSections')));
      for (const s of r.sections) {
        output.append(el('div', { class: 'fx-ret-item' },
          `${fmtTime(s.start)}–${fmtTime(s.end)} · ${s.label} (${s.energy}%) — ${s.description}`));
      }
    }
    if (r.syncNotes?.length) {
      output.append(el('div', { class: 'fx-section-title', style: { marginTop: '8px' } }, t('syncNotes')));
      for (const n of r.syncNotes.slice(0, 10)) {
        output.append(el('div', { class: 'fx-ret-item' }, `⚡ ${fmtTime(n.t)} · ${n.event} → ${n.musicAccent}`));
      }
    }
    output.append(el('div', { class: 'music-prompt-box', style: { marginTop: '10px' } }, lastPrompt));
    copyBtn.style.display = '';
    genBtn.innerHTML = `<i class="fa-solid fa-rotate"></i> ${t('regenerate')}`;
  };

  const run = async () => {
    if (!settings.apiKey) return toast(t('needApiKey'), 'warn');
    genBtn.disabled = true;
    genBtn.innerHTML = `<i class="fa-solid fa-spinner spin"></i> ${t('analyzing')}`;
    try {
      const r = await generateMusicDirectorPrompt();
      if (state.project) { state.project.musicDirectorResult = r; markDirty(); }
      show(r);
    } catch (e) {
      toast(e.message === 'NO_API_KEY' ? t('needApiKey') : e.message.slice(0, 140), 'error');
      genBtn.innerHTML = `<i class="fa-solid fa-rotate"></i> ${t('regenerate')}`;
    } finally {
      genBtn.disabled = false;
    }
  };
  genBtn.onclick = run;
  copyBtn.onclick = async () => {
    try { await navigator.clipboard.writeText(lastPrompt); toast(t('copied'), 'success'); } catch {}
  };

  modal({
    title: t('musicDirector'), wide: true,
    body: el('div', {},
      el('p', { style: { color: 'var(--text-2)', fontSize: '12px' } }, t('musicDirectorNote')),
      output),
    footer: [copyBtn, genBtn],
  });
  if (initial) show(initial); else run();
}
