/**
 * store.js — localStorage 상태 관리.
 *
 * 상태 구조(awr.v2 · 3.0):
 * {
 *   version: 2,
 *   settings: { providers:{openai:{apiKey,baseUrl}, anthropic:{…}, google:{…}},
 *               model, demo, temperature, speed, theme },
 *   agents:   [ { id, name, emoji, role, roleKo, color, stage, system, model, online } ],
 *   channels: [ { id, emoji, name, mode, messages[], plan[], stages{}, artifacts[],
 *                 memo:{brief,rules}, usage:{calls,in,out,byAgent{}} , createdAt, updatedAt } ],
 *   activeChannelId
 * }
 *
 * 2.x 의 settings.apiKey / settings.baseUrl 은 providers.openai 로 자동 이관됩니다.
 * 저장소를 바꾸려면 load()/save()만 교체하면 됩니다.
 */

import {
  STORAGE_KEY, LEGACY_KEY, APP_VERSION, DEFAULT_AGENTS, DEFAULT_SETTINGS,
  DEFAULT_MEMO, CHANNELS, PROVIDERS,
} from './config.js';

export const uid = (p = 'id') =>
  `${p}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

export function blankUsage() {
  return { calls: 0, in: 0, out: 0, byAgent: {} };
}

export function newChannel({ id, name, emoji, mode = 'ops', welcome }) {
  return {
    id: id || uid('ch'),
    name: name || '새 채널',
    emoji: emoji || '💬',
    mode,
    welcome: welcome || '',
    createdAt: Date.now(),
    updatedAt: Date.now(),
    messages: [],
    plan: [],
    stages: {},
    artifacts: [],
    memo: { ...DEFAULT_MEMO },
    usage: blankUsage(),
  };
}

export function defaultChannels() {
  return CHANNELS.map((c) => newChannel({ id: c.id, name: c.name, emoji: c.emoji, mode: c.mode, welcome: c.welcome }));
}

export function load() {
  const v2 = readJSON(STORAGE_KEY);
  const v1 = readJSON(LEGACY_KEY); // 이전 버전 대화 보존용
  const saved = v2 || v1;

  const settings = normalizeSettings(saved?.settings);
  const agents = normalizeAgents(saved?.agents);

  let channels = [];
  if (Array.isArray(v2?.channels)) {
    channels = v2.channels.map(normalizeChannel).filter(Boolean);
  }
  if (!channels.length) channels = defaultChannels();

  // v1 의 방(room)은 '지휘실' 모드 채널로 이어받습니다.
  if (!v2 && Array.isArray(v1?.rooms) && v1.rooms.length) {
    v1.rooms.forEach((r) => {
      if (!r || !r.id) return;
      const ch = normalizeChannel({
        id: r.id, name: r.title || '이전 대화', emoji: r.emoji || '💬', mode: 'ops',
        messages: r.messages, plan: r.plan, stages: r.stages,
        createdAt: r.createdAt, updatedAt: r.updatedAt,
      });
      if (ch) channels.unshift(ch);
    });
  }

  const activeChannelId = channels.some((c) => c.id === v2?.activeChannelId || c.id === v1?.activeRoomId)
    ? (v2?.activeChannelId || v1?.activeRoomId)
    : (channels.find((c) => c.mode === 'ops')?.id || channels[0].id);

  return { version: 2, appVersion: APP_VERSION, settings, agents, channels, activeChannelId };
}

function normalizeSettings(raw) {
  const out = structuredClone(DEFAULT_SETTINGS);
  if (!raw || typeof raw !== 'object') return out;

  // 2.x 단일 OpenAI 키 → openai 프로바이더로 이관
  const legacyKey = typeof raw.apiKey === 'string' ? raw.apiKey.trim() : '';
  const legacyBase = typeof raw.baseUrl === 'string' ? raw.baseUrl.trim() : '';

  PROVIDERS.forEach((p) => {
    const src = raw.providers?.[p.id];
    const fallback = DEFAULT_SETTINGS.providers[p.id];
    out.providers[p.id] = {
      apiKey: String(src?.apiKey || '').trim(),
      baseUrl: String(src?.baseUrl || fallback.baseUrl).trim() || fallback.baseUrl,
    };
  });

  if (legacyKey && !out.providers.openai.apiKey) out.providers.openai.apiKey = legacyKey;
  if (legacyBase && !raw.providers?.openai?.baseUrl) out.providers.openai.baseUrl = legacyBase;

  out.model = String(raw.model || out.model).trim() || out.model;
  out.demo = raw.demo !== false;
  out.temperature = Number.isFinite(raw.temperature) ? raw.temperature : out.temperature;
  out.speed = Number.isFinite(raw.speed) && raw.speed > 0 ? raw.speed : 1;
  out.theme = raw.theme === 'light' ? 'light' : 'dark';
  return out;
}

function normalizeChannel(c) {
  if (!c || !c.id) return null;
  const base = newChannel({ id: c.id, name: c.name || c.title || '채널', emoji: c.emoji, mode: c.mode || 'ops' });
  return {
    ...base,
    welcome: c.welcome || base.welcome,
    createdAt: c.createdAt || Date.now(),
    updatedAt: c.updatedAt || Date.now(),
    messages: Array.isArray(c.messages) ? c.messages : [],
    plan: Array.isArray(c.plan) ? c.plan : [],
    stages: c.stages && typeof c.stages === 'object' ? c.stages : {},
    artifacts: Array.isArray(c.artifacts) ? c.artifacts : [],
    memo: { ...DEFAULT_MEMO, ...(c.memo || {}) },
    usage: { ...blankUsage(), ...(c.usage || {}), byAgent: { ...(c.usage?.byAgent || {}) } },
  };
}

function normalizeAgents(list) {
  if (!Array.isArray(list) || !list.length) return structuredClone(DEFAULT_AGENTS);
  const valid = list.filter((a) => a && a.id && a.name).map((a) => ({
    id: a.id,
    name: a.name,
    emoji: a.emoji || '🤖',
    role: a.role || 'Agent',
    roleKo: a.roleKo || a.role || '전문 에이전트',
    color: a.color || '#6ee7f9',
    stage: a.stage || 'create',
    system: a.system || '',
    model: typeof a.model === 'string' ? a.model.trim() : '',
    online: a.online !== false,
  }));
  return valid.length ? valid : structuredClone(DEFAULT_AGENTS);
}

function readJSON(key) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    console.warn(`[store] ${key} 를 읽지 못했습니다:`, e);
    return null;
  }
}

export function save(state) {
  try {
    const payload = {
      version: 2,
      appVersion: APP_VERSION,
      settings: state.settings,
      agents: state.agents.map(({ _busy, ...a }) => a),
      channels: state.channels.map((ch) => ({
        ...ch,
        messages: ch.messages.map(({ streaming, ...m }) => m).slice(-200),
        artifacts: (ch.artifacts || []).slice(-60),
      })),
      activeChannelId: state.activeChannelId,
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch (e) {
    console.warn('[store] 저장 실패(용량 초과 가능):', e);
  }
}

export function reset() {
  try { localStorage.removeItem(STORAGE_KEY); } catch { /* noop */ }
}

/* ------------------------------------------------------------------ */
/* 사용량 / 산출물 헬퍼                                                 */
/* ------------------------------------------------------------------ */
export function addUsage(channel, agentId, { in: tin = 0, out: tout = 0, calls = 1, model = '' } = {}) {
  if (!channel) return;
  const u = channel.usage || (channel.usage = blankUsage());
  u.calls += calls;
  u.in += tin;
  u.out += tout;
  const a = u.byAgent[agentId] || (u.byAgent[agentId] = { calls: 0, in: 0, out: 0 });
  a.calls += calls;
  a.in += tin;
  a.out += tout;
  if (model) a.model = model;
}

export function totalUsage(channels) {
  return channels.reduce((acc, ch) => {
    const u = ch.usage || {};
    acc.calls += u.calls || 0;
    acc.in += u.in || 0;
    acc.out += u.out || 0;
    return acc;
  }, { calls: 0, in: 0, out: 0 });
}

/* ------------------------------------------------------------------ */
/* 내보내기                                                            */
/* ------------------------------------------------------------------ */
export function exportChannelMarkdown(channel, agents) {
  const nameOf = (id) => agents.find((a) => a.id === id)?.name || '에이전트';
  const head = `# ${channel.name}\n\n- 내보낸 시각: ${new Date().toLocaleString('ko-KR')}\n- 모드: ${channel.mode}\n- 메시지: ${channel.messages.length}개 · 산출물: ${channel.artifacts.length}개\n\n---\n`;
  const body = channel.messages.map((m) => {
    if (m.role === 'user') return `## 👤 나\n\n${m.text}\n`;
    if (m.role === 'notice') return `> ⚠️ ${m.text}\n`;
    return `## ${m.agentId ? nameOf(m.agentId) : '에이전트'}${m.kind === 'final' ? ' (최종 결과물)' : ''}${m.model ? ` · ${m.model}` : ''}\n\n${m.text}\n`;
  }).join('\n');
  return head + body;
}

export function artifactMarkdown(artifact, agents) {
  const agent = agents.find((a) => a.id === artifact.agentId);
  return `# ${artifact.title}\n\n> ${artifact.channelName || ''} · ${agent?.name || '에이전트'} · ${new Date(artifact.createdAt).toLocaleString('ko-KR')}\n\n---\n\n${artifact.text}\n`;
}

export function download(filename, text) {
  const blob = new Blob([text], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export const sanitizeName = (s) =>
  String(s || 'war-room').replace(/[\\/:*?"<>|]+/g, '').replace(/\s+/g, '_').slice(0, 40);
