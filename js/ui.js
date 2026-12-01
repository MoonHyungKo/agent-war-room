/**
 * ui.js — 화면 렌더러 (v4).
 *
 *  - 사이드바: 채널 목록(실행 중 표시·산출물 수) + 팀(상태·지목·편집) + 연결 상태
 *  - 상단: 채널 제목·모드 + 보기 전환(대화·산출물·팀 현황·브리프) + 채널 메뉴 + 실행 현황 토글
 *  - 대화: 병렬 스트리밍 말풍선(메시지 id 단위), 스마트 스크롤(읽는 중이면 끌어내리지 않음),
 *          최종 결과물 카드(복사·다운로드·산출물 보기·다시 실행 + 실행 통계)
 *  - 실행 현황: 단계 파이프라인 · 담당 배분(상태·소요·토큰) · 이번 실행 통계 · 채널 메타
 *  - 모달: 설정(연결·팀 구성·일반 탭) · 에이전트 · 채널 · 산출물 · 확인 · 명령 팔레트
 *
 * 엔진은 모릅니다. app.js 가 넘겨주는 상태만 그립니다.
 */

import { renderMarkdown, safeColor } from './markdown.js';
import {
  STAGES, TABS, SAMPLE_PROMPTS, PRESETS, MODELS, MODE_INFO, priceOf,
  PROVIDERS, DEFAULT_SETTINGS, providerById, providerOfModel, hasKey, hasAnyKey, modelMeta,
  leadOf, DEMO_SPEEDS, APP_VERSION, ATTACH_LIMITS,
} from './config.js';

let H = {};
let S = null; // 상태 참조
let els = {};
let artifactScope = 'this';
let artifactQuery = '';
let currentArtifact = null;
let stick = true;
let memoDirty = false;
let previewTheme = null;
let lastFocus = null;
let attachCount = 0;
const nodeMap = new Map(); // msgId → .msg 노드
const pending = new Map(); // msgId → msg (RAF 렌더 대기)
let raf = 0;

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const icon = (name) => `<svg aria-hidden="true"><use href="#i-${name}"/></svg>`;
const time = (ts) => new Date(ts || Date.now()).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false });
const nfmt = (n) => {
  const v = Number(n) || 0;
  if (v >= 1e6) return `${(v / 1e6).toFixed(1)}M`;
  if (v >= 1000) return `${(v / 1000).toFixed(v >= 10000 ? 0 : 1)}k`;
  return String(v);
};
const usd = (v) => (v >= 0.01 || v === 0 ? `$${(v || 0).toFixed(2)}` : `$${v.toFixed(4)}`);
const dur = (ms) => {
  const s = (Number(ms) || 0) / 1000;
  if (s < 60) return `${s.toFixed(1)}s`;
  return `${Math.floor(s / 60)}m ${String(Math.round(s % 60)).padStart(2, '0')}s`;
};
const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
const mq = (q) => window.matchMedia(q).matches;
const activeChannel = () => S?.channels.find((c) => c.id === S.activeChannelId) || S?.channels[0];
const agentById = (id) => S?.agents.find((a) => a.id === id);
const leadId = () => leadOf(S?.agents || [])?.id || null;
const FALLBACK_AGENT = { name: '에이전트', roleKo: '', color: '#8b8b96', emoji: '🤖' };

function avatar(a, cls = '', { status = false, busy = false } = {}) {
  const ag = a || FALLBACK_AGENT;
  return `<span class="avatar ${cls}${busy ? ' busy' : ''}" style="--c:${safeColor(ag.color)}" aria-hidden="true">${esc(ag.emoji || '🤖')}${status ? '<i class="st"></i>' : ''}</span>`;
}

/* ================================================================== */
/* INIT                                                                */
/* ================================================================== */
export function initUI(handlers) {
  H = handlers;
  const ids = [
    'app', 'sidebar', 'backdrop', 'drawerClose', 'menuBtn', 'paletteBtn', 'paletteKbd', 'channelList', 'addChannelBtn',
    'agentList', 'addAgentBtn', 'addAgentBtn2', 'teamCount', 'connCard', 'connDot', 'connTitle', 'connSub', 'settingsBtn',
    'roomEmoji', 'roomTitle', 'modeBadge', 'roomSub', 'liveDot', 'tabs', 'themeBtn', 'moreBtn', 'inspectorBtn',
    'runbar', 'runbarState', 'runbarFill', 'runbarPct',
    'viewChat', 'viewWorkroom', 'viewAgents', 'viewMemo', 'messages', 'jumpBtn', 'composer', 'inputShell', 'promptInput',
    'mentionBtn', 'modeHint', 'hintRight', 'sendBtn', 'stopBtn', 'kbdMod',
    'workroomSub', 'artifactSearch', 'scopeSeg', 'artifactGrid',
    'usageSub', 'resetUsageBtn', 'usageStrip', 'agentCards',
    'memoSub', 'memoState', 'saveMemoBtn', 'memoBrief', 'memoRules', 'briefCount', 'rulesCount',
    'inspector', 'inspectorClose', 'runState', 'stageHeadValue', 'stageList', 'progressBar', 'runClock', 'stagePct',
    'planFlow', 'planSteps', 'runStats', 'channelMeta',
    'moreMenu', 'mentionMenu',
    'settingsModal', 'settingsTabs', 'demoToggle', 'providerList', 'settingsAgentList', 'modelInput', 'modelOptions',
    'tempInput', 'tempValue', 'speedInput', 'themeSeg', 'backupKeys', 'exportBtn', 'importBtn', 'importFile', 'resetAllBtn',
    'saveSettingsBtn', 'settingsVersion',
    'agentModal', 'agentModalTitle', 'agentModalSub', 'agentPreview', 'agentEmoji', 'agentName', 'agentRole', 'agentColor',
    'agentStage', 'agentProvider', 'agentModelSelect', 'agentCustomWrap', 'agentModelInput', 'agentModelHelp', 'agentSystem',
    'saveAgentBtn', 'deleteAgentBtn',
    'channelModal', 'channelTitle', 'channelEmoji', 'channelName', 'channelMode', 'saveChannelBtn',
    'artifactModal', 'artifactKind', 'artifactTitle', 'artifactMeta', 'artifactBody', 'artifactCopyBtn', 'artifactDownloadBtn', 'artifactDeleteBtn',
    'confirmModal', 'confirmTitle', 'confirmBody', 'confirmOk', 'confirmCancel',
    'paletteModal', 'paletteInput', 'paletteList', 'toasts',
    'attachBtn', 'attachFile', 'attachRow', 'dropHint', 'srLive', 'keyStorageSeg', 'proxyUrl', 'proxyToken', 'proxyApply',
    'reviewToggle', 'memoryCard', 'memoryMeta', 'memoryClear', 'memoryBody',
  ];
  els = {};
  ids.forEach((id) => { els[id] = document.getElementById(id); });
  els.keyInputs = {};
  els.baseInputs = {};

  const mod = isMac ? '⌘' : 'Ctrl';
  els.paletteKbd.textContent = `${mod} K`;
  els.kbdMod.textContent = mod;
  els.settingsVersion.textContent = `Agent War Room v${APP_VERSION}`;

  fillModelOptions();
  buildProviderCards();
  els.speedInput.innerHTML = DEMO_SPEEDS.map((s) => `<option value="${s.value}">${esc(s.label)} (${s.value}×)</option>`).join('');
  els.agentProvider.innerHTML = PROVIDERS.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('');
  els.agentStage.innerHTML = STAGES.map((s) => `<option value="${s.id}">${esc(s.name)} — ${esc(s.sub)}</option>`).join('');
  bindStatic();

  return {
    els,
    renderAll, renderChannels, renderAgents, renderHeader, renderTabs, renderConn, renderMessages,
    renderInspector, renderClock, renderArtifacts, renderAgentStatus, renderMemo,
    setView, setBusy, appendMessage, updateStreaming, endStreaming, refreshMessage, removeMessage,
    toast, confirm: confirmDialog, openSettings, closeModal, openAgentModal, openChannelModal, openArtifact,
    focusInput, setDraft, clearDraft, insertMention, setProviderResult, setTheme, openPalette,
    toggleInspector, scrollBottom, renderAttachments, announce, fillModelOptions,
  };
}

/* ================================================================== */
/* STATIC BINDINGS                                                     */
/* ================================================================== */
function bindStatic() {
  // drawer
  els.menuBtn.addEventListener('click', openDrawer);
  els.drawerClose.addEventListener('click', closeDrawer);
  els.backdrop.addEventListener('click', () => { closeDrawer(); if (mq('(max-width:1280px)')) toggleInspector(false); });

  els.paletteBtn.addEventListener('click', () => { closeDrawer(); openPalette(); });
  els.addChannelBtn.addEventListener('click', () => { closeDrawer(); openChannelModal(); });
  els.addAgentBtn.addEventListener('click', () => { closeDrawer(); H.onAddAgentClick?.(); });
  els.addAgentBtn2.addEventListener('click', () => H.onAddAgentClick?.());
  els.connCard.addEventListener('click', () => { closeDrawer(); H.onOpenSettings?.('conn'); });
  els.settingsBtn.addEventListener('click', () => { closeDrawer(); H.onOpenSettings?.(); });

  els.themeBtn.addEventListener('click', () => H.onThemeToggle?.());
  els.inspectorBtn.addEventListener('click', () => toggleInspector());
  els.inspectorClose.addEventListener('click', () => toggleInspector(false));
  els.runbar.addEventListener('click', () => toggleInspector(true));
  els.moreBtn.addEventListener('click', (e) => { e.stopPropagation(); toggleMenu(els.moreMenu, els.moreBtn); });
  els.moreMenu.addEventListener('keydown', (e) => {
    const items = [...els.moreMenu.querySelectorAll('button')];
    const i = items.indexOf(document.activeElement);
    let to = null;
    if (e.key === 'ArrowDown') to = items[(i + 1) % items.length];
    if (e.key === 'ArrowUp') to = items[(i - 1 + items.length) % items.length];
    if (e.key === 'Home') to = items[0];
    if (e.key === 'End') to = items[items.length - 1];
    if (to) { e.preventDefault(); to.focus(); }
  });
  els.moreMenu.addEventListener('click', (e) => {
    const b = e.target.closest('[data-menu]');
    if (!b) return;
    hideMenu(els.moreMenu);
    const act = b.dataset.menu;
    if (act === 'export') H.onExportChannel?.();
    if (act === 'edit') openChannelModal(activeChannel());
    if (act === 'clear') H.onClearChannel?.();
    if (act === 'delete') H.onDeleteChannel?.();
  });

  // channel list & team list (delegation)
  els.channelList.addEventListener('click', (e) => {
    const b = e.target.closest('[data-ch]');
    if (!b) return;
    H.onSelectChannel?.(b.dataset.ch);
    closeDrawer();
  });
  els.agentList.addEventListener('click', (e) => {
    const edit = e.target.closest('[data-edit]');
    if (edit) { e.stopPropagation(); closeDrawer(); H.onEditAgentClick?.(edit.dataset.edit); return; }
    const pick = e.target.closest('[data-pick]');
    if (pick) { const a = agentById(pick.dataset.pick); if (a) { H.onTab?.('chat'); insertMention(a.name); closeDrawer(); } }
  });

  // tabs
  els.tabs.addEventListener('click', (e) => { const t = e.target.closest('[data-tab]'); if (t) H.onTab?.(t.dataset.tab); });
  els.tabs.addEventListener('keydown', (e) => {
    if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    const idx = TABS.findIndex((t) => t.id === S.view);
    const next = TABS[(idx + (e.key === 'ArrowRight' ? 1 : -1) + TABS.length) % TABS.length];
    H.onTab?.(next.id);
    els.tabs.querySelector(`[data-tab="${next.id}"]`)?.focus();
  });

  // composer
  els.promptInput.addEventListener('input', () => { autoGrow(); updateMentionFromCaret(); paintSend(); });
  els.promptInput.addEventListener('keydown', onInputKeydown);
  els.promptInput.addEventListener('click', updateMentionFromCaret);
  // 포커스가 정말 입력창을 떠났을 때만 닫습니다(지연된 blur 타이머가 새로 연 메뉴를 닫지 않도록).
  els.promptInput.addEventListener('blur', () => setTimeout(() => {
    if (mention?.source === 'caret' && document.activeElement !== els.promptInput) hideMention();
  }, 150));
  els.sendBtn.addEventListener('click', submit);
  els.attachBtn.addEventListener('click', () => els.attachFile.click());
  els.attachFile.addEventListener('change', () => {
    const files = [...(els.attachFile.files || [])];
    els.attachFile.value = '';
    if (files.length) H.onAttach?.(files);
  });
  els.attachRow.addEventListener('click', (e) => {
    const x = e.target.closest('[data-unattach]');
    if (x) H.onRemoveAttach?.(Number(x.dataset.unattach));
  });
  let dragDepth = 0;
  const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
  els.composer.addEventListener('dragenter', (e) => { if (!hasFiles(e)) return; e.preventDefault(); dragDepth += 1; els.dropHint.hidden = false; els.inputShell.classList.add('dragging'); });
  els.composer.addEventListener('dragover', (e) => { if (hasFiles(e)) e.preventDefault(); });
  els.composer.addEventListener('dragleave', () => { dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) { els.dropHint.hidden = true; els.inputShell.classList.remove('dragging'); } });
  els.composer.addEventListener('drop', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    dragDepth = 0;
    els.dropHint.hidden = true;
    els.inputShell.classList.remove('dragging');
    H.onAttach?.([...e.dataTransfer.files]);
  });
  els.promptInput.addEventListener('paste', (e) => {
    const files = [...(e.clipboardData?.files || [])];
    if (files.length) { e.preventDefault(); H.onAttach?.(files); }
  });
  els.stopBtn.addEventListener('click', () => H.onStop?.());
  els.mentionBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (mention?.source === 'button') { hideMention(); return; }
    openMention('button');
  });
  els.mentionMenu.addEventListener('mousedown', (e) => {
    const item = e.target.closest('[data-mi]');
    if (!item) return;
    e.preventDefault();
    applyMention(Number(item.dataset.mi));
  });

  // messages
  els.messages.addEventListener('scroll', onMessagesScroll, { passive: true });
  els.jumpBtn.addEventListener('click', () => scrollBottom(true, true));
  els.messages.addEventListener('click', (e) => {
    const copyCode = e.target.closest('[data-code-copy]');
    if (copyCode) {
      const code = copyCode.closest('.code')?.querySelector('pre code')?.textContent || '';
      H.onCopy?.(code);
      return;
    }
    const sample = e.target.closest('[data-sample]');
    if (sample) { setDraft(sample.dataset.prompt); return; }
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const id = btn.dataset.id;
    const act = btn.dataset.act;
    if (act === 'copy') H.onCopy?.('', id);
    if (act === 'download') H.onDownload?.(id);
    if (act === 'open') H.onOpenArtifactById?.(btn.dataset.art);
    if (act === 'rerun') H.onRerun?.();
    if (act === 'settings') H.onOpenSettings?.('conn');
    if (act === 'reply') insertMention(btn.dataset.name);
  });

  // workroom
  els.artifactSearch.addEventListener('input', () => { artifactQuery = els.artifactSearch.value.trim().toLowerCase(); renderArtifacts(S); });
  els.scopeSeg.addEventListener('click', (e) => {
    const b = e.target.closest('[data-scope]');
    if (!b) return;
    artifactScope = b.dataset.scope;
    els.scopeSeg.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
    renderArtifacts(S);
  });
  els.artifactGrid.addEventListener('click', (e) => {
    const card = e.target.closest('[data-artifact]');
    if (card) H.onOpenArtifactById?.(card.dataset.artifact);
  });

  // team status
  els.resetUsageBtn.addEventListener('click', () => H.onResetUsage?.());
  els.agentCards.addEventListener('click', (e) => {
    const ed = e.target.closest('[data-editagent]');
    if (ed) { H.onEditAgentClick?.(ed.dataset.editagent); return; }
    const m = e.target.closest('[data-mention]');
    if (m) { H.onTab?.('chat'); insertMention(m.dataset.mention); }
  });
  els.agentCards.addEventListener('change', (e) => {
    const sel = e.target.closest('[data-switch]');
    if (!sel) return;
    if (sel.value === '__custom__') { sel.value = sel.dataset.current; H.onEditAgentClick?.(sel.dataset.switch); return; }
    H.onQuickModel?.(sel.dataset.switch, sel.value);
  });

  // memo
  const memoInput = () => { memoDirty = true; paintMemoState(); };
  els.memoBrief.addEventListener('input', memoInput);
  els.memoRules.addEventListener('input', memoInput);
  els.saveMemoBtn.addEventListener('click', saveMemo);
  els.memoryClear.addEventListener('click', () => H.onClearMemory?.());

  // modals (generic)
  document.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => closeModal(b.dataset.close)));
  document.querySelectorAll('.modal').forEach((m) => m.addEventListener('mousedown', (e) => { if (e.target === m) closeModal(m.id); }));

  // settings
  els.settingsTabs.addEventListener('click', (e) => { const b = e.target.closest('[data-stab]'); if (b) setSettingsTab(b.dataset.stab); });
  els.saveSettingsBtn.addEventListener('click', () => H.onSaveSettings?.(readSettingsForm()));
  els.resetAllBtn.addEventListener('click', () => H.onResetAll?.());
  els.exportBtn.addEventListener('click', () => H.onExportBackup?.(els.backupKeys.checked));
  els.importBtn.addEventListener('click', () => els.importFile.click());
  els.importFile.addEventListener('change', async () => {
    const f = els.importFile.files?.[0];
    if (!f) return;
    const text = await f.text();
    els.importFile.value = '';
    H.onImportBackup?.(text);
  });
  els.tempInput.addEventListener('input', () => { els.tempValue.textContent = Number(els.tempInput.value).toFixed(1); });
  els.keyStorageSeg.addEventListener('click', (e) => {
    const b = e.target.closest('[data-keystore]');
    if (b) setRadio(els.keyStorageSeg, b);
  });
  els.proxyApply.addEventListener('click', () => {
    const url = els.proxyUrl.value.trim().replace(/\/+$/, '');
    const token = els.proxyToken.value.trim();
    if (!/^https?:\/\//.test(url)) { toast('프록시 주소는 https:// 로 시작해야 합니다', 'err'); return; }
    if (!token) { toast('접근 토큰을 입력하세요', 'err'); return; }
    PROVIDERS.forEach((p) => {
      els.baseInputs[p.id].value = `${url}/${p.id}`;
      els.keyInputs[p.id].value = token;
      paintProviderState(p.id);
      setProviderResult(p.id, '프록시 적용됨 — 연결 테스트로 확인하세요', null);
    });
    els.providerList.querySelectorAll('.prov-adv').forEach((d) => { d.open = true; });
    toast('프록시를 적용했습니다 · 저장을 눌러 확정하세요', 'info');
  });
  // 라디오 그룹 방향키 이동(모드 선택·키 보관·테마)
  document.addEventListener('keydown', (e) => {
    const group = e.target.closest?.('[role="radiogroup"]');
    if (!group || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
    const items = [...group.querySelectorAll('[role="radio"]')];
    const i = items.indexOf(e.target.closest('[role="radio"]'));
    if (i < 0) return;
    e.preventDefault();
    const next = items[(i + (e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length];
    next.focus();
    next.click();
  });
  els.themeSeg.addEventListener('click', (e) => {
    const b = e.target.closest('[data-theme-opt]');
    if (!b) return;
    els.themeSeg.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
    previewTheme = b.dataset.themeOpt;
    setTheme(previewTheme);
  });
  els.providerList.addEventListener('click', (e) => {
    const rev = e.target.closest('[data-reveal]');
    if (rev) {
      const inp = els.keyInputs[rev.dataset.reveal];
      const on = inp.type === 'password';
      inp.type = on ? 'text' : 'password';
      rev.textContent = on ? '숨기기' : '보기';
      return;
    }
    const test = e.target.closest('[data-test]');
    if (test) {
      const pid = test.dataset.test;
      H.onTestKey?.({ provider: pid, apiKey: els.keyInputs[pid].value.trim(), baseUrl: els.baseInputs[pid].value.trim() });
    }
  });
  els.providerList.addEventListener('input', (e) => { if (e.target.dataset.key) paintProviderState(e.target.dataset.key); });
  els.settingsAgentList.addEventListener('change', (e) => {
    const row = e.target.closest('[data-agent-row]');
    if (!row) return;
    if (e.target.matches('[data-field="provider"]')) {
      row.querySelector('[data-field="model"]').innerHTML = modelOptionsForProvider(e.target.value, '');
      toggleRowCustom(row);
    } else if (e.target.matches('[data-field="model"]')) toggleRowCustom(row);
  });

  // agent modal
  els.agentProvider.addEventListener('change', () => fillAgentModelSelect(els.agentProvider.value, ''));
  els.agentModelSelect.addEventListener('change', () => {
    const custom = els.agentModelSelect.value === '__custom__';
    els.agentCustomWrap.hidden = !custom;
    paintAgentModelHelp();
    if (custom) els.agentModelInput.focus();
  });
  els.agentModelInput.addEventListener('input', paintAgentModelHelp);
  const paintPreview = () => {
    els.agentPreview.textContent = els.agentEmoji.value.trim() || '🤖';
    els.agentPreview.style.setProperty('--c', safeColor(els.agentColor.value));
  };
  els.agentEmoji.addEventListener('input', paintPreview);
  els.agentColor.addEventListener('input', paintPreview);
  els.saveAgentBtn.addEventListener('click', () => H.onSaveAgent?.(readAgentForm()));
  els.deleteAgentBtn.addEventListener('click', () => H.onDeleteAgent?.(els.agentModal.dataset.editing));

  // channel modal
  els.channelMode.addEventListener('click', (e) => {
    const b = e.target.closest('[data-mode]');
    if (!b) return;
    setRadio(els.channelMode, b);
  });
  els.saveChannelBtn.addEventListener('click', () => H.onSaveChannel?.(readChannelForm()));
  els.channelName.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); els.saveChannelBtn.click(); } });

  // artifact modal
  els.artifactCopyBtn.addEventListener('click', () => H.onCopyArtifact?.(currentArtifact));
  els.artifactDownloadBtn.addEventListener('click', () => H.onDownloadArtifact?.(currentArtifact));
  els.artifactDeleteBtn.addEventListener('click', () => H.onDeleteArtifact?.(currentArtifact));
  els.artifactBody.addEventListener('click', (e) => {
    const c = e.target.closest('[data-code-copy]');
    if (c) H.onCopy?.(c.closest('.code')?.querySelector('pre code')?.textContent || '');
  });

  // palette
  els.paletteInput.addEventListener('input', () => { palette.index = 0; paintPalette(); });
  els.paletteInput.addEventListener('keydown', onPaletteKey);
  els.paletteList.addEventListener('mousemove', (e) => {
    const it = e.target.closest('[data-pi]');
    if (it && Number(it.dataset.pi) !== palette.index) { palette.index = Number(it.dataset.pi); markPalette(); }
  });
  els.paletteList.addEventListener('click', (e) => { const it = e.target.closest('[data-pi]'); if (it) runPalette(Number(it.dataset.pi)); });

  // global
  document.addEventListener('click', (e) => {
    if (!els.moreMenu.hidden && !e.target.closest('#moreMenu')) hideMenu(els.moreMenu);
    if (mention?.source === 'button' && !e.target.closest('#mentionMenu') && !e.target.closest('#mentionBtn')) hideMention();
  });
  document.addEventListener('keydown', onGlobalKey);
  window.addEventListener('resize', () => { hideMention(); hideMenu(els.moreMenu); });
}

/* ================================================================== */
/* GLOBAL KEYS                                                         */
/* ================================================================== */
function topModal() {
  const open = [...document.querySelectorAll('.modal:not([hidden])')];
  return open[open.length - 1] || null;
}

function onGlobalKey(e) {
  const mod = e.metaKey || e.ctrlKey;
  if (mod && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    if (!els.paletteModal.hidden) closeModal('paletteModal'); else openPalette();
    return;
  }
  if (mod && e.key.toLowerCase() === 's' && S?.view === 'memo' && !topModal()) {
    e.preventDefault();
    saveMemo();
    return;
  }
  if (e.key === 'Escape') {
    if (mention) { hideMention(); return; }
    if (!els.moreMenu.hidden) { hideMenu(els.moreMenu); els.moreBtn.focus(); return; }
    const m = topModal();
    if (m) { closeModal(m.id); return; }
    if (els.sidebar.classList.contains('open')) { closeDrawer(); return; }
    if (mq('(max-width:1280px)') && els.app.classList.contains('insp-open')) { toggleInspector(false); return; }
    if (document.activeElement === els.promptInput && !els.stopBtn.hidden) H.onStop?.();
    return;
  }
  if (e.key === 'Tab') {
    const m = topModal();
    if (m) trapFocus(e, m);
    return;
  }
  if (e.key === '/' && !mod && !topModal() && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '')) {
    if (S?.view !== 'chat') H.onTab?.('chat');
    e.preventDefault();
    focusInput();
  }
}

function trapFocus(e, modal) {
  const f = [...modal.querySelectorAll('button,input,select,textarea,a[href],[tabindex]:not([tabindex="-1"])')]
    .filter((x) => !x.disabled && x.offsetParent !== null);
  if (!f.length) return;
  const first = f[0];
  const last = f[f.length - 1];
  if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
}

/* ================================================================== */
/* RENDER ALL                                                          */
/* ================================================================== */
function renderAll(state) {
  S = state;
  setTheme(state.settings.theme);
  renderChannels(state);
  renderAgents(state);
  renderConn(state.settings);
  renderHeader(state);
  renderTabs(state);
  renderMessages(state);
  renderInspector(activeChannel());
  renderArtifacts(state);
  renderAgentStatus(state);
  renderMemo(state);
  paintSend();
}

/* ---------------- 사이드바 ---------------- */
export function renderChannels(state) {
  S = state;
  els.channelList.innerHTML = state.channels.map((c) => {
    const mode = MODE_INFO[c.mode] || MODE_INFO.ops;
    const arts = (c.artifacts || []).length;
    const on = c.id === state.activeChannelId;
    const right = c._busy
      ? '<span class="ch-spin" title="작업 중"></span>'
      : arts ? `<span class="ch-badge" title="산출물 ${arts}개">${arts}</span>` : `<span class="ch-mode">${esc(mode.label)}</span>`;
    return `<button type="button" class="ch-item${on ? ' on' : ''}" data-ch="${esc(c.id)}" ${on ? 'aria-current="page"' : ''} title="${esc(mode.desc)}">
      <span class="ch-emoji" aria-hidden="true">${esc(c.emoji || '💬')}</span>
      <span class="ch-name">${esc(c.name)}</span>${right}</button>`;
  }).join('');
}

export function renderAgents(state) {
  S = state;
  const lid = leadId();
  els.teamCount.textContent = state.agents.length;
  els.agentList.innerHTML = state.agents.map((a) => {
    const model = a.model || state.settings.model;
    return `<div class="tm" data-agent="${esc(a.id)}">
      <button type="button" class="tm-main" data-pick="${esc(a.id)}" title="@${esc(a.name)} 지목 · ${esc(model)}" aria-label="${esc(a.name)} 지목 — ${esc(a.roleKo || '')}${a._busy ? ', 작성 중' : ''}">
        ${avatar(a, '', { status: true, busy: a._busy })}
        <span class="tm-met">
          <span class="tm-name"><span>${esc(a.name)}</span>${a.id === lid ? '<span class="lead-tag">LEAD</span>' : ''}</span>
          <span class="tm-role${a._busy ? ' busy' : ''}">${a._busy ? '작성 중…' : esc(a.roleKo || a.role || '')}</span>
        </span>
      </button>
      <button type="button" class="tm-edit" data-edit="${esc(a.id)}" aria-label="${esc(a.name)} 편집" title="편집">${icon('edit')}</button>
    </div>`;
  }).join('');
}

export function renderConn(settings) {
  const connected = PROVIDERS.filter((p) => hasKey(settings, p.id));
  const demo = settings.demo || !connected.length;
  els.connCard.classList.toggle('live', !demo);
  els.connTitle.textContent = demo ? '데모 모드' : '라이브 연결';
  els.connSub.textContent = demo
    ? (connected.length ? `키 ${connected.length}개 저장됨 · 데모 켜짐` : 'API 키 없이 체험 중 · 연결하기')
    : `${connected.map((p) => p.short).join(' · ')} · 기본 ${settings.model}`;
  els.hintRight.textContent = demo ? 'DEMO' : `${providerById(providerOfModel(settings.model)).short} · ${settings.model}`;
}

/* ---------------- 상단 ---------------- */
export function renderHeader(state) {
  S = state;
  const ch = activeChannel();
  if (!ch) return;
  const mode = MODE_INFO[ch.mode] || MODE_INFO.ops;
  els.roomEmoji.textContent = ch.emoji || '💬';
  els.roomTitle.textContent = ch.name;
  els.modeBadge.textContent = mode.label;
  els.modeHint.textContent = mode.desc;
  const busy = !!ch._busy;
  const last = ch.lastRun;
  const idle = last ? `최근 실행 ${last.status === 'done' ? '완료' : last.status === 'aborted' ? '중지' : '오류'} · ${new Date(last.endedAt).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false })}` : '대기 중';
  els.roomSub.textContent = busy ? (ch._status || '작업 중…') : `${state.agents.length}명 참여 · ${idle}`;
  els.liveDot.className = `live-dot ${busy ? 'busy' : 'idle'}`;
  document.title = busy ? `● ${ch.name} — Agent War Room` : `${ch.name} — Agent War Room`;
}

export function renderTabs(state) {
  S = state;
  const ch = activeChannel();
  const arts = (ch?.artifacts || []).length;
  const memo = !!(ch?.memo?.brief || ch?.memo?.rules);
  els.tabs.innerHTML = TABS.map((t) => {
    const on = state.view === t.id;
    let extra = '';
    if (t.id === 'workroom' && arts) extra = `<span class="badge">${arts}</span>`;
    if (t.id === 'memo' && memo) extra = '<span class="dot" aria-label="내용 있음"></span>';
    const panel = { chat: 'viewChat', workroom: 'viewWorkroom', agents: 'viewAgents', memo: 'viewMemo' }[t.id];
    return `<button type="button" role="tab" id="tab-${t.id}" aria-controls="${panel}" class="view-tab" data-tab="${t.id}" aria-selected="${on}" tabindex="${on ? 0 : -1}" title="${esc(t.hint)}">${icon(t.icon)}<span>${esc(t.name)}</span>${extra}</button>`;
  }).join('');
}

export function setView(id) {
  const map = { chat: els.viewChat, workroom: els.viewWorkroom, agents: els.viewAgents, memo: els.viewMemo };
  Object.entries(map).forEach(([k, node]) => { node.hidden = k !== id; });
  els.tabs.querySelectorAll('[data-tab]').forEach((b) => {
    const on = b.dataset.tab === id;
    b.setAttribute('aria-selected', String(on));
    b.tabIndex = on ? 0 : -1;
  });
  if (id === 'chat' && els.messages.querySelector('.thread')) scrollBottom(true);
  hideMention();
}

/* ================================================================== */
/* MESSAGES                                                            */
/* ================================================================== */
export function renderMessages(state) {
  S = state;
  const ch = activeChannel();
  if (!ch) return;
  nodeMap.clear();
  pending.clear();
  const box = els.messages;
  box.innerHTML = '';
  stick = true;
  els.jumpBtn.hidden = true;

  if (!ch.messages.length) { box.appendChild(emptyState(ch)); box.scrollTop = 0; return; }
  const thread = document.createElement('div');
  thread.className = 'thread';
  ch.messages.forEach((m) => thread.appendChild(buildMessage(m, { anim: false })));
  box.appendChild(thread);
  scrollBottom(true);
}

function emptyState(ch) {
  const mode = MODE_INFO[ch.mode] || MODE_INFO.ops;
  const samples = SAMPLE_PROMPTS[ch.mode] || SAMPLE_PROMPTS.ops;
  const starters = [...samples];
  if (ch.mode === 'ops') PRESETS.forEach((p) => { if (!starters.some((s) => s.prompt === p.prompt)) starters.push({ emoji: p.emoji, title: p.title, desc: p.desc, prompt: p.prompt }); });
  const flows = {
    ops: ['계획', '배분', '순차 실행', '검수', '종합'],
    board: ['프레임', '전원 동시 발상', '3개로 압축'],
    lounge: ['바로 짧게 답변'],
  }[ch.mode] || [];
  const agents = S.agents;
  const box = document.createElement('div');
  box.className = 'empty';
  box.innerHTML = `
    <div class="empty-mark" aria-hidden="true">${esc(ch.emoji || '💬')}</div>
    <h2>${esc(ch.name)}</h2>
    <p>${esc(ch.welcome || mode.desc)}</p>
    <div class="flow" aria-label="진행 방식">${flows.map((f, i) => `${i ? `<span class="flow-arrow">${icon('chev')}</span>` : ''}<span class="flow-step"><b>${i + 1}</b>${esc(f)}</span>`).join('')}</div>
    <div class="team-row">${agents.slice(0, 10).map((a) => avatar(a)).join('')}</div>
    <div class="team-row-note">${agents.length}명 참여 · ${esc(agents.map((a) => a.name).slice(0, 4).join(', '))}${agents.length > 4 ? ' 외' : ''}</div>
    <div class="starters-label">이렇게 시작해 보세요</div>
    <div class="starters">${starters.slice(0, 4).map((p) => `
      <button type="button" class="starter" data-sample data-prompt="${esc(p.prompt)}">
        <span class="starter-ico" aria-hidden="true">${esc(p.emoji)}</span>
        <span class="starter-txt"><b>${esc(p.title)}</b><small>${esc(p.desc)}</small></span>
      </button>`).join('')}</div>`;
  return box;
}

function ensureThread() {
  const box = els.messages;
  box.querySelector('.empty')?.remove();
  let thread = box.querySelector('.thread');
  if (!thread) { thread = document.createElement('div'); thread.className = 'thread'; box.appendChild(thread); }
  return thread;
}

function typingHtml(a) {
  return `<span class="typing" style="--c:${safeColor(a.color)}"><span class="dots"><i></i><i></i><i></i></span>${esc(a.name)} 작성 중…</span>`;
}

function bodyHtml(m, a) {
  if (m.streaming && !String(m.text || '').trim()) return typingHtml(a);
  if (!String(m.text || '').trim()) return `<span style="color:var(--text-3)">${m.interrupted ? '중지되어 응답이 없습니다.' : '응답을 받지 못했습니다.'}</span>`;
  return renderMarkdown(m.text, { agents: S.agents });
}

function buildMessage(m, { anim = true } = {}) {
  const id = m.id || `m_${Math.random().toString(36).slice(2)}`;
  const node = document.createElement('div');
  node.dataset.id = id;
  if (!anim) node.style.animation = 'none';

  if (m.role === 'user') {
    node.className = 'msg user';
    const files = (m.attachments || []).map((f) => `<span class="file-chip">${icon('clip')}<span>${esc(f.name)}</span><small>${(f.chars || 0).toLocaleString()}자</small></span>`).join('');
    node.innerHTML = `<div class="msg-main"><div class="msg-body md">${m.text ? renderMarkdown(m.text, { agents: S.agents }) : '<p>첨부 파일을 검토해 주세요.</p>'}</div>${files ? `<div class="msg-files">${files}</div>` : ''}</div>`;
  } else if (m.role === 'notice') {
    const level = m.level || 'error';
    node.className = `notice ${level}`;
    node.setAttribute('role', level === 'error' ? 'alert' : 'status');
    const extra = m.retry
      ? `<button type="button" class="act" data-act="rerun">${icon('refresh')}<span>다시 시도</span></button>`
      : m.fix === 'settings' ? `<button type="button" class="act" data-act="settings">${icon('key')}<span>설정 열기</span></button>` : '';
    node.innerHTML = `${icon(level === 'info' ? 'info' : 'warn')}<div class="notice-txt">${esc(m.text)}</div>${extra}`;
  } else {
    const a = agentById(m.agentId) || FALLBACK_AGENT;
    const kind = m.kind || 'msg';
    const model = m.model || a.model || '';
    const provider = model ? providerById(providerOfModel(model)) : null;
    node.className = `msg agent ${kind}${m.streaming ? ' streaming' : ''}${m.revision ? ' revision' : ''}`;
    node.setAttribute('aria-busy', m.streaming ? 'true' : 'false');
    node.style.setProperty('--c', safeColor(a.color));
    const flags = [
      kind === 'plan' ? '<span class="flag plan">계획</span>' : '',
      m.revision ? '<span class="flag rev">수정본</span>' : '',
      m.interrupted ? '<span class="flag stop">중지됨</span>' : '',
      m.failed ? '<span class="flag fail">실패</span>' : '',
    ].join('');
    const head = `<div class="msg-head">
        <span class="msg-name">${esc(a.name)}</span>
        <span class="msg-role">${esc(a.roleKo || a.role || '')}</span>
        ${model ? `<span class="model-chip" title="${esc(provider?.name || '')}"><i style="background:${provider?.color || '#888'}"></i>${esc(model)}</span>` : ''}
        ${flags}
        ${!m.streaming && String(m.text || '').trim() ? `<span class="msg-tools">
          <button type="button" data-act="copy" data-id="${esc(id)}" aria-label="${esc(a.name)}의 답변 복사" title="복사">${icon('copy')}</button>
          <button type="button" data-act="reply" data-name="${esc(a.name)}" aria-label="@${esc(a.name)} 지목해서 이어 묻기" title="@${esc(a.name)}에게 이어 묻기">${icon('reply')}</button>
        </span>` : ''}
        <time class="msg-time" datetime="${new Date(m.ts || Date.now()).toISOString()}">${time(m.ts)}</time>
      </div>`;
    const body = `<div class="msg-body md">${bodyHtml(m, a)}</div>`;
    node.innerHTML = `${avatar(a)}<div class="msg-main">${head}${kind === 'final' ? resultCard(m, body) : body}</div>`;
  }
  nodeMap.set(id, node);
  return node;
}

function resultCard(m, body) {
  const st = m.stats;
  const done = !m.streaming;
  const title = m.title || (done ? '최종 결과물' : '최종 결과물 작성 중…');
  const stats = st ? `<span class="result-stats">
      <span title="소요 시간">${icon('clock')}${dur(st.ms)}</span>
      <span title="입력/출력 토큰">${icon('bolt')}${nfmt((st.in || 0) + (st.out || 0))} tok</span>
      <span title="추정 비용">${icon('coins')}${usd(st.cost || 0)}</span>
    </span>` : '';
  const foot = done && String(m.text || '').trim() ? `<div class="result-foot">
      <button type="button" class="act" data-act="copy" data-id="${esc(m.id)}" aria-label="복사" title="복사">${icon('copy')}<span>복사</span></button>
      <button type="button" class="act" data-act="download" data-id="${esc(m.id)}" aria-label="마크다운 다운로드" title=".md 다운로드">${icon('download')}<span>.md</span></button>
      ${m.artifactId ? `<button type="button" class="act" data-act="open" data-art="${esc(m.artifactId)}" aria-label="산출물 보기" title="산출물 보기">${icon('stack')}<span>산출물 보기</span></button>` : ''}
      <button type="button" class="act" data-act="rerun" aria-label="다시 실행" title="같은 요청으로 다시 실행">${icon('refresh')}<span>다시 실행</span></button>
      ${stats}
    </div>` : '';
  return `<div class="result">
    <div class="result-head"><span class="result-ico">${icon('sparkle')}</span>
      <div class="result-title"><b>${esc(title)}</b><small>${done ? (m.artifactId ? '최종 결과물 · 산출물에 저장됨' : '최종 결과물') : '대장이 팀원 결과를 종합하고 있습니다'}</small></div>
    </div>
    ${body}
    ${foot}
  </div>`;
}

export function appendMessage(m) {
  const thread = ensureThread();
  const node = buildMessage(m);
  thread.appendChild(node);
  scrollBottom();
  return node;
}

/** 스트리밍 텍스트 반영 — 메시지 id 단위로 모아 한 프레임에 그립니다(병렬 말풍선 안전). */
export function updateStreaming(m) {
  if (!nodeMap.has(m.id)) return;
  pending.set(m.id, m);
  if (raf) return;
  raf = requestAnimationFrame(() => {
    raf = 0;
    pending.forEach((msg, id) => {
      const node = nodeMap.get(id);
      const body = node?.isConnected && node.querySelector('.msg-body');
      if (body) body.innerHTML = bodyHtml(msg, agentById(msg.agentId) || FALLBACK_AGENT);
    });
    pending.clear();
    scrollBottom();
  });
}

/** 스트리밍 종료 — 노드를 확정 상태로 다시 만듭니다(결과물 카드의 액션·통계 포함). */
export function endStreaming(m) {
  pending.delete(m.id);
  refreshMessage(m);
  scrollBottom();
}

export function refreshMessage(m) {
  const old = nodeMap.get(m.id);
  if (!old || !old.isConnected) return;
  const fresh = buildMessage(m, { anim: false });
  old.replaceWith(fresh);
  scrollBottom(); // 맨 아래를 보고 있던 경우에만 따라 내려갑니다(카드가 커져도 버튼이 가려지지 않게)
}

export function removeMessage(id) {
  nodeMap.get(id)?.remove();
  nodeMap.delete(id);
}

/* ---------------- 스크롤 ---------------- */
function onMessagesScroll() {
  const b = els.messages;
  stick = b.scrollHeight - b.scrollTop - b.clientHeight < 90;
  els.jumpBtn.hidden = stick || !b.querySelector('.thread');
}

export function scrollBottom(force = false, smooth = false) {
  const b = els.messages;
  if (!force && !stick) { els.jumpBtn.hidden = false; return; }
  stick = true;
  els.jumpBtn.hidden = true;
  if (smooth) b.scrollTo({ top: b.scrollHeight, behavior: 'smooth' });
  else b.scrollTop = b.scrollHeight;
}

/* ================================================================== */
/* INSPECTOR                                                           */
/* ================================================================== */
const STATE_LABEL = { idle: '대기', running: '진행 중', done: '완료', error: '오류', aborted: '중지됨' };

function runStatus(ch) {
  if (ch?._busy) return 'running';
  return ch?.lastRun?.status || 'idle';
}

export function renderInspector(ch) {
  if (!ch) return;
  const stages = ch.stages || {};
  const done = STAGES.filter((s) => stages[s.id] === 'done').length;
  const pct = Math.round((done / STAGES.length) * 100);
  const active = STAGES.filter((s) => stages[s.id] === 'active');
  const status = runStatus(ch);

  els.runState.textContent = STATE_LABEL[status];
  els.runState.className = `state-pill ${status}`;
  els.stageHeadValue.textContent = active.length
    ? `${active.map((s) => s.name).join(' · ')} 진행 중`
    : status === 'idle' ? '대기 중' : status === 'done' ? '모든 단계 완료' : STATE_LABEL[status];
  els.stagePct.textContent = `${pct}%`;
  els.progressBar.style.width = `${pct}%`;

  els.stageList.innerHTML = STAGES.map((s) => {
    const st = stages[s.id] || 'idle';
    return `<div class="pl ${st}" title="${esc(s.sub)}"><div class="pl-bar"></div><div class="pl-name">${esc(s.name)}</div></div>`;
  }).join('');

  // 담당 배분
  const plan = ch.plan || [];
  els.planFlow.innerHTML = plan.length
    ? (ch.planParallel ? `${icon('par')}동시 진행` : `${icon('seq')}순차 진행`)
    : '';
  if (!plan.length) {
    els.planSteps.innerHTML = '<div class="plan-empty">아직 배분된 일이 없습니다.<br />메시지를 보내면 대장이 계획을 세웁니다.</div>';
  } else {
    const label = { idle: '대기', active: '진행', done: '완료', error: '실패' };
    els.planSteps.innerHTML = plan.map((p) => {
      const a = agentById(p.agentId) || { ...FALLBACK_AGENT, name: p.agentId };
      const meta = [p.model, p.ms ? dur(p.ms) : '', (p.in || p.out) ? `${nfmt((p.in || 0) + (p.out || 0))} tok` : ''].filter(Boolean).join(' · ');
      return `<div class="pi ${p.status || 'idle'}${p.revision ? ' rev' : ''}">
        ${avatar(a, 'sm')}
        <div><div class="pi-name">${esc(a.name)}${p.revision ? '<span class="flag rev">수정</span>' : ''}</div><div class="pi-task">${esc(p.task || '')}</div>${meta ? `<div class="pi-meta">${esc(meta)}</div>` : ''}</div>
        <span class="pi-st">${label[p.status || 'idle']}</span>
      </div>`;
    }).join('');
  }

  // 이번 실행
  const run = ch._run || ch.lastRun;
  const rs = (k, v) => `<div class="rs"><div class="rs-k">${k}</div><div class="rs-v">${v}</div></div>`;
  els.runStats.innerHTML = run
    ? rs('호출', run.calls || 0) + rs('토큰', nfmt((run.in || 0) + (run.out || 0))) + rs('추정 비용', usd(run.cost || 0)) + rs('참여', `${run.agents || Object.keys(run.byAgent || {}).length || 0}명`)
    : rs('호출', 0) + rs('토큰', 0) + rs('추정 비용', usd(0)) + rs('참여', '0명');

  // 채널 메타
  const mode = MODE_INFO[ch.mode] || MODE_INFO.ops;
  els.channelMeta.innerHTML = `
    <span class="cm">모드<b>${esc(mode.label)}</b></span>
    <span class="cm">메시지<b>${ch.messages.length}</b></span>
    <span class="cm">산출물<b>${(ch.artifacts || []).length}</b></span>
    <span class="cm">누적 호출<b>${ch.usage?.calls || 0}</b></span>
    ${ch.memory ? `<span class="cm">팀 기억<b>대화 ${ch.memory.count || 0}개 요약</b></span>` : ''}`;

  // runbar (태블릿·모바일)
  els.runbar.classList.toggle('busy', status === 'running');
  els.runbarState.textContent = status === 'running'
    ? (ch._status || `${active.map((s) => s.name).join(' · ') || '작업'} 진행 중`)
    : status === 'idle' ? '실행 현황 · 대기 중' : `실행 현황 · ${STATE_LABEL[status]}`;
  els.runbarFill.style.width = `${pct}%`;
  els.runbarPct.textContent = `${pct}%`;
  renderClock(ch);
}

export function renderClock(ch) {
  if (!ch) return;
  let ms = 0;
  if (ch._run) ms = Date.now() - ch._run.startedAt;
  else if (ch.lastRun) ms = ch.lastRun.ms || 0;
  els.runClock.innerHTML = `${icon('clock')}${dur(ms)}`;
}

export function toggleInspector(force, { silent = false } = {}) {
  const open = typeof force === 'boolean' ? force : !els.app.classList.contains('insp-open');
  els.app.classList.toggle('insp-open', open);
  els.inspectorBtn.classList.toggle('on', open);
  els.inspectorBtn.setAttribute('aria-expanded', String(open));
  const overlay = mq('(max-width:1280px)');
  els.backdrop.hidden = !(open && overlay) && !els.sidebar.classList.contains('open');
  if (!silent) H.onInspectorToggle?.(open, overlay);
}

/* ================================================================== */
/* ARTIFACTS                                                           */
/* ================================================================== */
function artifactList() {
  const ch = activeChannel();
  const list = [];
  S.channels.forEach((c) => {
    if (artifactScope === 'this' && c.id !== ch?.id) return;
    (c.artifacts || []).forEach((a) => list.push({ ...a, channelId: c.id, channelName: c.name, channelEmoji: c.emoji }));
  });
  list.sort((a, b) => b.createdAt - a.createdAt);
  if (!artifactQuery) return list;
  return list.filter((a) => `${a.title}\n${a.text}`.toLowerCase().includes(artifactQuery));
}

function previewOf(text) {
  return String(text || '')
    .split('\n')
    .filter((l) => !/^\s*\|?[\s:|-]{3,}\|?[\s:|-]*$/.test(l))
    .join('\n')
    .replace(/^#{1,6}\s*최종 결과물\s*/m, '')
    .replace(/[#>*`]/g, '')
    .replace(/\|/g, ' · ')
    .replace(/\n{2,}/g, '\n')
    .trim()
    .slice(0, 260);
}

export function renderArtifacts(state) {
  if (!state) return;
  S = state;
  const ch = activeChannel();
  const list = artifactList();
  const totalHere = (ch?.artifacts || []).length;
  els.workroomSub.textContent = artifactScope === 'this'
    ? `${ch?.emoji || ''} ${ch?.name || ''} · ${totalHere}개 · 대장이 최종 결과물을 내면 자동으로 쌓입니다.`
    : `전체 채널 · ${S.channels.reduce((n, c) => n + (c.artifacts || []).length, 0)}개`;

  if (!list.length) {
    els.artifactGrid.innerHTML = `<div class="ar-empty">${icon('stack')}<b>${artifactQuery ? '검색 결과가 없습니다' : '아직 산출물이 없습니다'}</b>
      <span>${artifactQuery ? '다른 검색어를 입력해 보세요.' : '지휘실이나 대회의실에서 요청하면 대장의 최종 결과물이 여기에 자동 저장됩니다.'}</span></div>`;
    return;
  }
  els.artifactGrid.innerHTML = list.map((a) => {
    const ag = agentById(a.agentId) || FALLBACK_AGENT;
    const kind = a.kind === 'code' ? 'CODE' : 'DOC';
    return `<button type="button" class="artifact" data-artifact="${esc(a.id)}">
      <div class="ar-top"><span class="kind-tag ${esc(a.kind)}">${kind}</span><span class="ar-time">${new Date(a.createdAt).toLocaleDateString('ko-KR', { month: 'numeric', day: 'numeric' })} ${time(a.createdAt)}</span></div>
      <h3>${esc(a.title)}</h3>
      <div class="ar-prev">${esc(previewOf(a.text))}</div>
      <div class="ar-foot">${avatar(ag, 'xs')}<span>${esc(ag.name)}</span><span class="sep">·</span><span>${esc(a.channelEmoji || '')} ${esc(a.channelName || '')}</span></div>
    </button>`;
  }).join('');
}

export function openArtifact(art) {
  if (!art) return;
  currentArtifact = art;
  const ag = agentById(art.agentId);
  els.artifactKind.textContent = art.kind === 'code' ? 'CODE' : 'DOC';
  els.artifactKind.className = `kind-tag ${art.kind || 'doc'}`;
  els.artifactTitle.textContent = art.title;
  els.artifactMeta.textContent = `${art.channelEmoji || ''} ${art.channelName || ''} · ${ag?.name || '에이전트'} · ${new Date(art.createdAt).toLocaleString('ko-KR')}`;
  els.artifactBody.innerHTML = renderMarkdown(art.text, { agents: S.agents });
  openModal('artifactModal');
}

/* ================================================================== */
/* TEAM STATUS                                                         */
/* ================================================================== */
function modelSwitchOptions(current) {
  const groups = PROVIDERS.map((p) => {
    const opts = MODELS.filter((m) => m.provider === p.id)
      .map((m) => `<option value="${m.id}"${m.id === current ? ' selected' : ''}>${m.id}</option>`).join('');
    return `<optgroup label="${esc(p.name)}">${opts}</optgroup>`;
  }).join('');
  const extra = current && !MODELS.some((m) => m.id === current)
    ? `<option value="${esc(current)}" selected>${esc(current)} (커스텀)</option>` : '';
  return `${extra}${groups}<option value="__custom__">직접 입력…</option>`;
}

export function renderAgentStatus(state) {
  if (!state) return;
  S = state;
  const ch = activeChannel();
  const u = ch?.usage || { calls: 0, in: 0, out: 0, byAgent: {} };
  const lid = leadId();

  const rows = state.agents.map((a) => {
    const au = u.byAgent?.[a.id] || { calls: 0, in: 0, out: 0 };
    const assigned = a.model || state.settings.model;
    const priced = au.model || assigned;
    const price = priceOf(priced);
    const cost = (au.in / 1e6) * price.in + (au.out / 1e6) * price.out;
    return { a, au, assigned, cost, provider: providerById(providerOfModel(assigned)) };
  });
  const totalCost = rows.reduce((s, r) => s + r.cost, 0);
  const modelsUsed = new Set(rows.map((r) => r.assigned)).size;

  els.usageSub.textContent = `${ch?.emoji || ''} ${ch?.name || ''} 채널 · ${state.agents.length}명 · ${modelsUsed}개 모델 · 모델별 단가 적용`;
  const kpi = (ico, k, v, s) => `<div class="kpi"><div class="kpi-k">${icon(ico)}${k}</div><div class="kpi-v">${v}</div><div class="kpi-s">${s}</div></div>`;
  els.usageStrip.innerHTML = kpi('bolt', '호출', u.calls || 0, 'LLM 요청 수')
    + kpi('upload', '입력 토큰', nfmt(u.in), '프롬프트 + 맥락')
    + kpi('download', '출력 토큰', nfmt(u.out), '에이전트 답변')
    + kpi('coins', '추정 비용', usd(totalCost), '모델별 합산');

  const totalCalls = Math.max(1, u.calls || 0);
  els.agentCards.innerHTML = rows.map(({ a, au, assigned, cost, provider }) => {
    const msgs = (ch?.messages || []).filter((m) => m.agentId === a.id && m.text);
    const mentions = (ch?.messages || []).filter((m) => m.role === 'agent' && m.agentId !== a.id && String(m.text).includes(`@${a.name}`)).length;
    const share = Math.round(((au.calls || 0) / totalCalls) * 100);
    return `<div class="agc${a._busy ? ' working' : ''}">
      <div class="agc-top">
        ${avatar(a, '', { busy: a._busy })}
        <span><span class="agc-name">${esc(a.name)}${a.id === lid ? '<span class="lead-tag">LEAD</span>' : ''}</span><span class="agc-role">${esc(a.roleKo || a.role || '')}</span></span>
        <span class="agc-state${a._busy ? ' working' : ''}">${a._busy ? '작성 중' : '대기'}</span>
      </div>
      <label class="agc-model" title="담당 모델을 바로 바꿀 수 있습니다">
        <i style="background:${provider.color}"></i>
        <select data-switch="${esc(a.id)}" data-current="${esc(assigned)}" aria-label="${esc(a.name)} 담당 모델">${modelSwitchOptions(assigned)}</select>
        <span class="agc-prov">${esc(provider.short)}</span>
      </label>
      <div class="agc-stats">
        <div class="agc-stat"><b>${au.calls || 0}</b><span>호출</span></div>
        <div class="agc-stat"><b>${msgs.length}</b><span>답변</span></div>
        <div class="agc-stat"><b>${mentions}</b><span>받은 @</span></div>
      </div>
      <div class="share"><span>호출 비중</span><span class="share-bar"><i style="width:${share}%"></i></span><span>${share}%</span></div>
      <div class="agc-foot">
        <span>${nfmt(au.in)} / ${nfmt(au.out)} tok · ${usd(cost)}</span>
        <span class="agc-acts">
          <button type="button" class="btn ghost sm" data-editagent="${esc(a.id)}">편집</button>
          <button type="button" class="btn sm" data-mention="${esc(a.name)}">지목</button>
        </span>
      </div>
    </div>`;
  }).join('');
}

/* ================================================================== */
/* MEMO                                                                */
/* ================================================================== */
export function renderMemo(state) {
  if (!state) return;
  S = state;
  const ch = activeChannel();
  if (!ch) return;
  els.memoBrief.value = ch.memo?.brief || '';
  els.memoRules.value = ch.memo?.rules || '';
  els.memoSub.textContent = `${ch.emoji} ${ch.name} · 이 채널의 모든 에이전트가 답변 전에 참고합니다.`;
  if (ch.memory?.text) {
    els.memoryBody.innerHTML = renderMarkdown(ch.memory.text, { agents: S.agents });
    els.memoryMeta.textContent = `오래된 대화 ${ch.memory.count || 0}개를 요약해 보관 중 · 이후 모든 답변의 맥락으로 씁니다.`;
    els.memoryClear.hidden = false;
  } else {
    els.memoryBody.innerHTML = '<p class="memory-empty">아직 요약할 만큼 대화가 길지 않습니다. 대화가 길어지면 대장이 자동으로 정리합니다.</p>';
    els.memoryMeta.textContent = '대화가 길어지면 대장이 오래된 대화를 요약해 여기에 보관하고, 이후 모든 답변의 맥락으로 씁니다.';
    els.memoryClear.hidden = true;
  }
  memoDirty = false;
  paintMemoState();
}

function paintMemoState() {
  els.briefCount.textContent = `${els.memoBrief.value.length.toLocaleString()}자`;
  els.rulesCount.textContent = `${els.memoRules.value.length.toLocaleString()}자`;
  els.memoState.textContent = memoDirty ? '저장되지 않은 변경' : '저장됨';
  els.memoState.classList.toggle('dirty', memoDirty);
}

function saveMemo() {
  H.onSaveMemo?.({ brief: els.memoBrief.value, rules: els.memoRules.value });
  memoDirty = false;
  paintMemoState();
}

/* ================================================================== */
/* COMPOSER                                                            */
/* ================================================================== */
let busyFlag = false;
export function setBusy(busy, { here = true } = {}) {
  busyFlag = !!busy;
  const showStop = busy && here;
  els.sendBtn.hidden = showStop;
  els.stopBtn.hidden = !showStop;
  const narrow = mq('(max-width:860px)');
  els.promptInput.placeholder = showStop
    ? (narrow ? '작업 중입니다…' : '에이전트들이 작업 중입니다… (Esc 로 중지)')
    : busy ? '다른 채널에서 작업 중입니다'
      : narrow ? '무엇을 함께 만들까요?' : '무엇을 함께 만들까요?  @로 지목, @all 로 전원 호출';
  paintSend();
}

function paintSend() {
  els.sendBtn.disabled = (!els.promptInput.value.trim() && !attachCount) || busyFlag;
}

/** 입력창 위 첨부 칩 */
export function renderAttachments(files = []) {
  attachCount = files.length;
  const total = files.reduce((n, f) => n + (f.chars || 0), 0);
  els.attachRow.hidden = !files.length;
  els.attachRow.innerHTML = files.map((f, i) => `<span class="file-chip">${icon('clip')}<span>${esc(f.name)}</span><small>${(f.chars || 0).toLocaleString()}자 · 약 ${Math.ceil((f.chars || 0) / 2.5).toLocaleString()}토큰</small>
      <button type="button" class="chip-x" data-unattach="${i}" aria-label="${esc(f.name)} 첨부 취소">${icon('close')}</button></span>`).join('')
    + (files.length ? `<span class="attach-note">${files.length}/${ATTACH_LIMITS.files}개 · 모든 담당 에이전트에게 함께 전달됩니다${total > 30000 ? ' — 길어서 토큰이 많이 듭니다' : ''}</span>` : '');
  paintSend();
}

/** 스크린리더 알림 */
export function announce(text) {
  els.srLive.textContent = '';
  requestAnimationFrame(() => { els.srLive.textContent = text; });
}

function autoGrow() {
  const ta = els.promptInput;
  ta.style.height = 'auto';
  ta.style.height = `${Math.min(ta.scrollHeight, 220)}px`;
}

function submit() {
  const t = els.promptInput.value.trim();
  if (t || attachCount) H.onSend?.(t);
}

function onInputKeydown(e) {
  if (mention) {
    if (e.key === 'ArrowDown') { e.preventDefault(); mention.index = (mention.index + 1) % mention.list.length; paintMention(); return; }
    if (e.key === 'ArrowUp') { e.preventDefault(); mention.index = (mention.index - 1 + mention.list.length) % mention.list.length; paintMention(); return; }
    if ((e.key === 'Enter' || e.key === 'Tab') && !e.isComposing) { e.preventDefault(); applyMention(mention.index); return; }
  }
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit(); }
}

/* ---------------- @멘션 메뉴 ---------------- */
let mention = null; // {source:'caret'|'button', list, index, start, end}

function mentionItems(q = '') {
  const list = S.agents
    .filter((a) => (q ? a.name.toLowerCase().includes(q.toLowerCase()) : true))
    .map((a) => ({ type: 'agent', agent: a, name: a.name }));
  if (!q || 'all'.startsWith(q.toLowerCase())) list.unshift({ type: 'all', name: 'all' });
  return list;
}

function updateMentionFromCaret() {
  const ta = els.promptInput;
  const caret = ta.selectionStart ?? ta.value.length;
  const m = ta.value.slice(0, caret).match(/(^|\s)@([0-9A-Za-z가-힣_]*)$/);
  if (!m) { if (mention?.source === 'caret') hideMention(); return; }
  const list = mentionItems(m[2]);
  if (!list.length) { hideMention(); return; }
  mention = { source: 'caret', list, index: 0, start: caret - m[2].length - 1, end: caret };
  paintMention();
}

function openMention(source) {
  mention = { source, list: mentionItems(), index: 0, start: null, end: null };
  els.mentionBtn.setAttribute('aria-expanded', 'true');
  paintMention();
}

function paintMention() {
  if (!mention) return;
  const menu = els.mentionMenu;
  menu.innerHTML = `<div class="mi-head">에이전트 지목 · ↑↓ 이동 · Enter 선택</div>${mention.list.map((it, i) => {
    if (it.type === 'all') {
      return `<div class="mi ${i === mention.index ? 'on' : ''}" id="mi-${i}" role="option" aria-selected="${i === mention.index}" data-mi="${i}"><span class="mi-all">@</span><span class="mi-n">all</span><span class="mi-r">전원 동시 호출</span></div>`;
    }
    const a = it.agent;
    return `<div class="mi ${i === mention.index ? 'on' : ''}" id="mi-${i}" role="option" aria-selected="${i === mention.index}" data-mi="${i}">${avatar(a, 'sm')}<span class="mi-n">${esc(a.name)}</span><span class="mi-r">${esc(a.roleKo || '')}</span></div>`;
  }).join('')}`;
  menu.hidden = false;
  els.promptInput.setAttribute('aria-activedescendant', `mi-${mention.index}`);
  const r = els.inputShell.getBoundingClientRect();
  menu.style.left = `${Math.max(8, r.left + 6)}px`;
  menu.style.bottom = `${window.innerHeight - r.top + 8}px`;
  menu.style.top = 'auto';
  menu.querySelector('.mi.on')?.scrollIntoView({ block: 'nearest' });
}

function hideMention() {
  mention = null;
  els.mentionMenu.hidden = true;
  els.mentionBtn.setAttribute('aria-expanded', 'false');
  els.promptInput.removeAttribute('aria-activedescendant');
}

function applyMention(i) {
  if (!mention) return;
  const it = mention.list[i];
  if (!it) return;
  const ta = els.promptInput;
  if (mention.source === 'caret' && mention.start != null) {
    const before = ta.value.slice(0, mention.start);
    const after = ta.value.slice(mention.end);
    ta.value = `${before}@${it.name} ${after.replace(/^\s+/, '')}`;
    const pos = before.length + it.name.length + 2;
    ta.setSelectionRange(pos, pos);
    hideMention();
    ta.focus();
    autoGrow();
    paintSend();
  } else {
    hideMention();
    insertMention(it.name);
  }
}

export function insertMention(name) {
  const ta = els.promptInput;
  const pos = document.activeElement === ta ? (ta.selectionStart ?? ta.value.length) : ta.value.length;
  const before = ta.value.slice(0, pos);
  const after = ta.value.slice(pos);
  const pad = before && !/\s$/.test(before) ? ' ' : '';
  ta.value = `${before}${pad}@${name} ${after}`;
  const np = before.length + pad.length + name.length + 2;
  ta.focus();
  ta.setSelectionRange(np, np);
  autoGrow();
  paintSend();
}

export const setDraft = (t) => { els.promptInput.value = t || ''; autoGrow(); paintSend(); els.promptInput.focus(); };
export const clearDraft = () => { els.promptInput.value = ''; autoGrow(); paintSend(); };
export const focusInput = () => els.promptInput.focus();

/* ================================================================== */
/* MENUS                                                               */
/* ================================================================== */
function toggleMenu(menu, anchor) {
  if (!menu.hidden) { hideMenu(menu); return; }
  menu.hidden = false;
  const r = anchor.getBoundingClientRect();
  const w = menu.offsetWidth;
  menu.style.top = `${r.bottom + 6}px`;
  menu.style.left = `${Math.max(8, Math.min(window.innerWidth - w - 8, r.right - w))}px`;
  menu.style.bottom = 'auto';
  anchor.setAttribute('aria-expanded', 'true');
  menu.querySelector('button')?.focus();
}
function hideMenu(menu) {
  menu.hidden = true;
  els.moreBtn.setAttribute('aria-expanded', 'false');
}

/* ================================================================== */
/* DRAWER                                                              */
/* ================================================================== */
function openDrawer() { els.sidebar.classList.add('open'); els.backdrop.hidden = false; }
function closeDrawer() {
  if (!els.sidebar.classList.contains('open')) return;
  els.sidebar.classList.remove('open');
  els.backdrop.hidden = !(els.app.classList.contains('insp-open') && mq('(max-width:1280px)'));
}

/* ================================================================== */
/* MODALS                                                              */
/* ================================================================== */
function openModal(id) {
  const m = document.getElementById(id);
  if (!m.hidden) return;
  lastFocus = document.activeElement;
  m.hidden = false;
  hideMention();
  hideMenu(els.moreMenu);
  requestAnimationFrame(() => {
    const f = m.querySelector('[autofocus]') || m.querySelector('input:not([type=hidden]):not([type=checkbox]),textarea,select,button.primary');
    f?.focus();
  });
}

export function closeModal(id) {
  const m = document.getElementById(id);
  if (!m || m.hidden) return;
  m.hidden = true;
  if (id === 'settingsModal' && previewTheme) { setTheme(S.settings.theme); previewTheme = null; }
  if (id === 'confirmModal') confirmResolve?.(false);
  try { lastFocus?.focus?.(); } catch { /* noop */ }
}

/* ---------------- 확인 ---------------- */
let confirmResolve = null;
function confirmDialog({ title = '확인', body = '', ok = '확인', danger = false } = {}) {
  return new Promise((resolve) => {
    els.confirmTitle.textContent = title;
    els.confirmBody.textContent = body;
    els.confirmOk.textContent = ok;
    els.confirmOk.className = `btn ${danger ? 'danger' : 'primary'}`;
    const done = (v) => {
      confirmResolve = null;
      els.confirmOk.onclick = null;
      els.confirmCancel.onclick = null;
      els.confirmModal.hidden = true;
      try { lastFocus?.focus?.(); } catch { /* noop */ }
      resolve(v);
    };
    confirmResolve = done;
    els.confirmOk.onclick = () => done(true);
    els.confirmCancel.onclick = () => done(false);
    lastFocus = document.activeElement;
    els.confirmModal.hidden = false;
    requestAnimationFrame(() => els.confirmCancel.focus());
  });
}

/* ---------------- 설정 ---------------- */
export function fillModelOptions(extra = {}) {
  const known = new Set(MODELS.map((m) => m.id));
  const fetched = Object.entries(extra || {}).flatMap(([pid, ids]) => (ids || []).filter((id) => !known.has(id)).map((id) => ({ id, pid })));
  els.modelOptions.innerHTML = MODELS
    .map((m) => `<option value="${m.id}">${esc(providerById(m.provider).name)} · ${esc(m.label)}</option>`).join('')
    + fetched.slice(0, 300).map((m) => `<option value="${esc(m.id)}">${esc(providerById(m.pid).name)} · 연결 테스트로 확인됨</option>`).join('');
}

function buildProviderCards() {
  els.providerList.innerHTML = PROVIDERS.map((p) => `
    <section class="prov" data-provider="${p.id}">
      <div class="prov-head">
        <span class="prov-logo" style="--pc:${p.color}" aria-hidden="true">${esc(p.short.slice(0, 2).toUpperCase())}</span>
        <div><b>${esc(p.name)}</b><small>${esc(p.note)}</small></div>
        <span class="prov-state" id="state_${p.id}">키 없음</span>
      </div>
      <div class="prov-row">
        <input id="key_${p.id}" data-key="${p.id}" type="password" placeholder="${esc(p.keyPrefix)}…" autocomplete="off" spellcheck="false" aria-label="${esc(p.keyLabel)}" />
        <button class="btn sm ghost" data-reveal="${p.id}" type="button">보기</button>
        <button class="btn sm" data-test="${p.id}" type="button">연결 테스트</button>
      </div>
      <div class="prov-actions">
        <a class="prov-link" href="${p.keyUrl}" target="_blank" rel="noreferrer noopener">${icon('external')}키 발급</a>
        <span class="test-result" id="test_${p.id}" role="status"></span>
      </div>
      <details class="prov-adv">
        <summary>고급 · Base URL (프록시)</summary>
        <div class="prov-row"><input id="base_${p.id}" data-base="${p.id}" type="text" placeholder="${esc(p.baseUrl)}" spellcheck="false" aria-label="${esc(p.name)} Base URL" /></div>
      </details>
    </section>`).join('');
  PROVIDERS.forEach((p) => {
    els.keyInputs[p.id] = document.getElementById(`key_${p.id}`);
    els.baseInputs[p.id] = document.getElementById(`base_${p.id}`);
  });
}

function paintProviderState(pid) {
  const label = document.getElementById(`state_${pid}`);
  const val = (els.keyInputs[pid]?.value || '').trim();
  label.textContent = val ? (val.length > 8 ? `키 …${val.slice(-4)}` : '키 있음') : '키 없음';
  label.classList.toggle('on', !!val);
  label.closest('.prov')?.classList.toggle('connected', !!val);
}

export function setProviderResult(pid, text, ok) {
  const node = document.getElementById(`test_${pid}`);
  if (!node) return;
  node.textContent = text;
  node.className = `test-result ${ok === true ? 'ok' : ok === false ? 'err' : 'busy'}`;
}

function setRadio(group, btn) {
  if (!group || !btn) return;
  group.querySelectorAll('[role="radio"]').forEach((x) => {
    const on = x === btn;
    x.setAttribute('aria-checked', String(on));
    x.classList.toggle('on', on);
    x.tabIndex = on ? 0 : -1;
  });
}

function setSettingsTab(id) {
  els.settingsTabs.querySelectorAll('[data-stab]').forEach((b) => {
    b.classList.toggle('on', b.dataset.stab === id);
    b.setAttribute('aria-selected', String(b.dataset.stab === id));
    b.tabIndex = b.dataset.stab === id ? 0 : -1;
  });
  els.settingsModal.querySelectorAll('[data-stab-panel]').forEach((p) => { p.hidden = p.dataset.stabPanel !== id; });
}

export function openSettings(state, tab = 'conn') {
  S = state;
  const settings = state.settings;
  PROVIDERS.forEach((p) => {
    const cfg = settings.providers?.[p.id] || {};
    els.keyInputs[p.id].value = cfg.apiKey || '';
    els.keyInputs[p.id].type = 'password';
    els.baseInputs[p.id].value = cfg.baseUrl || DEFAULT_SETTINGS.providers[p.id].baseUrl;
    const rev = els.providerList.querySelector(`[data-reveal="${p.id}"]`);
    if (rev) rev.textContent = '보기';
    paintProviderState(p.id);
    setProviderResult(p.id, '', null);
  });
  els.demoToggle.checked = !!settings.demo;
  els.modelInput.value = settings.model || DEFAULT_SETTINGS.model;
  els.tempInput.value = settings.temperature ?? 0.8;
  els.tempValue.textContent = Number(settings.temperature ?? 0.8).toFixed(1);
  const sp = DEMO_SPEEDS.reduce((best, s) => (Math.abs(s.value - (settings.speed || 1)) < Math.abs(best.value - (settings.speed || 1)) ? s : best), DEMO_SPEEDS[1]);
  els.speedInput.value = String(sp.value);
  els.themeSeg.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.themeOpt === (settings.theme || 'dark')));
  previewTheme = null;
  els.reviewToggle.checked = settings.reviewLoop !== false;
  setRadio(els.keyStorageSeg, els.keyStorageSeg.querySelector(`[data-keystore="${settings.keyStorage === 'session' ? 'session' : 'local'}"]`));
  els.proxyUrl.value = '';
  els.proxyToken.value = '';
  fillModelOptions(settings.models);
  renderSettingsAgents(state);
  setSettingsTab(tab);
  openModal('settingsModal');
}

function modelOptionsForProvider(provider, current = '') {
  const list = MODELS.filter((m) => m.provider === provider);
  const known = list.some((m) => m.id === current);
  const extra = current && !known ? `<option value="${esc(current)}" selected>${esc(current)} (커스텀)</option>` : '';
  return [
    extra,
    ...list.map((m) => `<option value="${m.id}"${m.id === current ? ' selected' : ''}>${m.id} — ${esc(m.label)}</option>`),
    '<option value="__custom__">직접 입력…</option>',
  ].join('');
}

function toggleRowCustom(row) {
  const sel = row.querySelector('[data-field="model"]');
  const box = row.querySelector('.sa-custom');
  box.hidden = sel.value !== '__custom__';
  if (!box.hidden) box.querySelector('input')?.focus();
}

function renderSettingsAgents(state) {
  els.settingsAgentList.innerHTML = state.agents.map((a) => {
    const model = a.model || state.settings.model;
    const provider = providerOfModel(model);
    return `<div class="sa" data-agent-row="${esc(a.id)}">
      ${avatar(a)}
      <div class="sa-line">
        <input class="sa-name" data-field="name" type="text" value="${esc(a.name)}" maxlength="12" aria-label="${esc(a.name)} 이름" />
        <input class="sa-role" data-field="role" type="text" value="${esc(a.roleKo || a.role || '')}" maxlength="24" aria-label="${esc(a.name)} 역할" />
      </div>
      <div class="sa-line models">
        <select data-field="provider" aria-label="${esc(a.name)} 프로바이더">${PROVIDERS.map((p) => `<option value="${p.id}"${p.id === provider ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}</select>
        <select data-field="model" aria-label="${esc(a.name)} 모델">${modelOptionsForProvider(provider, model)}</select>
      </div>
      <div class="sa-custom" hidden><input type="text" list="modelOptions" placeholder="정확한 모델 ID" aria-label="${esc(a.name)} 커스텀 모델 ID" /></div>
      <details class="sa-mission">
        <summary>임무 · 시스템 프롬프트 <span>${a.system ? `${a.system.length.toLocaleString()}자` : '비어 있음'}</span></summary>
        <textarea data-field="system" rows="5" placeholder="이 에이전트가 어떤 관점으로 답할지 적어주세요.">${esc(a.system || '')}</textarea>
      </details>
    </div>`;
  }).join('');
}

function readSettingsAgents() {
  return [...els.settingsAgentList.querySelectorAll('[data-agent-row]')].map((row) => {
    const sel = row.querySelector('[data-field="model"]');
    const custom = row.querySelector('.sa-custom input')?.value.trim() || '';
    return {
      id: row.dataset.agentRow,
      name: row.querySelector('[data-field="name"]').value.trim(),
      roleKo: row.querySelector('[data-field="role"]').value.trim(),
      model: sel.value === '__custom__' ? custom : sel.value,
      system: row.querySelector('[data-field="system"]').value,
    };
  });
}

function readSettingsForm() {
  const providers = {};
  PROVIDERS.forEach((p) => {
    providers[p.id] = {
      apiKey: els.keyInputs[p.id].value.trim(),
      baseUrl: els.baseInputs[p.id].value.trim() || DEFAULT_SETTINGS.providers[p.id].baseUrl,
    };
  });
  return {
    providers,
    model: els.modelInput.value.trim() || DEFAULT_SETTINGS.model,
    demo: els.demoToggle.checked,
    temperature: Number(els.tempInput.value),
    speed: Number(els.speedInput.value) || 1,
    reviewLoop: els.reviewToggle.checked,
    keyStorage: els.keyStorageSeg.querySelector('[aria-checked="true"]')?.dataset.keystore || 'local',
    theme: els.themeSeg.querySelector('button.on')?.dataset.themeOpt || 'dark',
    agents: readSettingsAgents(),
  };
}

/* ---------------- 에이전트 ---------------- */
function currentAgentModel() {
  const sel = els.agentModelSelect.value;
  return sel === '__custom__' ? els.agentModelInput.value.trim() : sel;
}

function paintAgentModelHelp() {
  const picked = currentAgentModel();
  if (!picked) { els.agentModelHelp.textContent = `비우면 기본 모델(${S?.settings?.model || DEFAULT_SETTINGS.model})을 사용합니다.`; return; }
  const provider = providerById(providerOfModel(picked));
  const known = modelMeta(picked);
  const price = priceOf(picked);
  const keyNote = S && !hasKey(S.settings, provider.id) && hasAnyKey(S.settings)
    ? ` · ${provider.name} 키가 없어 실제로는 키가 있는 모델로 대체됩니다.` : '';
  const avail = S?.settings?.models?.[provider.id];
  const availNote = avail?.length && !avail.includes(picked) ? ' · ⚠ 연결 테스트 목록에 없는 모델입니다(404 가능)' : avail?.length ? ' · ✓ 이 키로 사용 가능' : '';
  els.agentModelHelp.textContent = `${provider.name}${known ? ` · ${known.label}` : ' · 직접 입력한 커스텀 ID'} · 1M 토큰당 $${price.in} / $${price.out}(추정)${keyNote}${availNote}`;
}

function fillAgentModelSelect(provider, currentModel = '') {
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
  els.agentModelInput.value = custom && !known ? (currentModel || '') : '';
  paintAgentModelHelp();
}

export function openAgentModal(agent) {
  const isEdit = !!agent;
  els.agentModalTitle.textContent = isEdit ? `${agent.name} 편집` : '새 에이전트';
  els.agentModalSub.textContent = isEdit ? (agent.id === leadId() ? '팀의 대장입니다. 계획과 최종 종합을 맡습니다.' : '이름·모델·임무를 바꾸면 다음 답변부터 적용됩니다.') : '팀에 새 전문가를 들입니다.';
  els.agentEmoji.value = agent?.emoji || '🤖';
  els.agentName.value = agent?.name || '';
  els.agentRole.value = agent?.roleKo || agent?.role || '';
  els.agentColor.value = safeColor(agent?.color, '#6ee7f9');
  els.agentStage.value = agent?.stage || 'create';
  els.agentSystem.value = agent?.system || '';
  els.agentPreview.textContent = els.agentEmoji.value;
  els.agentPreview.style.setProperty('--c', els.agentColor.value);
  const initialModel = agent?.model || S?.settings?.model || DEFAULT_SETTINGS.model;
  els.agentProvider.value = providerOfModel(initialModel);
  fillAgentModelSelect(els.agentProvider.value, initialModel);
  els.deleteAgentBtn.hidden = !isEdit || agent?.id === leadId();
  els.agentModal.dataset.editing = agent?.id || '';
  openModal('agentModal');
  setTimeout(() => els.agentName.focus(), 40);
}

function readAgentForm() {
  const role = els.agentRole.value.trim();
  return {
    id: els.agentModal.dataset.editing || '',
    emoji: els.agentEmoji.value.trim() || '🤖',
    name: els.agentName.value.trim().replace(/\s+/g, '_'),
    role: role || 'Agent',
    roleKo: role || '전문 에이전트',
    color: safeColor(els.agentColor.value, '#6ee7f9'),
    stage: els.agentStage.value || 'create',
    system: els.agentSystem.value.trim(),
    model: currentAgentModel(),
  };
}

/* ---------------- 채널 ---------------- */
export function openChannelModal(ch = null) {
  const edit = !!ch;
  els.channelTitle.textContent = edit ? '채널 편집' : '새 채널';
  els.saveChannelBtn.textContent = edit ? '저장' : '만들기';
  els.channelModal.dataset.editing = ch?.id || '';
  els.channelName.value = ch?.name || '';
  els.channelEmoji.value = ch?.emoji || '💬';
  const mode = ch?.mode || 'ops';
  els.channelMode.innerHTML = Object.entries(MODE_INFO).map(([id, m]) => `
    <button type="button" class="mode-opt" role="radio" data-mode="${id}" aria-checked="${id === mode}" tabindex="${id === mode ? 0 : -1}">
      <span class="mo-ico" aria-hidden="true">${esc(m.icon)}</span><span><b>${esc(m.label)}</b><span>${esc(m.desc)}</span></span>
    </button>`).join('');
  openModal('channelModal');
  setTimeout(() => els.channelName.focus(), 40);
}

function readChannelForm() {
  return {
    id: els.channelModal.dataset.editing || '',
    emoji: els.channelEmoji.value.trim() || '💬',
    name: els.channelName.value.trim(),
    mode: els.channelMode.querySelector('[aria-checked="true"]')?.dataset.mode || 'ops',
  };
}

/* ================================================================== */
/* PALETTE                                                             */
/* ================================================================== */
const palette = { items: [], filtered: [], index: 0 };

function paletteItems() {
  const items = [];
  S.channels.forEach((c) => items.push({ group: '채널', label: `${c.name}`, hint: (MODE_INFO[c.mode] || MODE_INFO.ops).label, ico: esc(c.emoji || '💬'), run: () => H.onSelectChannel?.(c.id) }));
  TABS.forEach((t) => items.push({ group: '보기', label: `${t.name} 보기`, hint: t.hint, ico: icon(t.icon), run: () => H.onTab?.(t.id) }));
  PRESETS.forEach((p) => items.push({ group: '빠른 시작', label: p.title, hint: p.desc, ico: esc(p.emoji), run: () => H.onPreset?.(p) }));
  S.agents.forEach((a) => items.push({ group: '지목', label: `@${a.name}`, hint: a.roleKo, ico: esc(a.emoji || '🤖'), run: () => { H.onTab?.('chat'); insertMention(a.name); } }));
  items.push(
    { group: '작업', label: '새 채널 만들기', ico: icon('plus'), run: () => openChannelModal() },
    { group: '작업', label: '에이전트 추가', ico: icon('users'), run: () => H.onAddAgentClick?.() },
    { group: '작업', label: '대화 내보내기 (.md)', ico: icon('download'), run: () => H.onExportChannel?.() },
    { group: '작업', label: '실행 현황 패널 열기/닫기', ico: icon('panel'), run: () => toggleInspector() },
    { group: '설정', label: 'API 연결 설정', ico: icon('key'), run: () => H.onOpenSettings?.('conn') },
    { group: '설정', label: '팀 구성 편집', ico: icon('users'), run: () => H.onOpenSettings?.('team') },
    { group: '설정', label: '라이트/다크 테마 전환', ico: icon('sun'), run: () => H.onThemeToggle?.() },
  );
  return items;
}

export function openPalette() {
  palette.items = paletteItems();
  palette.index = 0;
  els.paletteInput.value = '';
  paintPalette();
  openModal('paletteModal');
  setTimeout(() => els.paletteInput.focus(), 20);
}

function paintPalette() {
  const q = els.paletteInput.value.trim().toLowerCase();
  palette.filtered = palette.items.filter((it) => !q || `${it.label} ${it.hint || ''} ${it.group}`.toLowerCase().includes(q));
  if (!palette.filtered.length) { els.paletteList.innerHTML = '<div class="palette-empty">일치하는 명령이 없습니다.</div>'; return; }
  let group = '';
  els.paletteList.innerHTML = palette.filtered.map((it, i) => {
    const head = it.group !== group ? `<div class="pg">${esc(it.group)}</div>` : '';
    group = it.group;
    return `${head}<button type="button" class="pc${i === palette.index ? ' on' : ''}" role="option" data-pi="${i}"><span class="pc-ico">${it.ico}</span><span>${esc(it.label)}</span>${it.hint ? `<span class="pc-hint">${esc(it.hint)}</span>` : ''}</button>`;
  }).join('');
}

function markPalette() {
  els.paletteList.querySelectorAll('[data-pi]').forEach((b) => b.classList.toggle('on', Number(b.dataset.pi) === palette.index));
  els.paletteList.querySelector('.pc.on')?.scrollIntoView({ block: 'nearest' });
}

function onPaletteKey(e) {
  const n = palette.filtered.length;
  if (e.key === 'ArrowDown') { e.preventDefault(); if (n) { palette.index = (palette.index + 1) % n; markPalette(); } }
  else if (e.key === 'ArrowUp') { e.preventDefault(); if (n) { palette.index = (palette.index - 1 + n) % n; markPalette(); } }
  else if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); runPalette(palette.index); }
}

function runPalette(i) {
  const it = palette.filtered[i];
  if (!it) return;
  closeModal('paletteModal');
  setTimeout(() => it.run(), 10);
}

/* ================================================================== */
/* THEME / TOAST                                                       */
/* ================================================================== */
export function setTheme(theme) {
  const t = theme === 'light' ? 'light' : 'dark';
  document.documentElement.dataset.theme = t;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t === 'light' ? '#f6f6f8' : '#09090b');
}

export function toast(text, kind = 'ok') {
  const t = document.createElement('div');
  t.className = `toast ${kind}`;
  t.setAttribute('role', 'status');
  t.innerHTML = `${icon(kind === 'err' ? 'warn' : kind === 'info' ? 'info' : 'check')}<span>${esc(text)}</span>`;
  els.toasts.appendChild(t);
  while (els.toasts.children.length > 3) els.toasts.firstElementChild.remove();
  setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 220); }, kind === 'err' ? 3600 : 2200);
}
