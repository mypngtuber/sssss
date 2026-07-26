/**
 * assistantPanel.js — AI Editing Assistant chat (right panel tab).
 * Natural-language timeline editing with confirm-before-apply and undo,
 * plus the Background Music Prompt Generator.
 */
import { el } from '../../utils.js';
import { t, getLang } from '../../i18n.js';
import { state, settings, undo } from '../../store.js';
import { askAssistant, applyOperations, generateMusicPrompt } from '../../services/assistant.js';
import { toast, modal } from '../components.js';

// chat history survives panel re-renders (per session)
let chatHistory = []; // {role:'user'|'ai', text, applied?}
let busy = false;

export function renderAssistantPanel(host, { renderFrame }) {
  host.innerHTML = '';
  host.style.display = 'flex';
  host.style.flexDirection = 'column';

  if (!settings.apiKey) {
    host.append(el('div', { class: 'empty-state' },
      el('i', { class: 'fa-solid fa-robot' }),
      el('p', {}, t('needApiKey'))));
    return;
  }

  const wrap = el('div', { class: 'chat-wrap' });
  const log = el('div', { class: 'chat-log' });

  const addMsg = (role, text, extra) => {
    const m = el('div', { class: `chat-msg ${role}` }, text);
    if (extra) m.append(extra);
    log.append(m);
    log.scrollTop = log.scrollHeight;
    return m;
  };

  /* ---- input (declared before suggestions so handlers can reference it) ---- */
  const input = el('textarea', { class: 'input', rows: 2, placeholder: t('assistantPlaceholder') });
  const sendBtn = el('button', { class: 'btn btn-primary btn-icon', title: t('send') }, el('i', { class: 'fa-solid fa-paper-plane' }));

  // restore history
  if (!chatHistory.length) {
    addMsg('ai', t('assistantHello'));
  } else {
    for (const h of chatHistory) {
      const m = addMsg(h.role, h.text);
      if (h.applied?.length) m.append(el('div', { class: 'chat-changes' }, '✓ ' + h.applied.join(' · ')));
    }
  }

  /* ---- quick suggestions ---- */
  const suggestions = getLang() === 'ar'
    ? ['ارفع الكبشن لفوق شوية', 'خلي الانتقالات أسرع', 'كبّر حجم الترجمة', 'وسّط الشخصية', 'قلل صوت الموسيقى']
    : ['Move captions higher', 'Make transitions faster', 'Increase subtitle size', 'Center the VTuber', 'Lower the music volume'];
  const suggestRow = el('div', { class: 'chat-suggest' },
    ...suggestions.map(s => el('button', { class: 'btn btn-ghost', onclick: () => { input.value = s; send(); } }, s)));

  /* ---- music prompt generator button ---- */
  const musicBtn = el('button', { class: 'btn btn-sm btn-block', style: { marginBottom: '6px', flex: 'none' } },
    el('i', { class: 'fa-solid fa-music' }), ' ', t('musicPromptGen'));
  musicBtn.onclick = () => openMusicPromptDialog();

  async function send() {
    const text = input.value.trim();
    if (!text || busy) return;
    input.value = '';
    busy = true; sendBtn.disabled = true;
    chatHistory.push({ role: 'user', text });
    addMsg('user', text);
    const thinking = addMsg('ai', t('assistantThinking'));
    thinking.classList.add('thinking');
    try {
      const { reply, operations } = await askAssistant(text, { history: chatHistory });
      thinking.remove();
      if (!operations.length) {
        chatHistory.push({ role: 'ai', text: reply });
        addMsg('ai', reply);
      } else {
        // confirm-before-apply
        const applyBtn = el('button', { class: 'btn btn-sm btn-primary' },
          el('i', { class: 'fa-solid fa-check' }), ' ', `${t('applyChanges')} (${operations.length})`);
        const cancelBtn = el('button', { class: 'btn btn-sm' }, t('cancel'));
        const actions = el('div', { class: 'chat-actions' }, applyBtn, cancelBtn);
        const msg = addMsg('ai', reply, actions);
        chatHistory.push({ role: 'ai', text: reply });
        applyBtn.onclick = () => {
          const applied = applyOperations(operations, 'AI: ' + text.slice(0, 30));
          actions.remove();
          if (applied.length) {
            const undoBtn = el('button', { class: 'btn btn-sm btn-ghost', style: { color: 'var(--orange)', marginTop: '6px' } },
              el('i', { class: 'fa-solid fa-rotate-left' }), ' ', t('undo'));
            undoBtn.onclick = () => { undo(); undoBtn.remove(); renderFrame(); };
            msg.append(el('div', { class: 'chat-changes' }, '✓ ' + applied.join(' · ')), undoBtn);
            chatHistory[chatHistory.length - 1].applied = applied;
            renderFrame();
            toast('✓', 'success');
          } else {
            msg.append(el('div', { class: 'chat-changes' }, t('noChanges')));
          }
          log.scrollTop = log.scrollHeight;
        };
        cancelBtn.onclick = () => actions.remove();
      }
    } catch (e) {
      thinking.remove();
      const errText = e.message === 'NO_API_KEY' ? t('needApiKey') : (t('assistantError') + ' ' + e.message);
      chatHistory.push({ role: 'ai', text: errText });
      addMsg('ai', errText);
    } finally {
      busy = false; sendBtn.disabled = false;
      input.focus();
    }
  }

  sendBtn.onclick = send;
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); }
  });

  wrap.append(musicBtn, log, suggestRow, el('div', { class: 'chat-input-row' }, input, sendBtn));
  host.append(wrap);
}

/* ============================================================
 * Music Prompt Generator dialog
 * ============================================================ */
function openMusicPromptDialog() {
  const MOODS = ['auto', 'energetic', 'funny', 'epic', 'calm', 'suspense', 'motivational', 'happy', 'dark'];
  const PLATFORMS = ['YouTube Shorts', 'TikTok', 'Instagram Reels', 'YouTube'];

  const moodSel = el('select', { class: 'input' }, ...MOODS.map(m2 => el('option', { value: m2 }, t('mood_' + m2))));
  const durInp = el('input', { class: 'input', type: 'number', value: Math.max(15, Math.ceil(state.project?.duration || 30)), min: 10, max: 300 });
  const platSel = el('select', { class: 'input' }, ...PLATFORMS.map(pf => el('option', { value: pf }, pf)));
  const loopChk = el('input', { type: 'checkbox' });
  loopChk.checked = true;

  const output = el('div', { style: { display: 'none' } });
  const genBtn = el('button', { class: 'btn btn-primary' }, el('i', { class: 'fa-solid fa-wand-magic-sparkles' }), ' ', t('generate'));
  const copyBtn = el('button', { class: 'btn', style: { display: 'none' } }, el('i', { class: 'fa-solid fa-copy' }), ' ', t('copyPrompt'));

  let lastPrompt = '';
  const run = async () => {
    genBtn.disabled = true;
    genBtn.innerHTML = `<i class="fa-solid fa-spinner spin"></i> ${t('analyzing')}`;
    try {
      const r = await generateMusicPrompt({
        mood: moodSel.value, duration: +durInp.value || 30,
        platform: platSel.value, loop: loopChk.checked,
      });
      lastPrompt = r.prompt || '';
      output.innerHTML = '';
      output.style.display = '';
      const row = (label, val) => el('div', { class: 'mp-row' }, el('b', {}, label), el('span', {}, String(val)));
      output.append(
        row(t('genre'), r.genre || '—'),
        row(t('moodL'), r.mood || '—'),
        row(t('tempo'), r.tempo || '—'),
        row(t('instruments'), r.instruments || '—'),
        row(t('energyCurve'), r.energyCurve || '—'),
        row(t('loopFriendly'), r.loopFriendly ? '✓' : '✗'),
        row(t('avoid'), r.avoid || '—'),
        el('div', { class: 'music-prompt-box', style: { marginTop: '10px' } }, lastPrompt),
      );
      copyBtn.style.display = '';
    } catch (e) {
      toast(e.message === 'NO_API_KEY' ? t('needApiKey') : e.message, 'error');
    } finally {
      genBtn.disabled = false;
      genBtn.innerHTML = `<i class="fa-solid fa-rotate"></i> ${t('regenerate')}`;
    }
  };
  genBtn.onclick = run;
  copyBtn.onclick = async () => {
    try { await navigator.clipboard.writeText(lastPrompt); toast(t('copied'), 'success'); }
    catch { /* clipboard denied */ }
  };

  modal({
    title: t('musicPromptGen'),
    wide: true,
    body: el('div', {},
      el('div', { class: 'grid grid-2', style: { marginBottom: '10px' } },
        el('div', { class: 'field' }, el('label', {}, t('moodL')), moodSel),
        el('div', { class: 'field' }, el('label', {}, t('musicDuration')), durInp),
        el('div', { class: 'field' }, el('label', {}, t('platform')), platSel),
        el('div', { class: 'field' }, el('label', {}, t('loopFriendly')),
          el('div', { class: 'row', style: { paddingTop: '6px' } }, loopChk))),
      output),
    footer: [copyBtn, genBtn],
  });
}
