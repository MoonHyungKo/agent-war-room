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
  STORAGE_KEY, LEGACY_KEY, APP_VERSION, TEAM_REV, DEFAULT_AGENTS, DEFAULT_SETTINGS,
  DEFAULT_MEMO, CHANNELS, PROVIDERS, LEGACY_AGENTS, defaultAgent,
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
  const teamRev = Number(saved?.team || 0);
  const { agents, idMap } = normalizeAgents(saved?.agents, teamRev);
  const sub = migrationContext(agents, idMap);

  let channels = [];
  if (Array.isArray(v2?.channels)) {
    channels = v2.channels.map((c) => normalizeChannel(c, sub)).filter(Boolean);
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
      }, sub);
      if (ch) channels.unshift(ch);
    });
  }

  const activeChannelId = channels.some((c) => c.id === v2?.activeChannelId || c.id === v1?.activeRoomId)
    ? (v2?.activeChannelId || v1?.activeRoomId)
    : (channels.find((c) => c.mode === 'ops')?.id || channels[0].id);

  return { version: 2, appVersion: APP_VERSION, team: TEAM_REV, settings, agents, channels, activeChannelId };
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

function normalizeChannel(c, sub = EMPTY_SUB) {
  if (!c || !c.id) return null;
  const conf = CHANNELS.find((x) => x.id === c.id);
  const base = newChannel({ id: c.id, name: c.name || c.title || '채널', emoji: c.emoji, mode: c.mode || 'ops' });
  const messages = (Array.isArray(c.messages) ? c.messages : []).map((m) => {
    if (!m || typeof m !== 'object') return m;
    const out = { ...m };
    if (out.agentId) out.agentId = sub.mapId(out.agentId);
    if (typeof out.text === 'string') out.text = sub.text(out.text);
    return out;
  });
  const artifacts = (Array.isArray(c.artifacts) ? c.artifacts : []).map((a) => {
    if (!a || typeof a !== 'object') return a;
    const out = { ...a };
    if (out.agentId) out.agentId = sub.mapId(out.agentId);
    if (typeof out.title === 'string') out.title = sub.text(out.title);
    if (typeof out.text === 'string') out.text = sub.text(out.text);
    return out;
  });
  const plan = (Array.isArray(c.plan) ? c.plan : []).map((p) => {
    if (!p || typeof p !== 'object') return p;
    const out = { ...p };
    if (out.agentId) out.agentId = sub.mapId(out.agentId);
    if (typeof out.task === 'string') out.task = sub.text(out.task);
    return out;
  });
  const usage = { ...blankUsage(), ...(c.usage || {}) };
  usage.byAgent = {};
  Object.entries(c.usage?.byAgent || {}).forEach(([id, v]) => {
    const key = sub.mapId(id);
    usage.byAgent[key] = { ...(usage.byAgent[key] || {}), ...(v || {}) };
  });
  return {
    ...base,
    // 기본 채널의 인사말은 팀 구성이 바뀌면 새 문구로 맞춥니다(이름·메시지는 그대로).
    welcome: conf?.welcome || c.welcome || base.welcome,
    createdAt: c.createdAt || Date.now(),
    updatedAt: c.updatedAt || Date.now(),
    messages,
    plan,
    stages: c.stages && typeof c.stages === 'object' ? c.stages : {},
    artifacts,
    memo: { ...DEFAULT_MEMO, ...(c.memo || {}) },
    usage,
  };
}

/* ------------------------------------------------------------------ */
/* 팀 구성 마이그레이션                                                  */
/* ------------------------------------------------------------------ */
const EMPTY_SUB = { mapId: (id) => id, text: (t) => t };

const roleKey = (s) => String(s || '').replace(/\s+/g, ' ').trim();

/** 저장된 에이전트가 옛 기본 멤버 그대로인지 확인 */
function legacyOf(a) {
  return LEGACY_AGENTS.find((l) => l.id === a.id
    && String(a.name || '').trim() === l.name
    && roleKey(a.roleKo) === l.roleKo) || null;
}

/**
 * 에이전트 목록 정규화 + 팀 구성 업그레이드.
 *   - teamRev 가 현재보다 낮으면: 사용자가 손대지 않은 옛 기본 멤버를 새 멤버로 교체하고
 *     빠진 기본 멤버를 채워 최신 구성으로 맞춥니다.
 *   - 사용자가 이름·역할을 바꾼 에이전트, 직접 추가한 에이전트는 그대로 둡니다.
 *   - 모델은 사용자가 옛 기본값과 다르게 바꿨으면 유지하고, 기본값이면 새 기본으로 갑니다.
 * @returns {{agents: object[], idMap: Object<string,string>}}
 */
function normalizeAgents(list, teamRev = 0) {
  const source = (Array.isArray(list) ? list : []).filter((a) => a && a.id && a.name);
  if (!source.length) return { agents: structuredClone(DEFAULT_AGENTS), idMap: {} };

  const clean = source.map((a) => ({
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

  // 이미 최신 팀 구성이면 사용자의 편집·삭제를 그대로 존중합니다.
  if (Number(teamRev) >= TEAM_REV) return { agents: clean, idMap: {} };

  const idMap = {};
  const used = new Set();
  const out = [];
  let upgraded = 0;

  clean.forEach((a) => {
    const legacy = legacyOf(a);
    if (!legacy) {
      if (!used.has(a.id)) { used.add(a.id); out.push(a); }
      return;
    }
    const def = defaultAgent(legacy.to);
    if (!def || used.has(def.id)) return;
    used.add(def.id);
    upgraded += 1;
    if (legacy.id !== def.id) idMap[legacy.id] = def.id;
    out.push({
      ...structuredClone(def),
      model: a.model && a.model !== legacy.model ? a.model : def.model,
      online: a.online !== false,
    });
  });

  if (!upgraded) return { agents: out, idMap };

  // 기본 8인 순서로 정렬하고 빠진 기본 멤버를 채웁니다(직접 추가한 에이전트는 뒤에).
  const byId = new Map(out.map((a) => [a.id, a]));
  const ordered = DEFAULT_AGENTS.map((d) => byId.get(d.id) || structuredClone(d));
  const known = new Set(DEFAULT_AGENTS.map((d) => d.id));
  const extra = out.filter((a) => !known.has(a.id));
  return { agents: [...ordered, ...extra], idMap };
}

/** 대화·산출물 안의 옛 agentId 와 '@옛이름' 호칭을 새 구성으로 잇습니다. */
function migrationContext(agents, idMap) {
  const keys = Object.keys(idMap || {});
  const rename = [];
  keys.forEach((oldId) => {
    const legacy = LEGACY_AGENTS.find((l) => l.id === oldId);
    const next = defaultAgent(idMap[oldId]);
    if (!legacy || !next) return;
    if (agents.some((a) => a.name === legacy.name)) return; // 같은 이름을 쓰는 에이전트가 있으면 건드리지 않는다
    if (legacy.name !== next.name) rename.push([legacy.name, next.name]);
  });
  if (!keys.length && !rename.length) return EMPTY_SUB;
  return {
    mapId: (id) => (id && idMap[id]) || id,
    text: (t) => {
      if (typeof t !== 'string' || !rename.length) return t;
      return rename.reduce((acc, [from, to]) => acc.split(`@${from}`).join(`@${to}`), t);
    },
  };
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
      team: TEAM_REV,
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
