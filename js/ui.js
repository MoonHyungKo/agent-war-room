/**
 * ui.js — 화면 렌더러.
 *
 * 탭(회의실/작업실/에이전트 현황/공유 메모), 채널 칩, @멘션 바, 산출물 카드,
 * 토큰/비용 현황, 테마 전환을 담당합니다. 엔진은 모릅니다.
 */

import { renderMarkdown, hexA } from './markdown.js';
import {
  STAGES, TABS, SAMPLE_PROMPTS, PRESETS, MODELS, QUICK_CHIPS, MODE_INFO, priceOf,
  PROVIDERS, DEFAULT_SETTINGS, providerById, providerOfModel, hasKey, hasAnyKey, modelMeta,
  leadOf,
} from './config.js';

let h = {};
let agentsRef = [];
let channelRef = null;
let stateRef = null;
let artifactScope = 'this';
let currentNode = null;
let mentionState = null;
const nodeMap = new Map();

const $ = (s) => document.querySelector(s);
const el = (tag, cls, html) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (html != null) n.innerHTML = html;
  return n;
};
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const time = (ts) => new Date(ts || Date.now()).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false });
const nfmt = (n) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k` : String(n || 0));
const usd = (v) => (v >= 0.01 ? `$${v.toFixed(2)}` : `$${v.toFixed(4)}`);

/** 지금 팀의 대장(LEAD) id — 옛 id 가 남아 있어도 배지는 한 명만 불습니다. */
const leadIdOf = (list) => leadOf(list)?.id || null;

export function initUI(handlers) {
  h = handlers;
  const els = {
    sidebar: $('#sidebar'), backdrop: $('#backdrop'), drawerClose: $('#drawerClose'), menuBtn: $('#menuBtn'),
    agentList: $('#agentList'), addAgentBtn: $('#addAgentBtn'),
    presetList: $('#presetList'),
    roomTitle: $('#roomTitle'), roomSub: $('#roomSub'), liveDot: $('#liveDot'),
    modePill: $('#modePill'), modeLabel: $('#modeLabel'), avatarStack: $('#avatarStack'),
    themeBtn: $('#themeBtn'), settingsBtn: $('#settingsBtn'), settingsBtn2: $('#settingsBtn2'),
    stageToggle: $('#stageToggle'), tabs: $('#tabs'), channelRow: $('#channelRow'),
    viewChat: $('#viewChat'), viewWorkroom: $('#viewWorkroom'), viewAgents: $('#viewAgents'), viewMemo: $('#viewMemo'),
    stagePanel: $('#stagePanel'), stageHeadValue: $('#stageHeadValue'), stagePct: $('#stagePct'),
    progressBar: $('#progressBar'), stageList: $('#stageList'), stageListMobile: $('#stageListMobile'),
    planSteps: $('#planSteps'), channelMeta: $('#channelMeta'),
    mobileStage: $('#mobileStage'), msumBtn: $('#msumBtn'), msumValue: $('#msumValue'), msumBar: $('#msumBar'),
    messages: $('#messages'), suggestRow: $('#suggestRow'), mentionBar: $('#mentionBar'),
    input: $('#promptInput'), inputShell: $('#inputShell'), sendBtn: $('#sendBtn'), stopBtn: $('#stopBtn'),
    hintRight: $('#hintRight'),
    // settings
    settingsModal: $('#settingsModal'), demoToggle: $('#demoToggle'),
    modelInput: $('#modelInput'), modelOptions: $('#modelOptions'),
    tempInput: $('#tempInput'), tempValue: $('#tempValue'),
    saveSettingsBtn: $('#saveSettingsBtn'), resetAllBtn: $('#resetAllBtn'),
    themeSeg: $('#themeSeg'), settingsAgentList: $('#settingsAgentList'),
    keyInputs: {}, baseInputs: {}, stateLabels: {}, testLabels: {},
    // agent
    agentModal: $('#agentModal'), agentModalTitle: $('#agentModalTitle'), agentEmoji: $('#agentEmoji'),
    agentName: $('#agentName'), agentRole: $('#agentRole'), agentColor: $('#agentColor'),
    agentStage: $('#agentStage'), agentSystem: $('#agentSystem'),
    agentProvider: $('#agentProvider'), agentModelSelect: $('#agentModelSelect'),
    agentCustomWrap: $('#agentCustomWrap'), agentModelInput: $('#agentModelInput'), agentModelHelp: $('#agentModelHelp'),
    saveAgentBtn: $('#saveAgentBtn'), deleteAgentBtn: $('#deleteAgentBtn'),
    // channel
    channelModal: $('#channelModal'), channelEmoji: $('#channelEmoji'), channelName: $('#channelName'),
    channelMode: $('#channelMode'), saveChannelBtn: $('#saveChannelBtn'),
    // workroom
    artifactGrid: $('#artifactGrid'), scopeThis: $('#scopeThis'), scopeAll: $('#scopeAll'),
    // status
    usageStrip: $('#usageStrip'), usageSub: $('#usageSub'), agentCards: $('#agentCards'), resetUsageBtn: $('#resetUsageBtn'),
    // memo
    memoBrief: $('#memoBrief'), memoRules: $('#memoRules'), saveMemoBtn: $('#saveMemoBtn'), memoSub: $('#memoSub'),
    // artifact modal
    artifactModal: $('#artifactModal'), artifactTitle: $('#artifactTitle'), artifactMeta: $('#artifactMeta'),
    artifactBody: $('#artifactBody'), artifactCopyBtn: $('#artifactCopyBtn'), artifactDownloadBtn: $('#artifactDownloadBtn'),
    toast: $('#toast'),
  };
  h.els = els;
  window.__ui = els;

  PROVIDERS.forEach((p) => {
    els.keyInputs[p.id] = document.getElementById(`key_${p.id}`);
    els.baseInputs[p.id] = document.getElementById(`base_${p.id}`);
    els.stateLabels[p.id] = document.getElementById(`state_${p.id}`);
    els.testLabels[p.id] = document.getElementById(`test_${p.id}`);
  });

  bindStatic(els);
  fillModelOptions(els);
  return {
    els,
    renderAll, renderAgents, renderTabs, renderChannels, renderHeader, renderMessages, renderStages,
    renderMentionBar, renderComposerHints, renderMode, renderArtifacts, renderAgentStatus, renderMemo,
    setView, setBusy, appendMessage, updateStreaming, endStreaming, errorNotice,
    toast, openSettings, openAgentModal, closeAgentModal, openChannelModal, openArtifact,
    focusInput, setDraft, clearDraft, scrollBottom, insertMention, confirmDelete, setProviderResult,
    renderSettingsAgents, setTheme,
  };
}

/* ------------------------------------------------------------------ */
/** 모델 ID datalist — 드롭다운 선택 + 직접 입력을 동시에 지원 */
function fillModelOptions(els) {
  if (!els.modelOptions) return;
  els.modelOptions.innerHTML = MODELS
    .map((m) => `<option value="${m.id}">${esc(providerById(m.provider).name)} · ${esc(m.label)}</option>`)
    .join('');
}

/** 설정 모달의 프로바이더별 키 상태 배지 */
function paintProviderState(els, pid) {
  const label = els.stateLabels?.[pid];
  if (!label) return;
  const val = (els.keyInputs?.[pid]?.value || '').trim();
  label.textContent = val ? (val.length > 8 ? `키 …${val.slice(-4)}` : '키 있음') : '키 없음';
  label.classList.toggle('on', !!val);
}

function paintAgentModelHelp(els, value, settings) {
  if (!els.agentModelHelp) return;
  const picked = (value || '').trim();
  if (!picked) {
    els.agentModelHelp.textContent = `비우면 기본 모델(${settings?.model || DEFAULT_SETTINGS.model})을 사용합니다.`;
    return;
  }
  const provider = providerById(providerOfModel(picked));
  const known = modelMeta(picked);
  const price = priceOf(picked);
  const keyNote = settings && !hasKey(settings, provider.id)
    ? ` · ${provider.name} 키가 없어 실제로는 키가 있는 모델로 대체됩니다.`
    : '';
  els.agentModelHelp.textContent =
    `${provider.name}${known ? ' · 목록에 있는 모델' : ' · 직접 입력한 커스텀 ID'}`
    + ` · $${price.in}/${price.out} per 1M tokens(추정)${keyNote}`;
}

/** 프로바이더에 맞춰 담당 모델 select 를 다시 채웁니다. */
function fillAgentModelSelect(els, provider, currentModel = '') {
  const list = MODELS.filter((m) => m.provider === provider);
  const known = list.some((m) => m.id === currentModel);
  els.agentModelSelect.innerHTML = [
    ...list.map((m) => `<option value="${m.id}">${m.id} — ${esc(m.label)}</option>`),
    '<option value="__custom__">직접 입력 (목록에 없는 모델 ID)…</option>',
  ].join('');

  if (known) els.agentModelSelect.value = currentModel;
  else if (currentModel) els.agentModelSelect.value = '__custom__';
  else els.agentModelSelect.value = list[0]?.id || '__custom__';

  const custom = els.agentModelSelect.value === '__custom__';
  els.agentCustomWrap.hidden = !custom;
  if (custom) els.agentModelInput.value = known ? '' : (currentModel || '');
  paintAgentModelHelp(els, currentAgentModel(els), stateRef?.settings);
}

/** 폼의 현재 담당 모델(select + 커스텀 입력) */
function currentAgentModel(els) {
  const sel = els.agentModelSelect?.value || '';
  if (sel === '__custom__') return (els.agentModelInput?.value || '').trim();
  return sel;
}

/** 특정 프로바이더의 모델 <option> 목록 (+ 현재 커스텀 값 + 직접 입력) */
function modelOptionsForProvider(provider, current = '') {
  const list = MODELS.filter((m) => m.provider === provider);
  const known = list.some((m) => m.id === current);
  const extra = current && !known
    ? `<option value="${esc(current)}" selected>${esc(current)} (커스텀)</option>`
    : '';
  return [
    extra,
    ...list.map((m) => `<option value="${m.id}"${m.id === current ? ' selected' : ''}>${m.id} — ${esc(m.label)}</option>`),
    '<option value="__custom__">직접 입력…</option>',
  ].join('');
}

function toggleRowCustom(row) {
  const sel = row.querySelector('[data-field="model"]');
  const box = row.querySelector('.sa-custom');
  if (!sel || !box) return;
  box.hidden = sel.value !== '__custom__';
  if (!box.hidden) box.querySelector('input')?.focus();
}

/** 설정 모달의 에이전트별 이름·역할·프로바이더·모델 편집 행 */
export function renderSettingsAgents(state) {
  const wrap = h.els.settingsAgentList;
  if (!wrap || !state) return;
  wrap.innerHTML = state.agents.map((a) => {
    const model = a.model || state.settings.model;
    const provider = providerOfModel(model);
    const custom = !MODELS.some((m) => m.id === model);
    return `<div class="sa" data-agent-row="${a.id}">
      <div class="sa-top">
        <span class="sa-ava" style="background:${hexA(a.color, .16)};color:${a.color}">${a.emoji || '🤖'}</span>
        <input class="sa-name" data-field="name" type="text" value="${esc(a.name)}" maxlength="12" aria-label="이름" />
        <input class="sa-role" data-field="role" type="text" value="${esc(a.roleKo || a.role || '')}" maxlength="24" aria-label="역할" />
      </div>
      <div class="sa-bottom">
        <select data-field="provider" aria-label="프로바이더">
          ${PROVIDERS.map((p) => `<option value="${p.id}"${p.id === provider ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}
        </select>
        <select data-field="model" aria-label="모델">${modelOptionsForProvider(provider, model)}</select>
      </div>
      <div class="sa-custom" ${custom ? '' : 'hidden'}>
        <input type="text" list="modelOptions" value="${custom ? esc(model) : ''}" placeholder="정확한 모델 ID" aria-label="커스텀 모델 ID" />
      </div>
      <details class="sa-mission">
        <summary>임무 · 시스템 프롬프트 <span>${a.system ? '수정 가능' : '비어 있음'}</span></summary>
        <textarea data-field="system" rows="4" placeholder="이 에이전트가 어떤 관점으로 답할지 적어주세요. 언제든 바꿀 수 있습니다.">${esc(a.system || '')}</textarea>
      </details>
    </div>`;
  }).join('');

  // 임무를 펼치면 그 칸이 잘리지 않도록 스크롤 영역을 맞춰줍니다.
  wrap.querySelectorAll('.sa-mission').forEach((d) => {
    d.addEventListener('toggle', () => {
      if (!d.open) return;
      setTimeout(() => d.scrollIntoView({ block: 'nearest' }), 30);
    });
  });
}

/** 설정 모달의 에이전트 행 → 저장할 값 (임무=system 포함) */
function readSettingsAgents() {
  const wrap = h.els.settingsAgentList;
  if (!wrap) return [];
  return [...wrap.querySelectorAll('[data-agent-row]')].map((row) => {
    const id = row.dataset.agentRow;
    const name = row.querySelector('[data-field="name"]')?.value.trim() || '';
    const roleKo = row.querySelector('[data-field="role"]')?.value.trim() || '';
    const sel = row.querySelector('[data-field="model"]');
    const custom = row.querySelector('.sa-custom input')?.value.trim() || '';
    const model = sel?.value === '__custom__' ? custom : (sel?.value || '');
    const sysEl = row.querySelector('[data-field="system"]');
    const system = sysEl ? sysEl.value : null;
    return { id, name, roleKo, model, system };
  });
}

/* ------------------------------------------------------------------ */
function bindStatic(els) {
  els.menuBtn.addEventListener('click', () => { els.sidebar.classList.add('open'); els.backdrop.hidden = false; });
  const closeDrawer = () => { els.sidebar.classList.remove('open'); els.backdrop.hidden = true; };
  els.drawerClose.addEventListener('click', closeDrawer);
  els.backdrop.addEventListener('click', closeDrawer);

  els.settingsBtn.addEventListener('click', () => h.onOpenSettings?.());
  els.settingsBtn2.addEventListener('click', () => { closeDrawer(); h.onOpenSettings?.(); });
  els.addAgentBtn.addEventListener('click', () => h.onAddAgentClick?.());

  document.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => closeModal(b.dataset.close)));
  document.querySelectorAll('.modal').forEach((m) => m.addEventListener('mousedown', (e) => { if (e.target === m) m.hidden = true; }));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      document.querySelectorAll('.modal:not([hidden])').forEach((m) => { m.hidden = true; });
      hideMentionMenu();
      closeDrawer();
    }
  });

  els.modePill.addEventListener('click', () => h.onOpenSettings?.());
  els.themeBtn.addEventListener('click', () => h.onThemeToggle?.());
  els.stageToggle.addEventListener('click', () => els.stagePanel.classList.toggle('closed'));
  els.msumBtn.addEventListener('click', () => els.mobileStage.classList.toggle('open'));

  els.input.addEventListener('input', () => { autoGrow(els.input); updateMentionMenu(); });
  els.input.addEventListener('keydown', onInputKeydown);
  els.input.addEventListener('blur', () => setTimeout(hideMentionMenu, 140));
  els.input.addEventListener('click', updateMentionMenu);
  els.sendBtn.addEventListener('click', submit);
  els.stopBtn.addEventListener('click', () => h.onStop?.());

  els.scopeThis.addEventListener('click', () => setScope('this'));
  els.scopeAll.addEventListener('click', () => setScope('all'));
  els.resetUsageBtn.addEventListener('click', () => h.onResetUsage?.());
  els.saveMemoBtn.addEventListener('click', () => h.onSaveMemo?.({ brief: els.memoBrief.value, rules: els.memoRules.value }));
  els.saveChannelBtn.addEventListener('click', () => h.onSaveChannel?.(readChannelForm()));

  els.saveSettingsBtn.addEventListener('click', () => h.onSaveSettings?.(readSettingsForm()));
  els.resetAllBtn.addEventListener('click', () => h.onResetAll?.());

  document.querySelectorAll('[data-reveal]').forEach((b) => b.addEventListener('click', () => {
    const inp = els.keyInputs[b.dataset.reveal];
    if (!inp) return;
    const on = inp.type === 'password';
    inp.type = on ? 'text' : 'password';
    b.textContent = on ? '숨기기' : '보기';
  }));
  document.querySelectorAll('[data-test]').forEach((b) => b.addEventListener('click', () => {
    const pid = b.dataset.test;
    h.onTestKey?.({
      provider: pid,
      apiKey: (els.keyInputs[pid]?.value || '').trim(),
      baseUrl: (els.baseInputs[pid]?.value || '').trim(),
    });
  }));
  PROVIDERS.forEach((p) => {
    els.keyInputs[p.id]?.addEventListener('input', () => paintProviderState(els, p.id));
  });
  els.agentProvider.innerHTML = PROVIDERS.map((p) => `<option value="${p.id}">${p.name}</option>`).join('');
  els.agentProvider.addEventListener('change', () => {
    fillAgentModelSelect(els, els.agentProvider.value, '');
  });
  els.agentModelSelect.addEventListener('change', () => {
    const custom = els.agentModelSelect.value === '__custom__';
    els.agentCustomWrap.hidden = !custom;
    paintAgentModelHelp(els, currentAgentModel(els), stateRef?.settings);
    if (custom) els.agentModelInput.focus();
  });
  els.agentModelInput?.addEventListener('input', () => paintAgentModelHelp(els, currentAgentModel(els), stateRef?.settings));

  // 설정 모달 안의 에이전트별 프로바이더/모델 전환
  els.settingsAgentList?.addEventListener('change', (e) => {
    const row = e.target.closest('[data-agent-row]');
    if (!row) return;
    if (e.target.matches('[data-field="provider"]')) {
      const modelSel = row.querySelector('[data-field="model"]');
      modelSel.innerHTML = modelOptionsForProvider(e.target.value, '');
      toggleRowCustom(row);
    } else if (e.target.matches('[data-field="model"]')) {
      toggleRowCustom(row);
    }
  });
  els.tempInput.addEventListener('input', () => { els.tempValue.textContent = Number(els.tempInput.value).toFixed(1); });
  els.themeSeg.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => h.onThemeToggle?.(b.dataset.theme)));

  els.saveAgentBtn.addEventListener('click', () => h.onSaveAgent?.(readAgentForm()));
  els.deleteAgentBtn.addEventListener('click', () => h.onDeleteAgent?.());

  els.artifactCopyBtn.addEventListener('click', () => h.onCopyArtifact?.(currentNode));
  els.artifactDownloadBtn.addEventListener('click', () => h.onDownloadArtifact?.(currentNode));

  els.messages.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const id = btn.dataset.id;
    if (btn.dataset.act === 'copy') h.onCopy?.('', id);
    if (btn.dataset.act === 'download') h.onDownload?.(id);
  });
  els.artifactGrid.addEventListener('click', (e) => {
    const card = e.target.closest('[data-artifact]');
    if (!card) return;
    const art = findArtifact(card.dataset.artifact);
    if (art) openArtifact(art);
  });
}

/* ------------------------------------------------------------------ */
/* 전체 렌더                                                           */
/* ------------------------------------------------------------------ */
function renderAll(state) {
  stateRef = state;
  agentsRef = state.agents;
  channelRef = state.channels.find((c) => c.id === state.activeChannelId) || state.channels[0];
  renderChannels(state);
  renderTabs(state);
  renderAgents(state);
  renderPresets();
  renderHeader(state);
  renderMessages(state);
  renderStages(channelRef);
  renderMentionBar(state);
  renderComposerHints(state);
  renderMode(state.settings);
  renderArtifacts(state);
  renderAgentStatus(state);
  renderMemo(state);
  renderSuggestions();
  setTheme(state.settings.theme, false);
}

export function renderPresets() {
  const wrap = h.els.presetList;
  wrap.innerHTML = '';
  PRESETS.forEach((p) => {
    const node = el('button', 'preset');
    node.innerHTML = `<span class="preset-ico">${p.emoji}</span><span><span class="preset-t">${esc(p.title)}</span><span class="preset-d">${esc(p.desc)}</span></span>`;
    node.addEventListener('click', () => h.onPreset?.(p));
    wrap.appendChild(node);
  });
}

export function renderTabs(state) {
  const ch = state.channels.find((c) => c.id === state.activeChannelId) || state.channels[0];
  const counts = {
    chat: ch?.messages.length || '',
    workroom: (ch?.artifacts || []).length || '',
    agents: '',
    memo: (ch?.memo?.brief || ch?.memo?.rules) ? '•' : '',
  };
  h.els.tabs.innerHTML = '';
  TABS.forEach((t) => {
    const b = el('button', `tab ${state.view === t.id ? 'on' : ''}`);
    b.setAttribute('role', 'tab');
    b.title = t.hint;
    const badge = counts[t.id];
    b.innerHTML = `<i>${t.icon}</i><span>${t.name}</span>${badge ? `<span class="tab-badge">${badge}</span>` : ''}`;
    b.addEventListener('click', () => h.onTab?.(t.id));
    h.els.tabs.appendChild(b);
  });
}

export function renderChannels(state) {
  const wrap = h.els.channelRow;
  wrap.innerHTML = '';
  state.channels.forEach((c) => {
    const mode = MODE_INFO[c.mode] || MODE_INFO.ops;
    const b = el('button', `ch ${c.id === state.activeChannelId ? 'on' : ''}`);
    b.innerHTML = `${c.emoji} <b>${esc(c.name)}</b> <small>${mode.label}</small>`;
    b.title = mode.desc;
    b.addEventListener('click', () => h.onSelectChannel?.(c.id));
    wrap.appendChild(b);
  });
  const add = el('button', 'ch ch-add', '+ 새 채널');
  add.addEventListener('click', () => openChannelModal());
  wrap.appendChild(add);
}

export function renderAgents(state) {
  const wrap = h.els.agentList;
  wrap.innerHTML = '';
  state.agents.forEach((a) => {
    const node = el('div', 'agent');
    node.innerHTML = `
      <div class="avatar ${a._busy ? 'busy' : ''}" style="background:${hexA(a.color, .16)};border-color:${hexA(a.color, .34)};color:${a.color}">${a.emoji || '🤖'}</div>
      <div class="agent-met">
        <div class="agent-name"><span>${esc(a.name)}</span>${a.id === leadIdOf(state.agents) ? '<span class="tag-captain">Lead</span>' : ''}</div>
        <div class="agent-role">${a._busy ? '<span style="color:var(--warn)">작업 중…</span>' : esc(a.roleKo || a.role || '')}</div>
      </div>
      <button class="agent-edit" aria-label="${esc(a.name)} 수정">
        <svg viewBox="0 0 24 24" fill="none"><path d="M4 20h4l10-10-4-4L4 16v4z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>
      </button>`;
    node.querySelector('.agent-met').addEventListener('click', () => insertMention(a.name));
    node.querySelector('.avatar').addEventListener('click', () => insertMention(a.name));
    node.querySelector('.agent-edit').addEventListener('click', (e) => { e.stopPropagation(); h.onEditAgentClick?.(a.id); });
    wrap.appendChild(node);
  });

  // 상단 참여자 아이콘 — PC 는 전원, 모바일은 앞 4명 + 나머지 인원 배지(넘치면 가로 스크롤).
  const limit = window.matchMedia('(max-width: 880px)').matches ? 4 : 8;
  const shown = state.agents.slice(0, limit);
  const rest = state.agents.length - shown.length;
  h.els.avatarStack.innerHTML = shown
    .map((a) => `<span class="mini" style="background:${hexA(a.color, .18)};color:${a.color}" title="${esc(a.name)} · ${esc(a.roleKo || a.role || '')}">${a.emoji || '🤖'}</span>`)
    .join('') + (rest > 0 ? `<span class="mini more" title="${esc(state.agents.map((a) => a.name).join(', '))}">+${rest}</span>` : '');
  h.els.avatarStack.title = `${state.agents.length}명 참여 · ${state.agents.map((a) => a.name).join(', ')}`;
}

export function renderHeader(state) {
  const ch = state.channels.find((c) => c.id === state.activeChannelId) || state.channels[0];
  if (!ch) return;
  const mode = MODE_INFO[ch.mode] || MODE_INFO.ops;
  h.els.roomTitle.textContent = `${ch.emoji} ${ch.name}`;
  const activeStage = Object.entries(ch.stages || {}).find(([, v]) => v === 'active');
  const stageName = activeStage ? STAGES.find((s) => s.id === activeStage[0])?.name : '';
  h.els.roomSub.textContent = ch._busy
    ? `${state.agents.length}명 참여 · ${stageName || '작업'} 중`
    : `${state.agents.length}명 참여 · ${mode.label}`;
  h.els.liveDot.classList.toggle('busy', !!ch._busy);
}

export function renderMode(settings) {
  const connected = PROVIDERS.filter((p) => hasKey(settings, p.id));
  const demo = settings.demo || !connected.length;
  h.els.modePill.classList.toggle('live', !demo);
  h.els.modeLabel.textContent = demo ? '데모 모드' : settings.model;
  h.els.modePill.title = demo
    ? '설정에서 API 키를 연결하거나 데모 모드를 전환합니다'
    : `${connected.map((p) => p.name).join(' · ')} 연결됨 · 기본 모델 ${settings.model}`;
  const note = document.getElementById('sideFootNote');
  if (note) {
    note.textContent = demo
      ? '데모 모드 · API 키 없이 체험 중'
      : `${connected.map((p) => p.short).join(' · ')} 연결됨 · 기본 ${settings.model}`;
  }
}

function renderSuggestions() {
  const wrap = h.els.suggestRow;
  wrap.innerHTML = '';
  QUICK_CHIPS.forEach((text) => {
    const b = el('button', 'sug', esc(text));
    b.addEventListener('click', () => { h.els.input.value = text; autoGrow(h.els.input); h.els.input.focus(); });
    wrap.appendChild(b);
  });
}

export function renderComposerHints(state) {
  const demo = state.settings.demo || !hasAnyKey(state.settings);
  const model = state.settings.model;
  h.els.hintRight.textContent = demo ? 'DEMO · 실제 API 없이 시뮬레이션' : `${providerById(providerOfModel(model)).short} · ${model}`;
}

/* ---------------- 메시지 ---------------- */
export function renderMessages(state) {
  const ch = state.channels.find((c) => c.id === state.activeChannelId) || state.channels[0];
  if (!ch) return;
  const box = h.els.messages;
  box.innerHTML = '';
  nodeMap.clear();
  currentNode = null;

  if (!ch.messages.length) { box.appendChild(emptyState(ch)); return; }

  const wrap = el('div', 'msg-wrap');
  ch.messages.forEach((m) => wrap.appendChild(buildMessage(m)));
  box.appendChild(wrap);
  scrollBottom();
}

function emptyState(ch) {
  const mode = MODE_INFO[ch.mode] || MODE_INFO.ops;
  const samples = SAMPLE_PROMPTS[ch.mode] || SAMPLE_PROMPTS.ops;
  const box = el('div', 'empty');
  box.innerHTML = `
    <div class="empty-mark">${ch.emoji || '⚡'}</div>
    <h2>${esc(ch.name)}</h2>
    <p>${esc(ch.welcome || mode.desc)}</p>
    <div class="empty-line">
      ${agentsRef.map((a) => `<span class="chip-agent"><i style="background:${a.color}"></i>${esc(a.name)}</span>`).join('')}
    </div>
    <div class="cards">
      ${samples.map((p, i) => `<button class="card-prompt" data-sample="${i}"><b>${p.emoji} ${esc(p.title)}</b><span>${esc(p.desc)}</span></button>`).join('')}
    </div>`;
  box.querySelectorAll('[data-sample]').forEach((btn) => {
    btn.addEventListener('click', () => {
      h.els.input.value = samples[Number(btn.dataset.sample)].prompt;
      autoGrow(h.els.input);
      h.els.input.focus();
    });
  });
  return box;
}

function buildMessage(m) {
  const id = m.id || `m_${Math.random().toString(36).slice(2)}`;
  let node;

  if (m.role === 'user') {
    node = el('div', 'msg user');
    node.innerHTML = `<div class="msg-main"><div class="msg-body">${renderMarkdown(m.text, { agents: agentsRef })}</div></div>`;
  } else if (m.role === 'notice') {
    node = el('div', 'notice', `<svg viewBox="0 0 24 24" fill="none"><path d="M12 8v5m0 3h.01M10.3 3.9L2.7 17a2 2 0 001.7 3h15.2a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0z" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg><span>${esc(m.text)}</span>`);
    node.dataset.id = id;
    nodeMap.set(id, node);
    return node;
  } else {
    const a = agentsRef.find((x) => x.id === m.agentId) || { name: '에이전트', roleKo: '', color: '#8b8b96', emoji: '🤖' };
    const isFinal = m.kind === 'final';
    const isPlan = m.kind === 'plan';
    // 이 메시지가 실제로 호출한 모델 (저장된 값 → 에이전트 배정 → 기본 모델)
    const model = m.model || (a.model || '');
    const provider = model ? providerById(providerOfModel(model)) : null;
    node = el('div', `msg agent ${a.id === leadIdOf(agentsRef) ? 'mgr' : ''} ${isFinal ? 'final' : ''}`);
    node.innerHTML = `
      <div class="msg-avatar ${a.id === leadIdOf(agentsRef) ? 'captain' : ''}" style="background:${hexA(a.color, .16)};border-color:${hexA(a.color, .32)};color:${a.color}">${a.emoji || '🤖'}</div>
      <div class="msg-main">
        <div class="msg-head">
          <span class="msg-name">${esc(a.name)}</span>
          <span class="role-tag" style="color:${a.color}">${esc(a.roleKo || a.role || '')}</span>
          ${model ? `<span class="model-tag" title="${esc(provider ? provider.name : '')}"><i style="background:${provider ? provider.color : '#8b8b96'}"></i>${esc(model)}</span>` : ''}
          ${isFinal ? '<span class="msg-flag">최종 결과물</span>' : ''}
          ${isPlan ? '<span class="msg-flag" style="background:rgba(124,108,255,.16);color:#8e81ff">계획</span>' : ''}
          <span class="msg-time">${time(m.ts)}</span>
        </div>
        <div class="msg-body">${renderMarkdown(m.text || '', { agents: agentsRef })}</div>
        ${isFinal ? actionBar(m) : ''}
      </div>`;
  }
  node.dataset.id = id;
  nodeMap.set(id, node);
  return node;
}

function actionBar(m) {
  return `<div class="msg-actions">
    <button class="act" data-act="copy" data-id="${m.id}"><svg viewBox="0 0 24 24" fill="none"><rect x="9" y="9" width="11" height="11" rx="2.5" stroke="currentColor" stroke-width="1.7"/><path d="M15 5.5A2.5 2.5 0 0012.5 3H6a2.5 2.5 0 00-2.5 2.5V13" stroke="currentColor" stroke-width="1.7"/></svg>복사</button>
    <button class="act" data-act="download" data-id="${m.id}"><svg viewBox="0 0 24 24" fill="none"><path d="M12 4v10m0 0l3.5-3.5M12 14l-3.5-3.5M5 18v1.5h14V18" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>다운로드</button>
  </div>`;
}

export function appendMessage(m, { streaming = false } = {}) {
  const box = h.els.messages;
  box.querySelector('.empty')?.remove();
  let wrap = box.querySelector('.msg-wrap');
  if (!wrap) { wrap = el('div', 'msg-wrap'); box.appendChild(wrap); }
  const node = buildMessage(m);
  wrap.appendChild(node);
  if (streaming) {
    currentNode = node.querySelector('.msg-body');
    currentNode.innerHTML = `<span class="typing"><i></i><i></i><i></i></span><span class="typing-txt">생각 중…</span>`;
  }
  scrollBottom();
  return node;
}

let streamingRaf = 0;
const pendingRender = new Map();

/**
 * 스트리밍 텍스트 반영.
 * RAF 콜백이 "그 시점의 currentNode" 를 읽으면, 응답이 빠를 때(SSE 버스트)
 * 다음 에이전트 말풍선에 이전 텍스트가 들어가는 문제가 생깁니다.
 * 그래서 **노드와 텍스트를 세트로** 모아 두고 한 프레임에 모두 반영합니다.
 */
export function updateStreaming(text) {
  if (!currentNode) return;
  pendingRender.set(currentNode, text);
  if (streamingRaf) return;
  streamingRaf = requestAnimationFrame(() => {
    streamingRaf = 0;
    pendingRender.forEach((t, node) => {
      if (node && node.isConnected) node.innerHTML = renderMarkdown(t, { agents: agentsRef });
    });
    pendingRender.clear();
    scrollBottom();
  });
}

export function endStreaming(m) {
  const node = nodeMap.get(m.id) || currentNode?.closest('.msg');
  if (!node) { currentNode = null; return; }
  const body = node.querySelector('.msg-body');
  if (body) {
    if (!String(m.text || '').trim()) {
      body.innerHTML = '<span style="color:var(--muted)">응답을 받지 못했습니다.</span>';
    } else {
      // 프레임 타이밍과 무관하게 최종 텍스트를 확정합니다.
      body.innerHTML = renderMarkdown(m.text, { agents: agentsRef });
    }
  }
  if (m.kind === 'final') {
    const main = node.querySelector('.msg-main');
    if (main && !main.querySelector('.msg-actions')) main.insertAdjacentHTML('beforeend', actionBar(m));
  }
  currentNode = null;
  scrollBottom();
}

export function errorNotice(text) {
  const box = h.els.messages;
  let wrap = box.querySelector('.msg-wrap');
  if (!wrap) { wrap = el('div', 'msg-wrap'); box.appendChild(wrap); }
  wrap.appendChild(buildMessage({ id: `n_${Date.now()}`, role: 'notice', text }));
  scrollBottom();
}

/* ---------------- 워크플로우 ---------------- */
export function renderStages(ch) {
  if (!ch) return;
  const stages = ch.stages || {};
  const done = STAGES.filter((s) => stages[s.id] === 'done').length;
  const pct = Math.round((done / STAGES.length) * 100);
  const active = STAGES.find((s) => stages[s.id] === 'active');

  h.els.progressBar.style.width = `${pct}%`;
  h.els.stagePct.textContent = `${pct}%`;
  h.els.stageHeadValue.textContent = active ? `${active.name} 진행 중` : (done ? '완료' : '대기 중');

  const html = STAGES.map((s) => {
    const st = stages[s.id] || 'idle';
    const agent = agentsRef.find((a) => a.stage === s.id);
    return `<div class="step ${st}">
      <div class="step-dot">${st === 'done' ? '✓' : ''}</div>
      <div class="step-txt">
        <div class="step-name">${s.name}${st === 'active' && agent ? ` · <span style="color:${agent.color}">${esc(agent.name)}</span>` : ''}</div>
        <div class="step-sub">${st === 'idle' ? esc(s.sub) : (st === 'done' ? '완료' : '작업 중…')}</div>
      </div>
    </div>`;
  }).join('');
  h.els.stageList.innerHTML = html;
  h.els.stageListMobile.innerHTML = html;

  h.els.msumBar.style.width = `${pct}%`;
  h.els.msumValue.textContent = active ? `${active.name} · 진행 중` : (done ? `${STAGES.length}단계 완료` : '대기 중');

  const plan = ch.plan || [];
  if (!plan.length) {
    h.els.planSteps.innerHTML = '<div class="plan-empty">아직 지시가 없습니다.<br />메시지를 보내면 대장이 계획을 세웁니다.</div>';
  } else {
    h.els.planSteps.innerHTML = plan.map((p) => {
      const a = agentsRef.find((x) => x.id === p.agentId) || { name: p.agentId, emoji: '🤖', color: '#8b8b96' };
      const stat = p.status === 'done' ? '완료' : p.status === 'active' ? '진행' : '대기';
      const model = p.model || a.model || stateRef?.settings?.model || '';
      return `<div class="plan-item ${p.status || ''}">
        <span class="pi-ava" style="background:${hexA(a.color, .18)};color:${a.color}">${a.emoji || '🤖'}</span>
        <span><span class="pi-b">${esc(a.name)}</span><br />${esc(p.task || '')}${model ? `<br /><span class="pi-model">${esc(model)}</span>` : ''}</span>
        <span class="pi-status">${stat}</span>
      </div>`;
    }).join('');
  }

  const mode = MODE_INFO[ch.mode] || MODE_INFO.ops;
  h.els.channelMeta.innerHTML = `
    <span class="pm">모드 <b>${mode.label}</b></span>
    <span class="pm">메시지 <b>${ch.messages.length}</b></span>
    <span class="pm">산출물 <b>${(ch.artifacts || []).length}</b></span>
    <span class="pm">호출 <b>${ch.usage?.calls || 0}</b></span>`;
}

/* ---------------- @멘션 바 ---------------- */
export function renderMentionBar(state) {
  const wrap = h.els.mentionBar;
  const busyAgent = state.agents.find((a) => a._busy);
  wrap.innerHTML = `<span class="mb-label">지목</span>
    <button class="mb mb-all" data-name="all">@all</button>
    ${state.agents.map((a) => `<button class="mb" data-name="${esc(a.name)}"><span class="mb-dot" style="background:${a.color}"></span><b>@${esc(a.name)}</b></button>`).join('')}
    <span class="mb-status">${busyAgent ? `${esc(busyAgent.name)} 작업 중…` : '대기 중'}</span>`;
  wrap.querySelectorAll('[data-name]').forEach((b) => {
    b.addEventListener('click', () => {
      if (b.dataset.name === 'all') {
        const ta = h.els.input;
        ta.value = `${ta.value}${ta.value && !/\s$/.test(ta.value) ? ' ' : ''}@all `;
      } else {
        insertMention(b.dataset.name);
      }
      autoGrow(h.els.input);
      h.els.input.focus();
    });
  });
}

/* ---------------- 작업실 ---------------- */
function setScope(scope) {
  artifactScope = scope;
  h.els.scopeThis.classList.toggle('on', scope === 'this');
  h.els.scopeAll.classList.toggle('on', scope === 'all');
  renderArtifacts(stateRef);
}

export function renderArtifacts(state) {
  if (!state) return;
  const grid = h.els.artifactGrid;
  const ch = state.channels.find((c) => c.id === state.activeChannelId);
  const list = [];
  state.channels.forEach((c) => {
    if (artifactScope === 'this' && c.id !== ch?.id) return;
    (c.artifacts || []).forEach((a) => list.push({ ...a, channelName: c.name, channelEmoji: c.emoji }));
  });
  list.sort((a, b) => b.createdAt - a.createdAt);

  if (!list.length) {
    grid.innerHTML = `<div class="ar-empty"><b>아직 산출물이 없습니다.</b><br />${artifactScope === 'this' ? '이 채널에서' : '어떤 채널에서든'} 대장이 최종 결과물을 내면 자동으로 저장됩니다.</div>`;
    return;
  }

  grid.innerHTML = list.map((a) => {
    const ag = state.agents.find((x) => x.id === a.agentId) || { name: '에이전트', emoji: '🤖', color: '#8b8b96' };
    const preview = String(a.text || '')
      .split('\n')
      .filter((l) => !/^\s*\|?[\s:|-]{3,}\|?[\s:|-]*$/.test(l))
      .join('\n')
      .replace(/^#{1,6}\s*최종 결과물\s*/m, '')
      .replace(/[#>*`]/g, '')
      .replace(/\|/g, ' · ')
      .replace(/\n{2,}/g, '\n')
      .trim()
      .slice(0, 240);
    const kindLabel = a.kind === 'code' ? 'CODE' : a.kind === 'plan' ? 'PLAN' : 'DOC';
    return `<button class="artifact" data-artifact="${a.id}">
      <div class="ar-top"><span class="ar-kind ${a.kind}">${kindLabel}</span><span class="ar-time">${new Date(a.createdAt).toLocaleDateString('ko-KR', { month: 'numeric', day: 'numeric' })} ${time(a.createdAt)}</span></div>
      <h3>${esc(a.title)}</h3>
      <div class="ar-prev">${esc(preview)}</div>
      <div class="ar-foot">
        <span class="ar-ava" style="background:${hexA(ag.color, .18)};color:${ag.color}">${ag.emoji}</span>
        <span>${esc(ag.name)}</span><span>·</span><span>${esc(a.channelEmoji || '')} ${esc(a.channelName || '')}</span>
      </div>
    </button>`;
  }).join('');
}

function findArtifact(id) {
  for (const c of stateRef.channels) {
    const a = (c.artifacts || []).find((x) => x.id === id);
    if (a) return { ...a, channelName: c.name, channelEmoji: c.emoji };
  }
  return null;
}

export function openArtifact(art) {
  if (!art) return;
  currentNode = art;
  const ag = agentsRef.find((x) => x.id === art.agentId);
  h.els.artifactTitle.textContent = art.title;
  h.els.artifactMeta.textContent = `${art.channelEmoji || ''} ${art.channelName || ''} · ${ag?.name || '에이전트'} · ${new Date(art.createdAt).toLocaleString('ko-KR')}`;
  h.els.artifactBody.innerHTML = renderMarkdown(art.text, { agents: agentsRef });
  h.els.artifactModal.hidden = false;
}

/** 에이전트 현황 카드의 모델 바로 변경 select */
function modelSwitchOptions(current) {
  const groups = PROVIDERS.map((p) => {
    const opts = MODELS.filter((m) => m.provider === p.id)
      .map((m) => `<option value="${m.id}"${m.id === current ? ' selected' : ''}>${m.id}</option>`)
      .join('');
    return `<optgroup label="${esc(p.name)}">${opts}</optgroup>`;
  }).join('');
  const extra = current && !MODELS.some((m) => m.id === current)
    ? `<option value="${esc(current)}" selected>${esc(current)} (커스텀)</option>`
    : '';
  return `${extra}${groups}<option value="__custom__">직접 입력…</option>`;
}

/* ---------------- 에이전트 현황 ---------------- */
export function renderAgentStatus(state) {
  if (!state) return;
  const ch = state.channels.find((c) => c.id === state.activeChannelId) || state.channels[0];
  const u = ch?.usage || { calls: 0, in: 0, out: 0, byAgent: {} };

  // 에이전트별 실제 모델(사용 기록에 남은 모델 → 배정 모델 → 기본 모델)
  const rows = state.agents.map((a) => {
    const au = u.byAgent?.[a.id] || { calls: 0, in: 0, out: 0 };
    const model = au.model || a.model || state.settings.model;
    const price = priceOf(model);
    const cost = (au.in / 1e6) * price.in + (au.out / 1e6) * price.out;
    return { a, au, model, price, cost, provider: providerById(providerOfModel(model)) };
  });
  const totalCost = rows.reduce((s, r) => s + r.cost, 0);
  const modelsUsed = [...new Set(rows.map((r) => r.model))];

  h.els.usageSub.textContent = `${ch?.emoji || ''} ${ch?.name || ''} 채널 · 모델별 단가 적용 (${modelsUsed.length}개 모델)`;
  h.els.usageStrip.innerHTML = `
    <div class="us"><div class="us-k">호출</div><div class="us-v">${u.calls || 0}</div><div class="us-s">LLM 요청 수</div></div>
    <div class="us"><div class="us-k">입력 토큰</div><div class="us-v">${nfmt(u.in)}</div><div class="us-s">프롬프트 + 맥락</div></div>
    <div class="us"><div class="us-k">출력 토큰</div><div class="us-v">${nfmt(u.out)}</div><div class="us-s">에이전트 답변</div></div>
    <div class="us"><div class="us-k">추정 비용</div><div class="us-v">${usd(totalCost)}</div><div class="us-s">모델별 합산</div></div>`;

  const totalCalls = Math.max(1, u.calls || 1);
  h.els.agentCards.innerHTML = rows.map(({ a, au, model, cost, provider }) => {
    const msgs = (ch?.messages || []).filter((m) => m.agentId === a.id && m.text);
    const mentions = (ch?.messages || []).filter((m) => m.role === 'agent' && m.agentId !== a.id && String(m.text).includes(`@${a.name}`)).length;
    const last = msgs.length ? Math.max(...msgs.map((m) => m.ts || 0)) : 0;
    const share = Math.round((au.calls / totalCalls) * 100);
    return `<div class="agc ${a._busy ? 'working' : ''}">
      <div class="agc-top">
        <span class="agc-ava" style="background:${hexA(a.color, .16)};color:${a.color}">${a.emoji || '🤖'}</span>
        <span><span class="agc-name">${esc(a.name)}${a.id === leadIdOf(state.agents) ? '<span class="tag-captain">Lead</span>' : ''}</span><span class="agc-role">${esc(a.roleKo || a.role)}</span></span>
        <span class="agc-state ${a._busy ? 'working' : ''}">${a._busy ? '작업 중' : '대기'}</span>
      </div>
      <div class="agc-model" title="모델을 바로 바꿀 수 있습니다">
        <i style="background:${provider.color}"></i>
        <select data-switch="${a.id}" data-current="${esc(model)}" aria-label="${esc(a.name)} 담당 모델">${modelSwitchOptions(model)}</select>
        <span class="agc-prov">${esc(provider.short)}</span>
      </div>
      <div class="agc-stats">
        <div class="agc-stat"><b>${au.calls || 0}</b><span>호출</span></div>
        <div class="agc-stat"><b>${msgs.length}</b><span>답변</span></div>
        <div class="agc-stat"><b>${mentions}</b><span>받은 @</span></div>
      </div>
      <div class="agc-bar"><i style="width:${share}%"></i></div>
      <div class="agc-foot">
        <span>토큰 ${nfmt(au.in)} / ${nfmt(au.out)}</span>
        <span>${last ? time(last) : '—'}</span>
      </div>
      <div class="agc-foot">
        <span>추정 ${usd(cost)}</span>
        <span class="agc-foot-acts">
          <button class="btn-ghost xs" data-editagent="${a.id}">모델 변경</button>
          <button class="btn-ghost xs" data-mention="${esc(a.name)}">지목하기</button>
        </span>
      </div>
    </div>`;
  }).join('');

  h.els.agentCards.querySelectorAll('[data-mention]').forEach((b) => {
    b.addEventListener('click', () => { h.onGoChat?.(); insertMention(b.dataset.mention); });
  });
  h.els.agentCards.querySelectorAll('[data-editagent]').forEach((b) => {
    b.addEventListener('click', () => h.onEditAgentClick?.(b.dataset.editagent));
  });
  h.els.agentCards.querySelectorAll('[data-switch]').forEach((sel) => {
    sel.addEventListener('change', () => {
      if (sel.value === '__custom__') {
        sel.value = sel.dataset.current;
        h.onEditAgentClick?.(sel.dataset.switch);
        return;
      }
      h.onQuickModel?.(sel.dataset.switch, sel.value);
    });
  });
}

/* ---------------- 공유 메모 ---------------- */
export function renderMemo(state) {
  if (!state) return;
  const ch = state.channels.find((c) => c.id === state.activeChannelId) || state.channels[0];
  if (!ch) return;
  h.els.memoBrief.value = ch.memo?.brief || '';
  h.els.memoRules.value = ch.memo?.rules || '';
  h.els.memoSub.textContent = `${ch.emoji} ${ch.name} · 이 채널의 모든 에이전트가 답변 전에 참고합니다.`;
}

/* ---------------- 탭 ---------------- */
export function setView(id) {
  const map = { chat: h.els.viewChat, workroom: h.els.viewWorkroom, agents: h.els.viewAgents, memo: h.els.viewMemo };
  Object.entries(map).forEach(([k, node]) => { node.hidden = k !== id; });
  h.els.tabs.querySelectorAll('.tab').forEach((b, i) => b.classList.toggle('on', TABS[i].id === id));
  h.els.composer && (h.els.composer.style.display = id === 'chat' ? '' : 'none');
  if (id === 'chat') scrollBottom();
}

/* ---------------- 상태 ---------------- */
export function setBusy(busy) {
  h.els.sendBtn.hidden = !!busy;
  h.els.stopBtn.hidden = !busy;
  h.els.input.placeholder = busy ? '에이전트들이 작업 중입니다…' : '무엇을 함께 만들까요?';
}

export function setTheme(theme, persist = true) {
  document.documentElement.dataset.theme = theme === 'light' ? 'light' : 'dark';
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme === 'light' ? '#f5f5f8' : '#08080b');
  h.els.themeSeg.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.theme === theme));
  if (persist) h.onThemeChange?.(theme);
}

/* ------------------------------------------------------------------ */
/* 입력                                                                */
/* ------------------------------------------------------------------ */
function autoGrow(ta) { ta.style.height = 'auto'; ta.style.height = `${Math.min(ta.scrollHeight, 170)}px`; }
function submit() { const t = h.els.input.value.trim(); if (t) h.onSend?.(t); }

function onInputKeydown(e) {
  if (mentionState) {
    if (e.key === 'ArrowDown') { e.preventDefault(); mentionState.index = (mentionState.index + 1) % mentionState.list.length; paintMention(); return; }
    if (e.key === 'ArrowUp') { e.preventDefault(); mentionState.index = (mentionState.index - 1 + mentionState.list.length) % mentionState.list.length; paintMention(); return; }
    if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); applyMention(mentionState.list[mentionState.index]); return; }
  }
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit(); }
}

function updateMentionMenu() {
  const ta = h.els.input;
  const caret = ta.selectionStart ?? ta.value.length;
  const m = ta.value.slice(0, caret).match(/@([0-9A-Za-z가-힣_]*)$/);
  if (!m) { hideMentionMenu(); return; }
  const q = m[1];
  const list = agentsRef.filter((a) => (q ? a.name.includes(q) : true)).slice(0, 5);
  if (!list.length) { hideMentionMenu(); return; }
  mentionState = { start: caret - m[0].length, end: caret, list, index: 0 };
  paintMention();
}

function paintMention() {
  let menu = document.getElementById('mentionMenu');
  if (!menu) {
    menu = el('div', 'mention-menu');
    menu.id = 'mentionMenu';
    h.els.inputShell.parentElement.appendChild(menu);
    menu.addEventListener('mousedown', (e) => {
      const item = e.target.closest('[data-mi]');
      if (!item) return;
      e.preventDefault();
      applyMention(mentionState?.list[Number(item.dataset.mi)]);
    });
  }
  menu.innerHTML = mentionState.list.map((a, i) => `
    <div class="mi ${i === mentionState.index ? 'on' : ''}" data-mi="${i}">
      <span class="mi-a" style="background:${hexA(a.color, .18)};color:${a.color}">${a.emoji || '🤖'}</span>
      <span class="mi-n">${esc(a.name)}</span><span class="mi-r">${esc(a.roleKo || '')}</span>
    </div>`).join('');
  menu.hidden = false;
}

function hideMentionMenu() {
  mentionState = null;
  const menu = document.getElementById('mentionMenu');
  if (menu) menu.hidden = true;
}

function applyMention(agent) {
  if (!agent || !mentionState) return;
  const ta = h.els.input;
  const before = ta.value.slice(0, mentionState.start);
  const after = ta.value.slice(mentionState.end);
  ta.value = `${before}@${agent.name} ${after}`.replace(/\s+$/, ' ');
  const pos = before.length + agent.name.length + 2;
  ta.setSelectionRange(pos, pos);
  ta.focus();
  hideMentionMenu();
  autoGrow(ta);
}

export function insertMention(name) {
  const ta = h.els.input;
  const pos = ta.selectionStart ?? ta.value.length;
  const before = ta.value.slice(0, pos);
  const after = ta.value.slice(pos);
  const pad = before && !/\s$/.test(before) ? ' ' : '';
  ta.value = `${before}${pad}@${name} ${after}`;
  const np = before.length + pad.length + name.length + 2;
  ta.setSelectionRange(np, np);
  ta.focus();
  autoGrow(ta);
  if (window.matchMedia('(max-width:880px)').matches) {
    h.els.sidebar.classList.remove('open');
    h.els.backdrop.hidden = true;
  }
}

export const setDraft = (t) => { h.els.input.value = t || ''; autoGrow(h.els.input); h.els.input.focus(); };
export const clearDraft = () => { h.els.input.value = ''; autoGrow(h.els.input); };
export const focusInput = () => h.els.input.focus();
export const scrollBottom = () => { h.els.messages.scrollTop = h.els.messages.scrollHeight; };

/* ------------------------------------------------------------------ */
/* 모달                                                                */
/* ------------------------------------------------------------------ */
function openModal(id) { document.getElementById(id).hidden = false; }
function closeModal(id) { document.getElementById(id).hidden = true; }

export function openSettings(settings) {
  PROVIDERS.forEach((p) => {
    const cfg = settings.providers?.[p.id] || {};
    const key = h.els.keyInputs[p.id];
    const base = h.els.baseInputs[p.id];
    if (key) { key.value = cfg.apiKey || ''; key.type = 'password'; }
    if (base) base.value = cfg.baseUrl || DEFAULT_SETTINGS.providers[p.id].baseUrl;
    const reveal = document.querySelector(`[data-reveal="${p.id}"]`);
    if (reveal) reveal.textContent = '보기';
    paintProviderState(h.els, p.id);
    paintTestResult(h.els, p.id, '', '');
  });
  h.els.modelInput.value = settings.model || DEFAULT_SETTINGS.model;
  renderSettingsAgents(stateRef);
  h.els.demoToggle.checked = !!settings.demo;
  h.els.tempInput.value = settings.temperature ?? 0.8;
  h.els.tempValue.textContent = Number(settings.temperature ?? 0.8).toFixed(1);
  h.els.themeSeg.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.theme === (settings.theme || 'dark')));
  openModal('settingsModal');
}

function readSettingsForm() {
  const theme = h.els.themeSeg.querySelector('button.on')?.dataset.theme || 'dark';
  const providers = {};
  PROVIDERS.forEach((p) => {
    providers[p.id] = {
      apiKey: (h.els.keyInputs[p.id]?.value || '').trim(),
      baseUrl: (h.els.baseInputs[p.id]?.value || '').trim() || DEFAULT_SETTINGS.providers[p.id].baseUrl,
    };
  });
  return {
    providers,
    model: h.els.modelInput.value.trim() || DEFAULT_SETTINGS.model,
    demo: h.els.demoToggle.checked,
    temperature: Number(h.els.tempInput.value),
    theme,
    agents: readSettingsAgents(),
  };
}

export function openAgentModal(agent) {
  const isEdit = !!agent;
  h.els.agentModalTitle.textContent = isEdit ? '에이전트 수정' : '새 에이전트';
  h.els.agentEmoji.value = agent?.emoji || '🤖';
  h.els.agentName.value = agent?.name || '';
  h.els.agentRole.value = agent?.role || '';
  h.els.agentColor.value = agent?.color || '#6ee7f9';
  h.els.agentStage.innerHTML = STAGES.map((s) => `<option value="${s.id}">${s.name}</option>`).join('');
  h.els.agentStage.value = agent?.stage || 'create';
  h.els.agentSystem.value = agent?.system || '';
  // 새 에이전트는 설정의 기본 모델을 미리 골라 둡니다(불필요한 과금 방지).
  const initialModel = agent?.model || stateRef?.settings?.model || DEFAULT_SETTINGS.model;
  h.els.agentProvider.value = providerOfModel(initialModel);
  fillAgentModelSelect(h.els, h.els.agentProvider.value, initialModel);
  h.els.deleteAgentBtn.hidden = !isEdit || agent?.id === leadIdOf(agentsRef);
  h.els.agentModal.dataset.editing = agent?.id || '';
  openModal('agentModal');
  setTimeout(() => h.els.agentName.focus(), 60);
}

export const closeAgentModal = () => closeModal('agentModal');

function readAgentForm() {
  return {
    id: h.els.agentModal.dataset.editing || '',
    emoji: h.els.agentEmoji.value.trim() || '🤖',
    name: h.els.agentName.value.trim(),
    role: h.els.agentRole.value.trim() || 'Agent',
    roleKo: h.els.agentRole.value.trim() || '전문 에이전트',
    color: h.els.agentColor.value,
    stage: h.els.agentStage.value || 'create',
    system: h.els.agentSystem.value.trim(),
    model: currentAgentModel(h.els),
  };
}

export function openChannelModal() {
  h.els.channelName.value = '';
  h.els.channelEmoji.value = '💬';
  h.els.channelMode.value = 'ops';
  openModal('channelModal');
  setTimeout(() => h.els.channelName.focus(), 60);
}

function readChannelForm() {
  return {
    emoji: h.els.channelEmoji.value.trim() || '💬',
    name: h.els.channelName.value.trim(),
    mode: h.els.channelMode.value,
  };
}

function paintTestResult(els, pid, text, ok) {
  const node = els.testLabels?.[pid];
  if (!node) return;
  node.textContent = text;
  node.className = `test-result ${ok === true ? 'ok' : ok === false ? 'err' : ''}`.trim();
}

/** 특정 프로바이더의 연결 테스트 결과 표시 */
export function setProviderResult(pid, text, ok) { paintTestResult(h.els, pid, text, ok); }

export function confirmDelete(name) {
  return window.confirm(`'${name}' 에이전트를 삭제할까요?\n대화 기록은 그대로 남습니다.`);
}

/* ---------------- 토스트 ---------------- */
let toastTimer = null;
export function toast(text) {
  const t = h.els.toast;
  t.hidden = false;
  t.textContent = text;
  requestAnimationFrame(() => t.classList.add('show'));
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.classList.remove('show'); setTimeout(() => { t.hidden = true; }, 240); }, 1700);
}
