/**
 * app.js — 진입점. 상태(store) · 화면(ui) · 엔진(engine/demo)을 연결합니다.
 *
 *  1) localStorage 에서 상태를 복원한다.
 *  2) UI 핸들러(보내기, 채널, 보기, 설정, 브리프, 산출물 …)를 정의한다.
 *  3) 엔진 이벤트를 받아 채널 상태·화면·사용량·산출물·실행 통계를 갱신한다.
 *
 * v4 변경점
 *  - 병렬 스트리밍: 말하는 중인 메시지를 agentId 별로 추적(live Map) — 브레인스토밍·@all 동시 실행 지원.
 *  - 실행 통계: 실행마다 소요 시간·호출·토큰·추정 비용을 모아 최종 결과물 카드와 실행 현황에 표시.
 *  - 백그라운드 실행: 작업 중에도 다른 채널을 둘러볼 수 있고, 돌아오면 진행 상황이 그대로 보입니다.
 *  - 알림(notice)·오류도 대화에 저장되며, 실패하면 '다시 시도' 버튼으로 같은 요청을 재실행합니다.
 */

import {
  load, save, reset, newChannel, uid, download, addUsage, sanitizeName,
  exportChannelMarkdown, exportBackup, importBackup, blankUsage,
} from './js/store.js';
import { initUI } from './js/ui.js';
import { runLive, resolveModel } from './js/engine.js';
import { runDemo } from './js/demo.js';
import { testKey } from './js/llm.js';
import {
  STAGES, hasAnyKey, providerName, leadOf, priceOf, ATTACH_LIMITS, providerOfModel,
} from './js/config.js';

const state = load();
const UI_PREF_KEY = 'awr.ui';
const prefs = readPrefs();

let ui;
let controller = null;
let running = null;          // 지금 실행 중인 채널
const live = new Map();      // agentId → 스트리밍 중인 메시지
let saveTimer = null;
let clockTimer = null;
let pendingArtifactTitle = '';
let saveWarned = false;
let draftFiles = [];         // 입력창에 붙인 첨부 [{name, chars, text}]

const channel = () => state.channels.find((c) => c.id === state.activeChannelId) || state.channels[0];
const isActive = (ch) => ch && ch.id === state.activeChannelId;
const useDemo = () => state.settings.demo || !hasAnyKey(state.settings);

/* ------------------------------------------------------------------ */
ui = initUI({
  onSend: send,
  onStop: stop,
  onSelectChannel: selectChannel,
  onTab: setTab,
  onSaveChannel: saveChannel,
  onPreset: (preset) => {
    const ops = state.channels.find((c) => c.mode === 'ops') || channel();
    if (ops.id !== state.activeChannelId) selectChannel(ops.id);
    setTab('chat');
    ui.setDraft(preset.prompt);
  },
  onAddAgentClick: () => ui.openAgentModal(null),
  onEditAgentClick: (id) => ui.openAgentModal(state.agents.find((a) => a.id === id)),
  onQuickModel: quickSwitchModel,
  onSaveAgent: saveAgent,
  onDeleteAgent: deleteAgent,
  onOpenSettings: (tab) => ui.openSettings(state, tab || 'conn'),
  onSaveSettings: saveSettings,
  onTestKey: testKeyHandler,
  onResetAll: resetAll,
  onCopy: copyText,
  onDownload: downloadMessage,
  onOpenArtifactById: openArtifactById,
  onCopyArtifact: (art) => copyText(art?.text || ''),
  onDownloadArtifact: downloadArtifact,
  onDeleteArtifact: deleteArtifact,
  onSaveMemo: saveMemo,
  onResetUsage: resetUsage,
  onThemeToggle: toggleTheme,
  onRerun: rerun,
  onExportChannel: exportChannel,
  onClearChannel: clearChannel,
  onDeleteChannel: deleteChannel,
  onExportBackup: exportBackupHandler,
  onImportBackup: importBackupHandler,
  onInspectorToggle: (open, overlay) => { if (!overlay) { prefs.inspector = open; writePrefs(); } },
  onAttach: attachFiles,
  onRemoveAttach: (i) => { draftFiles.splice(i, 1); ui.renderAttachments(draftFiles); },
  onClearMemory: clearMemory,
});
ui.fillModelOptions(state.settings.models);

ui.renderAll(state);
ui.setView(state.view);
ui.setBusy(false);
ui.toggleInspector(window.innerWidth > 1280 && prefs.inspector !== false, { silent: true });

/* ------------------------------------------------------------------ */
/* 보기 / 채널                                                          */
/* ------------------------------------------------------------------ */
function setTab(id) {
  state.view = id;
  ui.renderTabs(state);
  if (id === 'workroom') ui.renderArtifacts(state);
  if (id === 'agents') ui.renderAgentStatus(state);
  if (id === 'memo') ui.renderMemo(state);
  ui.setView(id);
  if (id === 'chat') ui.focusInput();
  scheduleSave();
}

function selectChannel(id) {
  if (id === state.activeChannelId) { setTab('chat'); return; }
  state.activeChannelId = id;
  ui.renderAll(state);
  ui.setView(state.view);
  ui.setBusy(!!running, { here: isActive(running) });
  if (state.view === 'chat') ui.focusInput();
  scheduleSave();
}

function saveChannel(form) {
  if (!form.name) { ui.toast('채널 이름을 입력하세요', 'err'); return; }
  if (form.id) {
    const ch = state.channels.find((c) => c.id === form.id);
    if (!ch) return;
    if (ch._busy && ch.mode !== form.mode) { ui.toast('작업 중에는 모드를 바꿀 수 없습니다', 'err'); return; }
    Object.assign(ch, { name: form.name, emoji: form.emoji, mode: form.mode });
    ui.closeModal('channelModal');
    ui.renderAll(state);
    ui.setView(state.view);
    ui.setBusy(!!running, { here: isActive(running) });
    ui.toast('채널을 수정했습니다');
  } else {
    const ch = newChannel({ name: form.name, emoji: form.emoji, mode: form.mode });
    state.channels.push(ch);
    ui.closeModal('channelModal');
    selectChannel(ch.id);
    setTab('chat');
    ui.toast(`${form.name} 채널을 만들었습니다`);
  }
  persist();
}

async function deleteChannel() {
  const ch = channel();
  if (state.channels.length <= 1) { ui.toast('채널은 하나 이상 있어야 합니다', 'err'); return; }
  if (ch._busy) { ui.toast('작업 중인 채널은 삭제할 수 없습니다. 먼저 중지하세요.', 'err'); return; }
  const ok = await ui.confirm({
    title: `'${ch.name}' 채널 삭제`,
    body: `대화 ${ch.messages.length}개와 산출물 ${(ch.artifacts || []).length}개가 함께 삭제됩니다. 되돌릴 수 없습니다.`,
    ok: '삭제', danger: true,
  });
  if (!ok) return;
  state.channels = state.channels.filter((c) => c.id !== ch.id);
  state.activeChannelId = state.channels[0].id;
  persist();
  ui.renderAll(state);
  ui.setView(state.view);
  ui.setBusy(!!running, { here: isActive(running) });
  ui.toast('채널을 삭제했습니다');
}

async function clearChannel() {
  const ch = channel();
  if (ch._busy) { ui.toast('작업 중에는 비울 수 없습니다', 'err'); return; }
  if (!ch.messages.length) { ui.toast('이미 비어 있습니다', 'info'); return; }
  const ok = await ui.confirm({
    title: '대화 비우기',
    body: `'${ch.name}'의 대화 ${ch.messages.length}개를 지웁니다.\n산출물·브리프·사용량 기록은 그대로 남습니다.`,
    ok: '비우기', danger: true,
  });
  if (!ok) return;
  Object.assign(ch, { messages: [], plan: [], stages: {}, lastRun: null, planParallel: false });
  persist();
  ui.renderAll(state);
  ui.setView(state.view);
  ui.toast('대화를 비웠습니다');
}

function exportChannel() {
  const ch = channel();
  if (!ch.messages.length) { ui.toast('내보낼 대화가 없습니다', 'info'); return; }
  const stamp = new Date().toISOString().slice(0, 10);
  download(`${sanitizeName(ch.name)}_대화_${stamp}.md`, exportChannelMarkdown(ch, state.agents));
  ui.toast('대화를 내보냈습니다');
}

/* ------------------------------------------------------------------ */
/* 보내기                                                              */
/* ------------------------------------------------------------------ */
function parseMention(text) {
  const tokens = text.match(/@[0-9A-Za-z가-힣_]+/g) || [];
  for (const tok of tokens) {
    const agent = state.agents.find((a) => a.name === tok.slice(1));
    if (agent) return agent;
  }
  return null;
}

async function send(text, { files = null } = {}) {
  const typed = String(text || '').trim();
  const attached = files || draftFiles;
  if (!typed && !attached.length) return;
  if (running) {
    ui.toast(`'${running.name}' 채널에서 작업 중입니다. 끝나거나 중지한 뒤 보내세요.`, 'info');
    return;
  }

  const ch = channel();
  const history = ch.messages.filter((m) => m.role !== 'notice');
  const base = typed || '첨부 파일을 검토하고 핵심을 정리해 주세요.';
  // 첨부는 이번 요청의 본문에 붙여 모든 담당에게 전달합니다(저장은 파일 이름·길이만).
  const prompt = attached.length
    ? `${base}\n\n${attached.map((f) => `[첨부 파일: ${f.name}]\n\"\"\"\n${f.text}\n\"\"\"`).join('\n\n')}`
    : base;
  const mention = parseMention(typed);
  const all = /@all(?![0-9A-Za-z가-힣_])/i.test(typed);
  const demo = useDemo();

  // 이전 실행의 '다시 시도' 버튼은 정리합니다.
  ch.messages.forEach((m) => { if (m.retry) { m.retry = false; ui.refreshMessage(m); } });

  const userMsg = {
    id: uid('m'), role: 'user', text: typed, kind: 'msg', ts: Date.now(),
    ...(attached.length ? { attachments: attached.map((f) => ({ name: f.name, chars: f.chars })) } : {}),
  };
  ch.messages.push(userMsg);
  ch._lastFiles = attached.slice();
  draftFiles = [];
  ui.renderAttachments(draftFiles);
  Object.assign(ch, {
    plan: [], planParallel: false, stages: {}, lastPrompt: typed, updatedAt: Date.now(),
    _busy: true, _status: '시작하는 중…', _stageCount: {},
    _run: { startedAt: Date.now(), calls: 0, in: 0, out: 0, cost: 0, byAgent: {}, demo },
  });
  pendingArtifactTitle = '';
  running = ch;
  live.clear();

  ui.appendMessage(userMsg);
  ui.scrollBottom(true);
  ui.clearDraft();
  ui.setBusy(true, { here: true });
  ui.renderChannels(state);
  ui.renderHeader(state);
  ui.renderInspector(ch);
  startClock();
  persist();

  if (!demo) preflightModels(ch);

  controller = new AbortController();
  const engine = demo ? runDemo : runLive;
  let endReason = 'done';
  ui.announce('작업을 시작했습니다');

  try {
    await engine({
      prompt, mention, all,
      mode: ch.mode || 'ops',
      agents: state.agents,
      settings: state.settings,
      memo: ch.memo,
      memory: ch.memory,
      history,
      signal: controller.signal,
      emit: (ev) => {
        if (ev.type === 'end') endReason = ev.reason;
        try { handleEvent(ev, ch); } catch (err) { console.error('[war-room] 이벤트 처리 오류', ev, err); }
      },
    });
  } catch (e) {
    console.error('[war-room] 엔진 오류', e);
    endReason = 'error';
    addNotice(ch, `실행 중 오류: ${e.message || e}`, 'error');
  } finally {
    finishRun(ch, endReason);
  }
}

function stop() {
  if (controller) controller.abort();
}

function rerun() {
  const ch = channel();
  if (!ch.lastPrompt && !ch._lastFiles?.length) { ui.toast('다시 실행할 요청이 없습니다', 'info'); return; }
  if (running) { ui.toast('작업이 끝난 뒤 다시 실행하세요', 'info'); return; }
  setTab('chat');
  send(ch.lastPrompt, { files: ch._lastFiles || [] });
}

function finishRun(ch, reason) {
  // 아직 열려 있는 말풍선을 닫습니다(중지·오류).
  live.forEach((m) => {
    m.streaming = false;
    if (reason === 'aborted') m.interrupted = true;
    if (isActive(ch)) ui.endStreaming(m);
  });
  live.clear();

  const run = ch._run || { startedAt: Date.now(), calls: 0, in: 0, out: 0, cost: 0, byAgent: {} };
  const ms = Date.now() - run.startedAt;
  const status = reason === 'done' ? 'done' : reason === 'aborted' ? 'aborted' : 'error';
  ch.lastRun = {
    startedAt: run.startedAt, endedAt: Date.now(), ms,
    calls: run.calls, in: run.in, out: run.out, cost: run.cost,
    agents: Object.keys(run.byAgent).length, status, demo: !!run.demo,
  };

  const fin = [...ch.messages].reverse().find((m) => m.kind === 'final' && m.ts >= run.startedAt);
  if (fin) {
    fin.stats = { ms, in: run.in, out: run.out, cost: run.cost, demo: !!run.demo };
    if (isActive(ch)) ui.refreshMessage(fin);
  }

  if (status === 'error') {
    const lastErr = [...ch.messages].reverse().find((m) => m.role === 'notice' && m.level === 'error' && m.ts >= run.startedAt);
    if (lastErr) { lastErr.retry = true; if (isActive(ch)) ui.refreshMessage(lastErr); }
    else addNotice(ch, '작업이 중간에 멈췄습니다.', 'error', { retry: true });
  } else if (status === 'aborted') {
    addNotice(ch, '작업을 중지했습니다. 받은 내용까지만 남겨 두었습니다.', 'info', { retry: true });
  }

  // 단계·배분 정리
  Object.keys(ch.stages || {}).forEach((k) => {
    if (ch.stages[k] === 'active') {
      if (status === 'done') ch.stages[k] = 'done';
      else delete ch.stages[k];
    }
  });
  (ch.plan || []).forEach((p) => {
    if (p.status === 'active') p.status = status === 'done' ? 'done' : status === 'aborted' ? 'idle' : 'error';
  });

  Object.assign(ch, { _run: null, _busy: false, _status: '', _stageCount: null, updatedAt: Date.now() });
  state.agents.forEach((a) => { a._busy = false; });
  running = null;
  controller = null;
  stopClock();

  ui.setBusy(false);
  ui.renderChannels(state);
  ui.renderAgents(state);
  ui.renderHeader(state);
  ui.renderTabs(state);
  if (isActive(ch)) ui.renderInspector(ch);
  ui.renderArtifacts(state);
  if (state.view === 'agents') ui.renderAgentStatus(state);
  persist();
  ui.announce(status === 'done' ? `작업 완료 · ${(ms / 1000).toFixed(0)}초` : status === 'aborted' ? '작업을 중지했습니다' : '작업 중 오류가 발생했습니다');
  console.info(`[war-room] ${ch.name} · ${(ms / 1000).toFixed(1)}s · ${status} · ${run.demo ? 'demo' : 'live'} · calls ${run.calls}`);
}

/* ------------------------------------------------------------------ */
/* 엔진 이벤트 → 상태·화면                                              */
/* ------------------------------------------------------------------ */
function handleEvent(ev, ch) {
  const here = isActive(ch);
  switch (ev.type) {
    case 'status':
      ch._status = ev.text;
      if (here) { ui.renderHeader(state); ui.renderInspector(ch); }
      break;

    case 'stage': {
      if (!ch.stages) ch.stages = {};
      const cnt = ch._stageCount || (ch._stageCount = {});
      if (ev.status === 'active') {
        cnt[ev.id] = (cnt[ev.id] || 0) + 1;
        const idx = STAGES.findIndex((s) => s.id === ev.id);
        STAGES.slice(0, Math.max(0, idx)).forEach((s) => { if (!ch.stages[s.id]) ch.stages[s.id] = 'done'; });
        ch.stages[ev.id] = 'active';
      } else {
        cnt[ev.id] = Math.max(0, (cnt[ev.id] || 1) - 1);
        if (!cnt[ev.id]) ch.stages[ev.id] = 'done';
      }
      if (here) ui.renderInspector(ch);
      break;
    }

    case 'plan':
      ch.plan = (ev.steps || []).map((s) => ({ agentId: s.agentId, task: s.task, model: s.model || '', status: 'idle' }));
      ch.planParallel = !!ev.parallel;
      pendingArtifactTitle = ev.artifactTitle || '';
      if (here) { ui.renderInspector(ch); if (ch.plan.length > 1) ui.announce(`계획 완료 · ${ch.plan.length}명에게 배분`); }
      break;

    case 'plan-add':
      (ev.steps || []).forEach((s) => ch.plan.push({ agentId: s.agentId, task: s.task, model: s.model || '', status: 'idle', revision: !!s.revision }));
      if (here) { ui.renderInspector(ch); ui.announce('검수 의견을 반영하는 수정 라운드를 시작합니다'); }
      break;

    case 'memory': {
      ch.memory = { text: ev.text, uptoId: ev.uptoId, count: ev.count || 0 };
      addNotice(ch, `앞선 대화 ${ev.count || 0}개를 요약해 팀 기억에 보관했습니다. 브리프 보기에서 확인할 수 있습니다.`, 'info');
      if (here && state.view === 'memo') ui.renderMemo(state);
      scheduleSave();
      break;
    }

    case 'agent-start': {
      const agent = state.agents.find((a) => a.id === ev.agentId);
      const msg = {
        id: uid('m'), role: 'agent', agentId: ev.agentId, kind: ev.kind || 'msg',
        text: '', ts: Date.now(), streaming: true,
        model: ev.model || agent?.model || state.settings.model || '',
        provider: ev.provider || '',
        ...(ev.revision ? { revision: true } : {}),
      };
      ch.messages.push(msg);
      live.set(ev.agentId, msg);
      if (agent) agent._busy = true;
      if (msg.kind === 'msg') markPlan(ch, ev.agentId, 'active');
      if (here) { ui.appendMessage(msg); ui.renderInspector(ch); }
      ui.renderAgents(state);
      break;
    }

    case 'agent-delta': {
      const m = live.get(ev.agentId);
      if (!m) break;
      m.text = ev.full ?? `${m.text}${ev.delta || ''}`;
      if (here) ui.updateStreaming(m);
      break;
    }

    case 'agent-end': {
      const m = live.get(ev.agentId);
      if (m) {
        live.delete(ev.agentId);
        m.streaming = false;
        if (ev.aborted) m.interrupted = true;
        else if (ev.ok === false) m.failed = true;
        if (m.kind === 'final' && ev.ok !== false && m.text.trim()) { addArtifact(ch, m); ui.announce('최종 결과물이 준비되었습니다'); }
        if (here) ui.endStreaming(m);
      }
      const agent = state.agents.find((a) => a.id === ev.agentId);
      if (agent) agent._busy = false;
      if (!m || m.kind === 'msg') {
        markPlan(ch, ev.agentId, ev.ok === false ? (ev.aborted ? 'idle' : 'error') : 'done');
      }
      ui.renderAgents(state);
      if (here) ui.renderInspector(ch);
      if (here && state.view === 'agents') ui.renderAgentStatus(state);
      scheduleSave();
      break;
    }

    case 'usage': {
      const u = ev.usage || {};
      const model = ev.model || '';
      addUsage(ch, ev.agentId, { ...u, model });
      const run = ch._run;
      if (run) {
        const price = priceOf(model);
        run.calls += 1;
        run.in += u.in || 0;
        run.out += u.out || 0;
        run.cost += ((u.in || 0) / 1e6) * price.in + ((u.out || 0) / 1e6) * price.out;
        run.byAgent[ev.agentId] = true;
      }
      // 같은 에이전트가 두 번(처음 + 수정본) 나올 수 있으므로 가장 최근에 시작한 항목에 붙입니다.
      const item = (ch.plan || [])
        .filter((p) => p.agentId === ev.agentId && p.startedAt)
        .sort((a, b) => b.startedAt - a.startedAt)[0];
      if (item) { item.in = (item.in || 0) + (u.in || 0); item.out = (item.out || 0) + (u.out || 0); }
      if (here) {
        ui.renderInspector(ch);
        if (state.view === 'agents') ui.renderAgentStatus(state);
      }
      scheduleSave();
      break;
    }

    case 'notice':
      addNotice(ch, ev.text, ev.level || 'warn');
      break;

    case 'error': {
      const msg = String(ev.message || '오류가 발생했습니다');
      const fix = /키|key|401|403|데모 모드/i.test(msg) ? 'settings' : '';
      addNotice(ch, msg, ev.soft ? 'warn' : 'error', fix ? { fix } : {});
      if (ev.agentId) markPlan(ch, ev.agentId, 'error');
      ui.announce(msg);
      break;
    }

    case 'end':
      break;

    default:
      console.warn('[war-room] 알 수 없는 이벤트', ev);
  }
}

function markPlan(ch, agentId, status) {
  const plan = ch.plan || [];
  let item;
  if (status === 'active') item = plan.find((p) => p.agentId === agentId && p.status === 'idle');
  else item = plan.find((p) => p.agentId === agentId && p.status === 'active') || (status === 'error' ? plan.find((p) => p.agentId === agentId && p.status !== 'done') : null);
  if (!item) return;
  if (status === 'active') item.startedAt = Date.now();
  else if (item.startedAt) item.ms = Date.now() - item.startedAt;
  item.status = status;
  if (isActive(ch)) ui.renderInspector(ch);
}

function addNotice(ch, text, level = 'warn', extra = {}) {
  const msg = { id: uid('n'), role: 'notice', level, text, ts: Date.now(), ...extra };
  ch.messages.push(msg);
  if (isActive(ch)) ui.appendMessage(msg);
  scheduleSave();
  return msg;
}

function addArtifact(ch, msg) {
  const text = String(msg.text || '');
  const kind = /```/.test(text) ? 'code' : 'doc';
  const head = text.match(/^\s*#{1,3}\s+(.+)$/m)?.[1]?.replace(/[*_`]/g, '').trim();
  const fallback = head && !/^최종 결과물$|^정리$/.test(head)
    ? head
    : `${ch.name} · ${new Date().toLocaleDateString('ko-KR', { month: 'numeric', day: 'numeric' })} ${ch.mode === 'board' ? '아이디어 정리' : '최종안'}`;
  const title = (pendingArtifactTitle || fallback).slice(0, 48);
  const art = {
    id: uid('art'), title, kind, agentId: msg.agentId, text,
    sourceMsgId: msg.id, createdAt: Date.now(),
  };
  if (!ch.artifacts) ch.artifacts = [];
  ch.artifacts.push(art);
  msg.artifactId = art.id;
  msg.title = title;
  pendingArtifactTitle = '';
  ui.renderTabs(state);
  ui.renderChannels(state);
  ui.renderArtifacts(state);
  ui.toast('산출물에 저장했습니다');
}

/* ------------------------------------------------------------------ */
/* 첨부 · 모델 점검 · 기억                                              */
/* ------------------------------------------------------------------ */
async function attachFiles(files) {
  const { files: maxFiles, perFile, total, exts } = ATTACH_LIMITS;
  for (const f of files) {
    if (draftFiles.length >= maxFiles) { ui.toast(`첨부는 ${maxFiles}개까지입니다`, 'err'); break; }
    const ext = String(f.name.split('.').pop() || '').toLowerCase();
    const textLike = exts.includes(ext) || /^text\//.test(f.type) || f.type === 'application/json';
    if (!textLike) { ui.toast(`${f.name} — 텍스트 파일만 첨부할 수 있습니다 (.txt .md .csv .json …)`, 'err'); continue; }
    if (f.size > perFile * 4) { ui.toast(`${f.name} — 파일이 너무 큽니다`, 'err'); continue; }
    // eslint-disable-next-line no-await-in-loop
    let text = await f.text();
    let note = '';
    if (text.length > perFile) { text = text.slice(0, perFile); note = ' (앞부분만)'; }
    const used = draftFiles.reduce((n, x) => n + x.chars, 0);
    if (used + text.length > total) { ui.toast(`첨부 합계는 ${total.toLocaleString()}자까지입니다`, 'err'); continue; }
    draftFiles.push({ name: f.name, chars: text.length, text });
    if (note) ui.toast(`${f.name}${note} — ${perFile.toLocaleString()}자까지만 첨부했습니다`, 'info');
  }
  ui.renderAttachments(draftFiles);
  ui.focusInput();
}

/** 연결 테스트로 받은 모델 목록에 없는 배정이 있으면 실행 전에 알립니다(404 예방). */
function preflightModels(ch) {
  const lists = state.settings.models || {};
  const missing = [];
  state.agents.forEach((a) => {
    const r = resolveModel(a.model, state.settings);
    const list = lists[providerOfModel(r.model)];
    if (list?.length && !list.includes(r.model)) missing.push(`${a.name}(${r.model})`);
  });
  if (missing.length) {
    addNotice(ch, `연결 테스트 목록에 없는 모델이 배정되어 있습니다: ${missing.join(', ')}. 404 오류가 나면 팀 현황에서 모델을 바꾸세요.`, 'warn', { fix: 'settings' });
  }
}

async function clearMemory() {
  const ch = channel();
  if (!ch.memory) return;
  const ok = await ui.confirm({ title: '팀 기억 지우기', body: '요약된 앞선 대화를 지웁니다. 다음 실행부터는 최근 대화만 맥락으로 씁니다(대화가 길면 다시 요약됩니다).', ok: '지우기', danger: true });
  if (!ok) return;
  ch.memory = null;
  persist();
  ui.renderMemo(state);
  ui.renderInspector(ch);
  ui.toast('팀 기억을 지웠습니다');
}

/* ------------------------------------------------------------------ */
/* 저장                                                                */
/* ------------------------------------------------------------------ */
function persist() {
  clearTimeout(saveTimer);
  if (!save(state) && !saveWarned) {
    saveWarned = true;
    ui.toast('브라우저 저장 공간이 가득 찼습니다. 오래된 채널을 정리하거나 백업 후 비워 주세요.', 'err');
  }
}

function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(persist, 500);
}

function startClock() {
  stopClock();
  clockTimer = setInterval(() => { if (running && isActive(running)) ui.renderClock(running); }, 200);
}
function stopClock() { clearInterval(clockTimer); clockTimer = null; }

function readPrefs() {
  try { return JSON.parse(localStorage.getItem(UI_PREF_KEY) || '{}') || {}; } catch { return {}; }
}
function writePrefs() {
  try { localStorage.setItem(UI_PREF_KEY, JSON.stringify(prefs)); } catch { /* noop */ }
}

/* ------------------------------------------------------------------ */
/* 브리프 / 사용량                                                      */
/* ------------------------------------------------------------------ */
function saveMemo(memo) {
  const ch = channel();
  ch.memo = { brief: memo.brief.trim(), rules: memo.rules.trim() };
  persist();
  ui.renderTabs(state);
  ui.toast('브리프를 저장했습니다');
}

async function resetUsage() {
  const ch = channel();
  const ok = await ui.confirm({ title: '사용량 초기화', body: `'${ch.name}' 채널의 호출·토큰·비용 기록을 0으로 되돌립니다.`, ok: '초기화', danger: true });
  if (!ok) return;
  ch.usage = blankUsage();
  persist();
  ui.renderAgentStatus(state);
  ui.renderInspector(ch);
  ui.toast('사용량을 초기화했습니다');
}

/* ------------------------------------------------------------------ */
/* 테마                                                                */
/* ------------------------------------------------------------------ */
function toggleTheme(theme) {
  const next = theme || (state.settings.theme === 'light' ? 'dark' : 'light');
  state.settings.theme = next;
  ui.setTheme(next);
  persist();
}

/* ------------------------------------------------------------------ */
/* 에이전트 관리                                                        */
/* ------------------------------------------------------------------ */
const NAME_RE = /^[0-9A-Za-z가-힣_]+$/;

function validateName(name, id) {
  if (!name) return '이름을 입력하세요';
  if (!NAME_RE.test(name)) return '이름은 한글·영문·숫자·_ 만 쓸 수 있습니다 (@멘션용)';
  if (name.toLowerCase() === 'all') return "'all'은 전원 호출용 예약어입니다";
  if (state.agents.some((a) => a.name === name && a.id !== id)) return `'${name}' 이름의 에이전트가 이미 있습니다`;
  return '';
}

function saveAgent(form) {
  const err = validateName(form.name, form.id);
  if (err) { ui.toast(err, 'err'); return; }
  if (form.id) {
    const a = state.agents.find((x) => x.id === form.id);
    if (!a) return;
    Object.assign(a, {
      name: form.name, emoji: form.emoji, role: form.role, roleKo: form.roleKo,
      color: form.color, system: form.system, stage: form.stage || a.stage, model: form.model || '',
    });
    ui.toast(`${form.name} 수정 완료`);
  } else {
    state.agents.push({
      id: uid('ag'), name: form.name, emoji: form.emoji, role: form.role, roleKo: form.roleKo,
      color: form.color, stage: form.stage || 'create', model: form.model || '',
      system: form.system || `너는 팀의 '${form.name}'다. ${form.roleKo} 역할로 참여하며, 다른 팀원과 @멘션으로 협업한다.`,
      online: true,
    });
    ui.toast(`${form.name} 합류`);
  }
  persist();
  ui.closeModal('agentModal');
  rerenderKeepView();
}

/** 팀 현황 카드에서 모델만 바로 바꿀 때 */
function quickSwitchModel(id, model) {
  const a = state.agents.find((x) => x.id === id);
  if (!a || !model) return;
  a.model = model;
  persist();
  rerenderKeepView();
  ui.toast(`${a.name} → ${model}`);
}

async function deleteAgent(id) {
  const a = state.agents.find((x) => x.id === id);
  if (!a) return;
  const lead = leadOf(state.agents);
  if (lead && a.id === lead.id) { ui.toast(`${a.name}은(는) 대장이라 삭제할 수 없습니다`, 'err'); return; }
  if (running) { ui.toast('작업 중에는 팀 구성을 바꿀 수 없습니다', 'err'); return; }
  const ok = await ui.confirm({ title: `${a.name} 삭제`, body: `'${a.name}'을(를) 팀에서 뺍니다. 지난 대화 기록은 그대로 남습니다.`, ok: '삭제', danger: true });
  if (!ok) return;
  state.agents = state.agents.filter((x) => x.id !== id);
  persist();
  ui.closeModal('agentModal');
  rerenderKeepView();
  ui.toast(`${a.name} 삭제 완료`);
}

function rerenderKeepView() {
  ui.renderAll(state);
  ui.setView(state.view);
  ui.setBusy(!!running, { here: isActive(running) });
}

/* ------------------------------------------------------------------ */
/* 설정                                                                */
/* ------------------------------------------------------------------ */
function saveSettings(form) {
  // 팀 구성 행 검증(이름 중복·형식)
  const rows = form.agents || [];
  const names = new Set();
  for (const row of rows) {
    const a = state.agents.find((x) => x.id === row.id);
    const name = row.name || a?.name || '';
    if (!NAME_RE.test(name) || name.toLowerCase() === 'all') { ui.toast(`'${name}' — 이름은 한글·영문·숫자·_ 만 쓸 수 있습니다`, 'err'); return; }
    if (names.has(name)) { ui.toast(`'${name}' 이름이 중복됩니다`, 'err'); return; }
    names.add(name);
  }
  if (running && rows.some((r) => { const a = state.agents.find((x) => x.id === r.id); return a && r.model && r.model !== a.model; })) {
    ui.toast('작업 중에는 모델 배정을 바꿀 수 없습니다', 'err');
    return;
  }

  const hadKey = hasAnyKey(state.settings);
  Object.assign(state.settings, {
    providers: form.providers, model: form.model, demo: !!form.demo,
    temperature: form.temperature, speed: form.speed, theme: form.theme,
    reviewLoop: form.reviewLoop !== false, keyStorage: form.keyStorage === 'session' ? 'session' : 'local',
  });

  rows.forEach((row) => {
    const a = state.agents.find((x) => x.id === row.id);
    if (!a) return;
    if (row.name) a.name = row.name;
    if (row.roleKo) a.roleKo = row.roleKo;
    if (row.model) a.model = row.model;
    if (typeof row.system === 'string') a.system = row.system;
  });

  if (!hadKey && hasAnyKey(state.settings) && state.settings.demo) {
    state.settings.demo = false;
    ui.toast('API 키를 저장하고 라이브 모드로 전환했습니다');
  } else {
    ui.toast(useDemo() ? '저장했습니다 · 데모 모드' : '저장했습니다 · 라이브');
  }

  persist();
  ui.closeModal('settingsModal');
  ui.setTheme(state.settings.theme);
  rerenderKeepView();
}

async function testKeyHandler({ provider, apiKey, baseUrl }) {
  if (!apiKey) { ui.setProviderResult(provider, 'API 키를 입력하세요', false); return; }
  ui.setProviderResult(provider, '확인 중…', null);
  try {
    const { count, ids } = await testKey({ provider, apiKey, baseUrl });
    if (ids?.length) {
      state.settings.models = { ...(state.settings.models || {}), [provider]: ids };
      ui.fillModelOptions(state.settings.models);
      persist();
    }
    const assigned = [...new Set(state.agents.map((a) => a.model || state.settings.model).filter((m) => providerOfModel(m) === provider))];
    const missing = ids?.length ? assigned.filter((m) => !ids.includes(m)) : [];
    ui.setProviderResult(
      provider,
      `연결 성공 · 모델 ${count}개${missing.length ? ` · ⚠ 배정된 ${missing.join(', ')} 은(는) 이 키 목록에 없음` : assigned.length ? ' · 배정된 모델 모두 사용 가능' : ''}`,
      !missing.length,
    );
  } catch (e) {
    ui.setProviderResult(provider, e.message || `${providerName(provider)} 연결 실패`, false);
  }
}

async function resetAll() {
  const ok = await ui.confirm({
    title: '모든 데이터 초기화',
    body: '저장된 API 키, 에이전트 설정, 모든 채널과 산출물이 이 브라우저에서 삭제됩니다. 되돌릴 수 없습니다.\n필요하면 먼저 백업을 내보내세요.',
    ok: '모두 삭제', danger: true,
  });
  if (!ok) return;
  stop();
  reset();
  try { localStorage.removeItem(UI_PREF_KEY); } catch { /* noop */ }
  location.reload();
}

function exportBackupHandler(includeKeys) {
  const stamp = new Date().toISOString().slice(0, 10);
  download(`agent-war-room-backup_${stamp}.json`, exportBackup(state, { includeKeys }), 'application/json;charset=utf-8');
  ui.toast(includeKeys ? '백업을 내보냈습니다 (API 키 포함 — 안전하게 보관하세요)' : '백업을 내보냈습니다 (API 키 제외)');
}

async function importBackupHandler(text) {
  if (running) { ui.toast('작업 중에는 가져올 수 없습니다', 'err'); return; }
  let next;
  try { next = importBackup(text, state.settings); } catch (e) { ui.toast(e.message, 'err'); return; }
  const arts = next.channels.reduce((n, c) => n + (c.artifacts || []).length, 0);
  const ok = await ui.confirm({
    title: '백업 가져오기',
    body: `채널 ${next.channels.length}개 · 에이전트 ${next.agents.length}명 · 산출물 ${arts}개로 현재 데이터를 교체합니다.`,
    ok: '가져오기',
  });
  if (!ok) return;
  Object.keys(state).forEach((k) => { delete state[k]; });
  Object.assign(state, next);
  persist();
  ui.closeModal('settingsModal');
  rerenderKeepView();
  ui.toast('백업을 가져왔습니다');
}

/* ------------------------------------------------------------------ */
/* 복사 / 다운로드 / 산출물                                             */
/* ------------------------------------------------------------------ */
async function copyText(text, id) {
  let body = text;
  if (!body && id) body = channel().messages.find((x) => x.id === id)?.text || '';
  if (!body) return;
  try {
    await navigator.clipboard.writeText(body);
    ui.toast('복사했습니다');
  } catch {
    const ta = document.createElement('textarea');
    ta.value = body;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); ui.toast('복사했습니다'); } catch { ui.toast('복사에 실패했습니다', 'err'); }
    ta.remove();
  }
}

function downloadMessage(id) {
  const ch = channel();
  const m = ch.messages.find((x) => x.id === id);
  if (!m) return;
  const agent = state.agents.find((a) => a.id === m.agentId);
  const stamp = new Date(m.ts || Date.now()).toISOString().slice(0, 10);
  const title = m.title || `${ch.name} 결과물`;
  const header = `# ${title}\n\n> ${ch.emoji || ''} ${ch.name} · ${agent?.name || '에이전트'}${m.model ? ` · ${m.model}` : ''} · ${new Date(m.ts || Date.now()).toLocaleString('ko-KR')}\n\n---\n\n`;
  download(`${sanitizeName(title)}_${stamp}.md`, header + m.text);
  ui.toast('다운로드했습니다');
}

function findArtifact(id) {
  for (const c of state.channels) {
    const a = (c.artifacts || []).find((x) => x.id === id);
    if (a) return { ...a, channelId: c.id, channelName: c.name, channelEmoji: c.emoji };
  }
  return null;
}

function openArtifactById(id) {
  const art = findArtifact(id);
  if (!art) { ui.toast('산출물을 찾을 수 없습니다 (삭제되었을 수 있음)', 'err'); return; }
  ui.openArtifact(art);
}

function downloadArtifact(art) {
  if (!art) return;
  const agent = state.agents.find((a) => a.id === art.agentId);
  const stamp = new Date(art.createdAt).toISOString().slice(0, 10);
  const header = `# ${art.title}\n\n> ${art.channelEmoji || ''} ${art.channelName || ''} · ${agent?.name || '에이전트'} · ${new Date(art.createdAt).toLocaleString('ko-KR')}\n\n---\n\n`;
  download(`${sanitizeName(art.title)}_${stamp}.md`, header + art.text);
  ui.toast('다운로드했습니다');
}

async function deleteArtifact(art) {
  if (!art) return;
  const ok = await ui.confirm({ title: '산출물 삭제', body: `'${art.title}'을(를) 산출물에서 지웁니다. 대화 속 원문은 남습니다.`, ok: '삭제', danger: true });
  if (!ok) return;
  const ch = state.channels.find((c) => c.id === art.channelId);
  if (!ch) return;
  ch.artifacts = (ch.artifacts || []).filter((a) => a.id !== art.id);
  ch.messages.forEach((m) => { if (m.artifactId === art.id) { delete m.artifactId; if (isActive(ch)) ui.refreshMessage(m); } });
  persist();
  ui.closeModal('artifactModal');
  ui.renderArtifacts(state);
  ui.renderTabs(state);
  ui.renderChannels(state);
  ui.toast('산출물을 삭제했습니다');
}

/* ------------------------------------------------------------------ */
/* 탭 닫기 경고 / 오프라인 캐시                                          */
/* ------------------------------------------------------------------ */
window.addEventListener('beforeunload', (e) => {
  persist();
  if (running && !useDemo()) { e.preventDefault(); e.returnValue = ''; }
});

if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch((e) => console.warn('[war-room] 서비스 워커 등록 실패', e));
  });
}
