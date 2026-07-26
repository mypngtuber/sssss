/**
 * layoutPanel.js — AI Layout Director (standalone tab).
 * Runs AUTOMATICALLY according to the selected sampling interval:
 * opening the tab (or changing the interval) starts the analysis by itself.
 * The VTuber and captions are locked — only other visual elements
 * (background, b-roll, images, memes, overlays) are analyzed and adjusted.
 */
import { el, fmtTime } from '../../utils.js';
import { t } from '../../i18n.js';
import { state, settings } from '../../store.js';
import { LAYOUT_INTERVALS } from '../../config.js';
import { analyzeLayout, applyLayoutSuggestions } from '../../services/layoutDirector.js';
import { toast } from '../components.js';

let lastLayout = null;      // survives re-renders
let lastKey = '';           // project+interval key of lastLayout
let running = false;
let selectedInterval = 1;

export function renderLayoutPanel(host, { renderFrame }) {
  host.innerHTML = '';
  const p = state.project;
  if (!p) return;

  /* ---------- header: interval selector (auto-runs) ---------- */
  const intervalSel = el('select', { class: 'input', style: { maxWidth: '110px' } },
    ...LAYOUT_INTERVALS.map(iv => el('option', { value: iv, selected: iv === selectedInterval }, iv + 's')));
  const statusEl = el('div', { class: 'fx-summary', style: { display: 'none' } });
  const resultsHost = el('div', {});
  const rerunBtn = el('button', { class: 'btn btn-icon btn-ghost', title: t('regenerate') },
    el('i', { class: 'fa-solid fa-rotate' }));

  host.append(
    el('div', { class: 'fx-section-title' },
      el('i', { class: 'fa-solid fa-table-cells-large' }), ' ', t('layoutDirector')),
    el('p', { style: { fontSize: '11px', color: 'var(--text-2)', margin: '2px 0 8px', lineHeight: '1.6' } },
      t('layoutNote')),
    el('div', { class: 'row', style: { gap: '6px', marginBottom: '8px' } },
      el('span', { style: { fontSize: '11px', color: 'var(--text-2)' } }, t('layoutInterval')),
      intervalSel, el('span', { class: 'grow' }), rerunBtn),
    statusEl,
    resultsHost,
  );

  const key = () => `${p.id}|${selectedInterval}`;

  async function run(force = false) {
    if (running) return;
    if (!settings.apiKey) {
      statusEl.style.display = '';
      statusEl.textContent = t('needApiKey');
      return;
    }
    if (!p.clips.length) {
      statusEl.style.display = '';
      statusEl.textContent = t('noAnalysis');
      return;
    }
    if (!force && lastLayout && lastKey === key()) { renderResults(); return; }
    running = true;
    statusEl.style.display = '';
    statusEl.innerHTML = `<i class="fa-solid fa-spinner spin"></i> ${t('fxAnalyzing')} 0%`;
    resultsHost.innerHTML = '';
    try {
      lastLayout = await analyzeLayout(selectedInterval, {
        onProgress: r => { statusEl.innerHTML = `<i class="fa-solid fa-spinner spin"></i> ${t('fxAnalyzing')} ${Math.round(r * 100)}%`; },
      });
      lastKey = key();
      statusEl.style.display = 'none';
      renderResults();
    } catch (e) {
      statusEl.textContent = `${t('assistantError')} ${String(e.message).slice(0, 120)}`;
    } finally {
      running = false;
    }
  }

  intervalSel.onchange = () => { selectedInterval = +intervalSel.value; run(true); };
  rerunBtn.onclick = () => run(true);

  function renderResults() {
    resultsHost.innerHTML = '';
    if (!lastLayout) return;
    resultsHost.append(el('div', { class: 'fx-summary' },
      `${t('layoutScore')}: ${lastLayout.averageScore}% · ${lastLayout.frames.length} ${t('framesL')} · ${lastLayout.interval}s`));
    for (const g of (lastLayout.globalSuggestions || []).slice(0, 4)) {
      resultsHost.append(el('div', { class: 'fx-ret-item' }, '💡 ' + g));
    }
    const list = el('div', { class: 'fx-events' });
    let shown = 0;
    for (const f of lastLayout.frames) {
      if (!f.problems.length && !f.suggestions.length) continue;
      shown++;
      const overall = f.scores?.overall ?? '—';
      const item = el('div', { class: 'fx-event' },
        el('div', { class: 'fx-event-head' },
          el('span', { class: 'fx-event-type', style: { background: overall >= 80 ? 'var(--green)' : overall >= 60 ? 'var(--orange)' : 'var(--red)' } }, overall + '%'),
          el('span', { class: 'fx-event-label' }, fmtTime(f.timestamp)),
          el('span', { class: 'fx-event-time' }, (f.subjects || []).slice(0, 2).join(', '))),
        ...f.problems.slice(0, 3).map(pr => el('div', { class: 'fx-ret-item' }, '⚠ ' + pr)),
        ...f.suggestions.map(s => el('div', { class: 'fx-ret-item' }, '→ ' + (s.text || s.action))));
      if (f.suggestions.some(s => (s.action === 'move' || s.action === 'scale') && f.elements?.[+s.element])) {
        const ap = el('button', { class: 'btn btn-sm btn-primary', style: { marginTop: '4px' } }, t('apply'));
        ap.onclick = () => {
          const applied = applyLayoutSuggestions(f);
          renderFrame();
          toast(applied.length ? `✓ ${applied.length}` : t('noChanges'), applied.length ? 'success' : 'warn');
          ap.remove();
        };
        item.append(ap);
      }
      list.append(item);
    }
    if (!shown) {
      resultsHost.append(el('div', { class: 'empty-state' },
        el('i', { class: 'fa-solid fa-circle-check', style: { color: 'var(--green)' } }),
        t('layoutAllGood')));
    }
    resultsHost.append(list);
  }

  // auto-run according to the selected interval
  run(false);
}
