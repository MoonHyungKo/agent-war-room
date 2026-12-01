/**
 * app.js — 진입점. 상태(store) · 화면(ui) · 엔진(engine/demo)을 연결합니다.
 *
 *  1) localStorage 에서 상태를 복원한다.
 *  2) UI 핸들러(보내기, 채널 전환, 탭, 설정, 메모 …)를 정의한다.
 *  3) 엔진 이벤트를 받아 채널 상태·화면·사용량·산출물을 갱신한다.
 */

import {
  load, save, reset, newChannel, uid, download, addUsage, sanitizeName,
} from './js/store.js';
import { initUI } from './js/ui.js';
import { runLive } from './js/engine.js';
import { runDemo } from './js/demo.js';
import { testKey } from './js/llm.js';
import { STAGES, MODE_INFO, hasAnyKey, providerName, leadOf } from './js/config.js';

const state = load();
if (!state.view) state.view = 'chat';

let ui;
let controller = null;
let busy = false;
let currentMessage = null;
let saveTimer = null;
let pendingArtifactTitle = '';

const channel = () => state.channels.find((c) => c.id === state.activeChannelId) || state.channels[0];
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
    state.activeChannelId = ops.id;
    save(state);
    ui.renderAll(state);
    ui.setDraft(preset.prompt);
    setTab('chat');
  },
  onAddAgentClick: () => ui.openAgentModal(null),
  onEditAgentClick: (id) => ui.openAgentModal(state.agents.find((a) => a.id === id)),
  onQuickModel: quickSwitchModel,
  onSaveAgent: saveAgent,
  onDeleteAgent: deleteAgent,
  onOpenSettings: () => ui.openSettings(state.settings),
  onSaveSettings: saveSettings,
  onTestKey: testKeyHandler,
  onResetAll: resetAll,
  onCopy: copyText,
  onDownload: downloadMessage,
  onCopyArtifact: (art) => copyText(art?.text || ''),
  onDownloadArtifact: downloadArtifact,
  onSaveMemo: saveMemo,
  onResetUsage: resetUsage,
  onThemeToggle: (theme) => toggleTheme(theme),
  onThemeChange: (theme) => { state.settings.theme = theme; save(state); },
  onGoChat: () => setTab('chat'),
});

ui.renderAll(state);
ui.setView(state.view);
ui.setBusy(false);

/* ------------------------------------------------------------------ */
/* 탭 / 채널                                                           */
/* ------------------------------------------------------------------ */
function setTab(id) {
  state.view = id;
  ui.setView(id);
  ui.renderTabs(state);
  if (id === 'workroom') ui.renderArtifacts(state);
  if (id === 'agents') ui.renderAgentStatus(state);
  if (id === 'memo') ui.renderMemo(state);
  save(state);
}

function selectChannel(id) {
  if (busy) stop();
  state.activeChannelId = id;
  save(state);
  ui.renderAll(state);
  ui.setView(state.view);
  ui.focusInput();
}

function saveChannel(form) {
  if (!form.name) { ui.toast('채널 이름을 입력하세요'); return; }
  const ch = newChannel({ name: form.name, emoji: form.emoji, mode: form.mode });
  state.channels.push(ch);
  state.activeChannelId = ch.id;
  save(state);
  ui.els.channelModal.hidden = true;
  ui.renderAll(state);
  setTab('chat');
  ui.toast(`${form.name} 채널을 만들었습니다`);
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

async function send(text) {
  if (busy) return;
  const prompt = String(text || '').trim();
  if (!prompt) return;

  const ch = channel();
  const history = ch.messages.slice();
  const mention = parseMention(prompt);
  const all = /@all\b/.test(prompt);

  const userMsg = { id: uid('m'), role: 'user', text: prompt, kind: 'msg', ts: Date.now() };
  ch.messages.push(userMsg);
  ch.plan = [];
  ch.stages = {};
  ch.updatedAt = Date.now();
  pendingArtifactTitle = '';

  ui.appendMessage(userMsg);
  ui.clearDraft();
  busy = true;
  ch._busy = true;
  ui.setBusy(true);
  ui.renderHeader(state);
  ui.renderStages(ch);
  ui.renderTabs(state);
  save(state);

  controller = new AbortController();
  const engine = useDemo() ? runDemo : runLive;
  const startedAt = Date.now();

  try {
    await engine({
      prompt,
      mention,
      all,
      mode: ch.mode || 'ops',
      agents: state.agents,
      settings: state.settings,
      memo: ch.memo,
      history,
      signal: controller.signal,
      emit: (ev) => handleEvent(ev, ch),
    });
  } catch (e) {
    console.error('[war-room] 엔진 오류', e);
    ui.errorNotice(`실행 중 오류: ${e.message || e}`);
  } finally {
    busy = false;
    ch._busy = false;
    ch.updatedAt = Date.now();
    currentMessage = null;
    controller = null;
    state.agents.forEach((a) => { a._busy = false; });
    Object.keys(ch.stages || {}).forEach((k) => { if (ch.stages[k] === 'active') ch.stages[k] = 'done'; });

    ui.setBusy(false);
    ui.renderAgents(state);
    ui.renderHeader(state);
    ui.renderStages(ch);
    ui.renderTabs(state);
    ui.renderArtifacts(state);
    ui.renderAgentStatus(state);
    ui.renderMentionBar(state);
    save(state);
    console.info(`[war-room] ${ch.name} · ${((Date.now() - startedAt) / 1000).toFixed(1)}s · ${useDemo() ? 'demo' : state.settings.model}`);  }
}

function stop() {
  if (controller) controller.abort();
}

/* ------------------------------------------------------------------ */
/* 엔진 이벤트 → 화면                                                   */
/* ------------------------------------------------------------------ */
function handleEvent(ev, ch) {
  switch (ev.type) {
    case 'status':
      if (ui.els.roomSub) ui.els.roomSub.textContent = `${state.agents.length}명 참여 · ${ev.text}`;
      ui.renderMentionBar(state);
      break;

    case 'stage': {
      if (!ch.stages) ch.stages = {};
      if (ev.status === 'active') {
        const idx = STAGES.findIndex((s) => s.id === ev.id);
        STAGES.slice(0, Math.max(0, idx)).forEach((s) => { if (!ch.stages[s.id]) ch.stages[s.id] = 'done'; });
        ch.stages[ev.id] = 'active';
      } else {
        ch.stages[ev.id] = 'done';
      }
      ui.renderStages(ch);
      break;
    }

    case 'plan':
      ch.plan = (ev.steps || []).map((s) => ({ agentId: s.agentId, task: s.task, status: 'idle' }));
      pendingArtifactTitle = ev.artifactTitle || '';
      ui.renderStages(ch);
      break;

    case 'agent-start': {
      const msg = {
        id: uid('m'), role: 'agent', agentId: ev.agentId, kind: ev.kind || 'msg',
        text: '', ts: Date.now(),
        model: ev.model || state.agents.find((a) => a.id === ev.agentId)?.model || '',
        provider: ev.provider || '',
      };
      ch.messages.push(msg);
      currentMessage = msg;
      ui.appendMessage(msg, { streaming: true });

      const agent = state.agents.find((a) => a.id === ev.agentId);
      if (agent) { agent._busy = true; ui.renderAgents(state); }
      ui.renderMentionBar(state);
      if (ev.kind === 'msg') markPlan(ev.agentId, 'active');
      break;
    }

    case 'agent-delta':
      if (!currentMessage) break;
      currentMessage.text = ev.full ?? `${currentMessage.text}${ev.delta || ''}`;
      ui.updateStreaming(currentMessage.text);
      break;

    case 'agent-end': {
      const finished = currentMessage;
      if (finished) {
        ui.endStreaming(finished);
        // 최종 결과물 → 작업실 아티팩트 자동 생성
        if (finished.kind === 'final' && finished.text.trim()) {
          addArtifact(ch, finished);
          ui.renderTabs(state);
        }
        currentMessage = null;
      }      const agent = state.agents.find((a) => a.id === ev.agentId);
      if (agent) { agent._busy = false; ui.renderAgents(state); }
      if (ev.kind === 'msg') markPlan(ev.agentId, 'done');
      ui.renderMentionBar(state);
      scheduleSave();
      break;
    }

    case 'usage':
      addUsage(ch, ev.agentId, { ...(ev.usage || {}), model: ev.model || '' });
      if (state.view === 'agents') ui.renderAgentStatus(state);
      scheduleSave();
      break;

    case 'notice':
      ui.errorNotice(ev.text);
      break;

    case 'error':
      ui.errorNotice(ev.message);
      break;

    case 'end':
      break;

    default:
      console.warn('[war-room] 알 수 없는 이벤트', ev);
  }
}

function markPlan(agentId, status) {
  const ch = channel();
  const item = (ch.plan || []).find((p) => p.agentId === agentId && (status === 'active' ? p.status === 'idle' : p.status === 'active'));
  if (item) { item.status = status; ui.renderStages(ch); }
}

function addArtifact(ch, msg) {
  const text = String(msg.text || '');
  const kind = /```/.test(text) ? 'code' : 'doc';
  const fallback = `${ch.name} · ${new Date().toLocaleDateString('ko-KR', { month: 'numeric', day: 'numeric' })} 최종안`;
  const title = pendingArtifactTitle || fallback;
  const art = {
    id: uid('art'),
    title: title.slice(0, 44),
    kind,
    agentId: msg.agentId,
    text,
    sourceMsgId: msg.id,
    createdAt: Date.now(),
  };
  if (!ch.artifacts) ch.artifacts = [];
  ch.artifacts.push(art);
  pendingArtifactTitle = '';
  ui.renderArtifacts(state);
  ui.toast('작업실에 산출물이 저장되었습니다');
}

function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => save(state), 400);
}

/* ------------------------------------------------------------------ */
/* 공유 메모 / 사용량                                                    */
/* ------------------------------------------------------------------ */
function saveMemo(memo) {
  const ch = channel();
  ch.memo = { brief: memo.brief.trim(), rules: memo.rules.trim() };
  save(state);
  ui.renderTabs(state);
  ui.toast('공유 메모를 저장했습니다');
}

function resetUsage() {
  const ch = channel();
  if (!window.confirm(`'${ch.name}' 채널의 사용량 기록을 초기화할까요?`)) return;
  ch.usage = { calls: 0, in: 0, out: 0, byAgent: {} };
  save(state);
  ui.renderAgentStatus(state);
  ui.renderStages(ch);
  ui.toast('사용량을 초기화했습니다');
}

/* ------------------------------------------------------------------ */
/* 테마                                                                */
/* ------------------------------------------------------------------ */
function toggleTheme(theme) {
  const next = theme || (state.settings.theme === 'light' ? 'dark' : 'light');
  state.settings.theme = next;
  ui.setTheme(next, false);
  save(state);
}

/* ------------------------------------------------------------------ */
/* 에이전트 관리                                                        */
/* ------------------------------------------------------------------ */
function saveAgent(form) {
  if (!form.name) { ui.toast('이름을 입력하세요'); return; }
  if (state.agents.some((a) => a.name === form.name && a.id !== form.id)) {
    ui.toast('같은 이름의 에이전트가 이미 있습니다'); return;
  }
  if (form.id) {
    const a = state.agents.find((x) => x.id === form.id);
    if (!a) return;
    Object.assign(a, {
      name: form.name, emoji: form.emoji, role: form.role, roleKo: form.roleKo,
      color: form.color, system: form.system, stage: form.stage || a.stage,
      model: form.model || '',
    });
    ui.toast(`${form.name} 수정 완료`);
  } else {
    state.agents.push({
      id: uid('ag'), name: form.name, emoji: form.emoji, role: form.role, roleKo: form.roleKo,
      color: form.color, stage: form.stage || 'create',
      model: form.model || '',
      system: form.system || `너는 팀의 '${form.name}'다. ${form.roleKo} 역할로 참여하며, 다른 팀원과 @멘션으로 협업한다.`,
      online: true,
    });
    ui.toast(`${form.name} 추가 완료`);
  }
  save(state);
  ui.closeAgentModal();
  ui.renderAll(state);
  ui.setView(state.view);
}

/** 에이전트 현황 카드에서 모델만 바로 바꿀 때 */
function quickSwitchModel(id, model) {
  const a = state.agents.find((x) => x.id === id);
  if (!a || !model) return;
  a.model = model;
  save(state);
  ui.renderAll(state);
  ui.setView(state.view);
  ui.toast(`${a.name} → ${model}`);
}

function deleteAgent() {  const id = ui.els.agentModal.dataset.editing;
  const a = state.agents.find((x) => x.id === id);
  if (!a) return;
  const lead = leadOf(state.agents);
  if (lead && a.id === lead.id) { ui.toast(`${a.name}은(는) 대장이라 삭제할 수 없습니다`); return; }
  if (!ui.confirmDelete(a.name)) return;
  state.agents = state.agents.filter((x) => x.id !== id);
  save(state);
  ui.closeAgentModal();
  ui.renderAll(state);
  ui.toast(`${a.name} 삭제 완료`);
}

/* ------------------------------------------------------------------ */
/* 설정                                                                */
/* ------------------------------------------------------------------ */
function saveSettings(form) {
  const hadKey = hasAnyKey(state.settings);
  state.settings.providers = form.providers;
  state.settings.model = form.model;
  state.settings.demo = !!form.demo;
  state.settings.temperature = form.temperature;
  state.settings.theme = form.theme;

  // 설정 모달에서 바로 고친 에이전트 이름·역할·모델·임무(system)
  (form.agents || []).forEach((row) => {
    const a = state.agents.find((x) => x.id === row.id);
    if (!a) return;
    if (row.name) a.name = row.name;
    if (row.roleKo) a.roleKo = row.roleKo;
    if (row.model) a.model = row.model;
    if (typeof row.system === 'string') a.system = row.system;
  });

  if (!hadKey && hasAnyKey(state.settings) && form.demo) {
    state.settings.demo = false;
    ui.toast('API 키를 저장하고 데모 모드를 껐습니다');
  } else {
    ui.toast(state.settings.demo || !hasAnyKey(state.settings) ? '저장했습니다 · 데모 모드' : '저장했습니다');
  }

  save(state);
  document.getElementById('settingsModal').hidden = true;
  ui.setTheme(state.settings.theme, false);
  ui.renderAll(state);
  ui.setView(state.view);
}

async function testKeyHandler({ provider, apiKey, baseUrl }) {
  if (!apiKey) { ui.setProviderResult(provider, 'API 키를 입력하세요', false); return; }
  ui.setProviderResult(provider, '확인 중…', null);
  try {
    const { count } = await testKey({ provider, apiKey, baseUrl });
    ui.setProviderResult(provider, `연결 성공 · 사용 가능한 모델 ${count}개`, true);
  } catch (e) {
    ui.setProviderResult(provider, e.message || `${providerName(provider)} 연결 실패`, false);
  }
}

function resetAll() {
  if (!window.confirm('저장된 API 키, 에이전트, 모든 채널과 산출물이 삭제됩니다. 계속할까요?')) return;
  reset();
  location.reload();
}

/* ------------------------------------------------------------------ */
/* 복사 / 다운로드                                                      */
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
    try { document.execCommand('copy'); ui.toast('복사했습니다'); } catch { ui.toast('복사에 실패했습니다'); }
    ta.remove();
  }
}

function downloadMessage(id) {
  const m = channel().messages.find((x) => x.id === id);
  if (!m) return;
  const agent = state.agents.find((a) => a.id === m.agentId);
  const stamp = new Date().toISOString().slice(0, 10);
  download(`${sanitizeName(channel().name)}_${sanitizeName(agent?.name || '결과물')}_${stamp}.md`, m.text);
  ui.toast('다운로드했습니다');
}

function downloadArtifact(art) {
  if (!art) return;
  const agent = state.agents.find((a) => a.id === art.agentId);
  const stamp = new Date(art.createdAt).toISOString().slice(0, 10);
  const header = `# ${art.title}\n\n> ${art.channelName || ''} · ${agent?.name || '에이전트'} · ${new Date(art.createdAt).toLocaleString('ko-KR')}\n\n---\n\n`;
  download(`${sanitizeName(art.title)}_${stamp}.md`, header + art.text);
  ui.toast('다운로드했습니다');
}

/* ------------------------------------------------------------------ */
/* 단축키                                                              */
/* ------------------------------------------------------------------ */
window.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setTab('chat'); ui.focusInput(); }
});
