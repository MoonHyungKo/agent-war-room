/**
 * engine.js — 멀티 프로바이더 오케스트레이션.
 *
 * 채널 모드에 따라 파이프라인이 달라집니다.
 *   ops    (지휘실)  : 대장 계획 → 순차 실행(앞 사람 결과를 보고 이어감) → 검수 → 최종 종합
 *   board  (대회의실): 대장 프레임 → 전원 아이디어(병렬, 서로 독립) → 대장이 3개로 압축
 *   lounge (라운지)  : 대장 또는 지목된 에이전트가 바로 짧게 답변 (계획 호출 없음)
 *   @all            : 전원이 동시에 한마디(병렬) → 대장 wrap
 *
 * 5.0 추가
 *   - 검수 → 수정 라운드: 검수 담당이 수정 요청한 팀원(최대 2명)이 수정본을 낸 뒤 최종 종합(지휘실).
 *   - 대화 기억: 오래된 대화가 길어지면 대장이 요약해 기억(memory)으로 보관하고 이후 맥락에 씁니다.
 *
 * 4.0 핵심 수정
 *   - 실행 중 대화(runLog)를 누적해 **다음 팀원과 최종 종합이 이번 작업의 팀원 결과를 실제로 본다.**
 *     (3.x 는 실행 직전의 대화만 넘겨서, 최종 종합이 팀원 산출물 없이 만들어지던 결함이 있었음)
 *   - 서로 독립적인 단계(브레인스토밍·@all)는 동시성 3으로 병렬 실행 → 체감 속도 2~3배.
 *   - 라운지에서 @지목 시 계획 호출 없이 바로 답변(불필요한 토큰·지연 제거).
 *   - 응답 잘림(length)·거절(refusal)·필터(filter)·재시도 상황을 notice 로 알림.
 *
 * UI와는 아래 이벤트만 주고받습니다. (demo.js 도 같은 이벤트를 냅니다)
 *   {type:'status', text}
 *   {type:'stage', id, status:'active'|'done'}
 *   {type:'plan', steps:[{agentId, task, model}], note, artifactTitle, parallel}
 *   {type:'plan-add', steps:[{agentId, task, model, revision:true}]}   — 수정 라운드
 *   {type:'memory', text, uptoId, count}                               — 대화 요약 기억 갱신
 *   {type:'agent-start', agentId, kind:'plan'|'msg'|'final', model, provider, revision?}
 *   {type:'agent-delta', agentId, delta, full}
 *   {type:'agent-end', agentId, kind, ok}
 *   {type:'usage', agentId, usage:{in,out}, model}
 *   {type:'notice', text, level:'info'|'warn'}
 *   {type:'error', message, soft?, agentId?}
 *   {type:'end', reason:'done'|'aborted'|'error'}
 *
 * 같은 순간에 여러 에이전트가 말할 수 있으므로(병렬), UI는 agentId 로 말풍선을 구분합니다.
 */

import { chat, ApiError } from './llm.js';
import {
  PLAN_SYSTEM, FINAL_SYSTEM, FALLBACK_PLAN, FALLBACK_TASKS, STAGES,
  providerOfModel, providerName, hasKey, PROVIDERS, DEFAULT_SETTINGS,
  isLeadId, leadOf, josa,
} from './config.js';

/** 이 상태코드는 파이프라인을 계속해도 결과가 같으므로 즉시 중단한다. */
const FATAL_STATUS = [401, 403, 404, 429];
/** 병렬 실행 동시성 */
export const PARALLEL_LIMIT = 3;
/** 최근 대화는 원문으로, 그보다 오래된 대화는 요약 기억으로 */
export const MEMORY_KEEP = 12;
/** 요약하지 않은 오래된 대화가 이 글자 수를 넘으면 요약합니다. */
export const MEMORY_TRIGGER_CHARS = 6000;
/** 수정 라운드 최대 인원 */
export const REVISION_LIMIT = 2;

/** 프로바이더별 대체 기본 모델 */
export const FALLBACK_MODEL = {
  openai: 'gpt-6.2-sol',
  anthropic: 'claude-sonnet-5-5',
  google: 'gemini-4-hydrogen',
};

/* ------------------------------------------------------------------ */
/* 모델 배정 해석                                                       */
/* ------------------------------------------------------------------ */
/**
 * 에이전트에 배정된 모델을 실제로 호출할 모델로 해석합니다.
 * 배정된 프로바이더의 키가 없으면 키가 있는 프로바이더로 대체합니다.
 * @returns {{model:string, provider:string, substituted:boolean, wanted?:string, reason?:string, missingKey?:boolean}}
 */
export function resolveModel(wanted, settings) {
  const model = String(wanted || settings?.model || DEFAULT_SETTINGS.model).trim();
  const provider = providerOfModel(model);

  if (hasKey(settings, provider)) return { model, provider, substituted: false };

  const def = String(settings?.model || '').trim();
  if (def && def !== model && hasKey(settings, providerOfModel(def))) {
    return {
      model: def, provider: providerOfModel(def), substituted: true,
      wanted: model, reason: `${providerName(provider)} 키 없음`,
    };
  }

  const alt = PROVIDERS.find((p) => hasKey(settings, p.id));
  if (alt) {
    return {
      model: FALLBACK_MODEL[alt.id], provider: alt.id, substituted: true,
      wanted: model, reason: `${providerName(provider)} 키 없음`,
    };
  }

  // 키가 하나도 없음 → 엔진이 명확한 오류를 내도록 원래 배정을 유지
  return { model, provider, substituted: false, wanted: model, missingKey: true };
}

/* ------------------------------------------------------------------ */
/* 공용 유틸                                                           */
/* ------------------------------------------------------------------ */
export const stageOf = (agent) =>
  (agent?.stage && STAGES.some((s) => s.id === agent.stage) ? agent.stage : 'create');

const clip = (s, n) => {
  const t = String(s || '').trim();
  return t.length > n ? `${t.slice(0, n)}…` : t;
};

/** 방의 지난 대화 → 모델용 텍스트 */
export function buildTranscript(messages, agents, { limit = 18, maxChars = 9000, perMsg = 1600 } = {}) {
  const nameOf = (id) => agents.find((a) => a.id === id)?.name || '에이전트';
  const rows = [];
  for (const m of (messages || []).slice(-limit)) {
    if (!m || m.role === 'notice') continue;
    if (m.role === 'user') {
      const files = (m.attachments || []).map((f) => f.name).join(', ');
      rows.push(`[사용자] ${clip(m.text, Math.min(perMsg, 1200))}${files ? ` (첨부: ${files})` : ''}`);
    }
    else if (m.text) rows.push(`[${nameOf(m.agentId)}] ${clip(m.text, perMsg)}`);
  }
  let out = rows.join('\n\n');
  if (out.length > maxChars) out = `…${out.slice(out.length - maxChars)}`;
  return out;
}

/** 이번 실행에서 팀원이 낸 결과 → 모델용 텍스트 */
export function buildRunLog(runLog, agents, { perMsg = 2400, maxChars = 16000 } = {}) {
  if (!runLog.length) return '';
  return buildTranscript(
    runLog.map((r) => ({ role: 'agent', agentId: r.agentId, text: r.revision ? `(수정본) ${r.text}` : r.text })),
    agents,
    { limit: 40, maxChars, perMsg },
  );
}

/** 지난 대화 + 이번 실행 결과를 섹션으로 나눠 줍니다. */
function contextBlocks(history, runLog, agents, { historyLimit = MEMORY_KEEP, historyChars = 6000, memory = null } = {}) {
  const past = buildTranscript(history, agents, { limit: historyLimit, maxChars: historyChars });
  const now = buildRunLog(runLog, agents);
  return [
    memory?.text ? `[앞선 대화 요약 — 팀 기억]\n${memory.text}` : '',
    `[최근 대화]\n${past || '(없음)'}`,
    `[이번 작업 — 지금까지 나온 팀원 결과]\n${now || '(아직 없음 — 네가 첫 번째다)'}`,
  ].filter(Boolean);
}

/* ------------------------------------------------------------------ */
/* 대화 기억(요약)                                                      */
/* ------------------------------------------------------------------ */
/**
 * 요약이 필요한 오래된 메시지를 고릅니다.
 * 최근 MEMORY_KEEP 개를 뺀 나머지 중, 기존 기억(uptoId) 이후의 메시지 글자 수가 기준을 넘으면 대상.
 * @returns {{messages:object[], uptoId:string}|null}
 */
export function memoryCandidates(history, memory = null, { keep = MEMORY_KEEP, trigger = MEMORY_TRIGGER_CHARS } = {}) {
  const list = (history || []).filter((m) => m && m.role !== 'notice' && m.text);
  if (list.length <= keep) return null;
  const older = list.slice(0, list.length - keep);
  let start = 0;
  if (memory?.uptoId) {
    const idx = older.findIndex((m) => m.id === memory.uptoId);
    if (idx >= 0) start = idx + 1;
  }
  const fresh = older.slice(start);
  const chars = fresh.reduce((n, m) => n + String(m.text).length, 0);
  if (!fresh.length || chars < trigger) return null;
  return { messages: fresh, uptoId: fresh[fresh.length - 1].id };
}

export const MEMORY_SYSTEM = `너는 멀티에이전트 팀의 기록 담당이다. 팀 대화 요약 기억을 갱신한다.

규칙:
- 한국어, 마크다운 글머리표 8~15줄.
- 결정된 사항, 확정된 수치·조건(예산·기간·타깃), 만든 산출물과 핵심 문구, 남은 할 일, 사용자 선호를 남긴다.
- 인사·과정 설명·중복은 버린다. 근거 없는 내용은 만들지 않는다.
- 기존 기억이 있으면 합쳐서 한 덩어리로 다시 쓴다(오래된 것과 충돌하면 최신을 따른다).`;

async function updateMemory({ history, memory, agents, settings, signal, ev, lead, leadModel }) {
  const pick = memoryCandidates(history, memory);
  if (!pick) return memory;
  ev({ type: 'status', text: `${lead.name}${josa(lead.name, '이', '가')} 앞선 대화를 요약하는 중…` });
  try {
    const text = await chat({
      provider: leadModel.provider,
      apiKey: settings.providers?.[leadModel.provider]?.apiKey,
      baseUrl: settings.providers?.[leadModel.provider]?.baseUrl,
      model: leadModel.model,
      temperature: settings.temperature,
      signal,
      onUsage: (u) => ev({ type: 'usage', agentId: lead.id, usage: u, model: leadModel.model }),
      messages: [
        { role: 'system', content: MEMORY_SYSTEM },
        {
          role: 'user',
          content: [
            `[기존 기억]\n${memory?.text || '(없음)'}`,
            `[새로 요약할 대화]\n${buildTranscript(pick.messages, agents, { limit: 200, maxChars: 24000, perMsg: 2000 })}`,
          ].join('\n\n'),
        },
      ],
    });
    if (!text) return memory;
    const next = { text: text.trim(), uptoId: pick.uptoId, count: (memory?.count || 0) + pick.messages.length };
    ev({ type: 'memory', ...next });
    return next;
  } catch (e) {
    if (e.name === 'AbortError' || signal?.aborted) throw e;
    console.warn('[engine] 대화 요약 실패 — 기존 기억으로 진행:', e);
    return memory;
  }
}

/* ------------------------------------------------------------------ */
/* 검수 → 수정 라운드                                                   */
/* ------------------------------------------------------------------ */
const PASS_RE = /출고\s*가능/;
const FIX_RE = /(수정\s*후|수정\s*요청|수정이\s*필요|보완\s*필요|재작업|다시\s*작성|고쳐)/;

/**
 * 검수 결과에서 수정할 팀원을 고릅니다.
 * - "출고 가능"이고 수정 요청 표현이 없으면 수정 라운드 없음.
 * - "수정 요청" 뒤에 나온 @이름을 우선, 없으면 본문 전체의 @이름.
 * - 대장·검수 담당 본인은 제외, 최대 REVISION_LIMIT 명.
 */
export function reviewTargets(text, agents, { leadId = null, reviewerId = null, limit = REVISION_LIMIT } = {}) {
  const t = String(text || '');
  if (!t.trim()) return [];
  if (PASS_RE.test(t) && !FIX_RE.test(t)) return [];
  if (!FIX_RE.test(t)) return [];
  const at = t.search(/수정\s*요청/);
  const scope = at >= 0 ? t.slice(at) : t;
  const names = [...scope.matchAll(/@([0-9A-Za-z가-힣_]+)/g)].map((m) => m[1]);
  const out = [];
  for (const n of names) {
    const a = agents.find((x) => x.name === n);
    if (!a || a.id === leadId || a.id === reviewerId || isLeadId(a.id)) continue;
    if (!out.includes(a)) out.push(a);
    if (out.length >= limit) break;
  }
  return out;
}

/** 계획 → 채팅용 마크다운 */
export function planToMarkdown(steps, agents, note = '', mode = 'ops', settings = null, parallel = false) {
  if (!steps.length) return '이번 요청은 제가 바로 정리하겠습니다.';
  const rows = steps.map((s, i) => {
    const a = agents.find((x) => x.id === s.agentId);
    const model = s.model || (a ? resolveModel(a.model, settings).model : '');
    return `| ${i + 1} | @${a?.name || s.agentId} | ${String(s.task).replace(/\|/g, '/')} | \`${model}\` |`;
  });
  const head = mode === 'board'
    ? `각자 관점에서 아이디어를 ${parallel ? '동시에 ' : ''}내고, 제가 하나로 묶겠습니다.`
    : '앞사람 결과를 이어받아 순서대로 진행하고, 마지막에 제가 하나의 결과물로 정리합니다.';
  return [
    note ? `▶ ${note}\n` : '',
    '| # | 담당 | 맡길 일 | 모델 |',
    '|---|---|---|---|',
    ...rows,
    '',
    head,
  ].filter(Boolean).join('\n');
}

function rosterBlock(agents, settings = null) {
  return agents
    .map((a) => `- ${a.id} · ${a.name} (${a.roleKo}) — 모델 ${a.model || resolveModel(a.model, settings).model}`)
    .join('\n');
}

/** 공유 메모를 프롬프트에 붙입니다. */
function memoBlock(memo) {
  if (!memo) return '';
  const parts = [];
  if (memo.brief?.trim()) parts.push(`[프로젝트 브리프 — 항상 전제로 삼는다]\n${memo.brief.trim()}`);
  if (memo.rules?.trim()) parts.push(`[팀 규칙 — 반드시 지킨다]\n${memo.rules.trim()}`);
  return parts.length ? `\n\n---\n\n${parts.join('\n\n')}` : '';
}

function agentSystem(agent, agents, memo) {
  return `${agent.system || `너는 팀의 '${agent.name}'다. ${agent.roleKo || ''} 역할로 참여한다.`}

---
[팀 구성]
${rosterBlock(agents)}

[협업 규칙]
- 너는 팀 채팅방에 참여 중이다. "이번 작업"에 이미 나온 팀원 결과를 읽고, 그 위에 이어서 말한다.
- 앞사람이 낸 내용을 반복하지 말고 네 역할에서 새로운 정보·산출물만 더한다. 인사·동의 문구 없이 바로 일한다.
- 앞사람 결과와 충돌하면 무엇이 왜 다른지 한 줄로 밝힌다.
- 팀원에게 넘길 때는 @이름 으로 부른다.
- 출력은 마크다운.${memoBlock(memo)}`;
}

/** 계획 JSON 파싱 (코드펜스·앞뒤 설명 허용) */
export function parsePlan(raw) {
  if (!raw) return null;
  let s = String(raw).trim();
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fence) s = fence[1].trim();
  const start = s.indexOf('{');
  const end = s.lastIndexOf('}');
  if (start >= 0 && end > start) s = s.slice(start, end + 1);
  try {
    const j = JSON.parse(s);
    const steps = Array.isArray(j.steps) ? j.steps : [];
    const seen = new Set();
    return {
      steps: steps
        .filter((x) => x && typeof x.agent === 'string')
        .filter((x) => { if (seen.has(x.agent)) return false; seen.add(x.agent); return true; })
        .map((x) => ({ agentId: x.agent, task: String(x.task || '').trim() || '산출물을 작성한다' }))
        .slice(0, 6),
      note: String(j.note || '').trim(),
      artifactTitle: String(j.artifact || '').trim(),
    };
  } catch {
    return null;
  }
}

function fallbackPlan(agents, mode) {
  const pool = agents.filter((a) => !isLeadId(a.id));
  if (mode === 'board') {
    return pool.slice(0, 6).map((a) => ({ agentId: a.id, task: `${a.roleKo} 관점에서 아이디어 2개와 근거` }));
  }
  const picked = FALLBACK_PLAN.filter((id) => agents.some((a) => a.id === id));
  const list = picked.length ? picked : pool.slice(0, 3).map((a) => a.id);
  return list.map((id) => ({
    agentId: id,
    task: FALLBACK_TASKS[id] || `${agents.find((a) => a.id === id)?.roleKo || '담당'} 관점에서 산출물을 만든다.`,
  }));
}

const MODE_PLAN_LINE = {
  ops: '지휘실 모드: 대장이 일을 3~5단계로 쪼개 배분한다. 전략 → 리서치 → 제작 → 검수 순서를 지키고, 각 단계에 가장 맞는 에이전트를 고른다. 각 단계는 앞 단계 결과를 이어받는다.',
  board: '대회의실 모드: 브레인스토밍이다. 서로 다른 관점이 필요하므로 전문 에이전트를 가능한 한 많이 넣는다(최대 6명). 각자 독립적으로 동시에 아이디어를 낸다.',
  lounge: '라운지 모드: 가벼운 질문이다. 1~2명만 부르고 결과물 제작이 아니라 짧은 의견을 받는다.',
};

/** 동시성 제한 병렬 실행 */
async function pool(items, limit, fn, shouldStop = () => false) {
  let i = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length && !shouldStop()) {
      const idx = i;
      i += 1;
      // eslint-disable-next-line no-await-in-loop
      await fn(items[idx], idx);
    }
  });
  await Promise.all(workers);
}

const isFatal = (e) => e instanceof ApiError && (FATAL_STATUS.includes(e.status) || e.status === 0);

/* ------------------------------------------------------------------ */
/* 메인                                                                */
/* ------------------------------------------------------------------ */
export async function runLive({
  prompt, mention = null, all = false, mode = 'ops',
  agents, settings, memo = null, history = [], memory = null, signal, emit,
}) {
  const ev = (e) => emit?.(e);
  const noted = new Set();
  const reported = new Set();
  /** 이번 실행에서 팀원이 낸 결과(순서대로). 다음 팀원·최종 종합의 맥락이 됩니다. */
  const runLog = [];

  /** 에이전트의 실제 호출 모델을 정하고, 대체가 필요하면 한 번만 알립니다. */
  const resolveFor = (agent) => {
    const r = resolveModel(agent?.model, settings);
    if (r.substituted && !noted.has(agent.id)) {
      noted.add(agent.id);
      ev({
        type: 'notice', level: 'warn',
        text: `${agent.name}에 배정된 ${r.wanted}(${providerName(providerOfModel(r.wanted))}) 키가 없어 ${r.model} 로 대체했습니다. 설정에서 키를 넣으면 원래 모델로 돌아갑니다.`,
      });
    }
    return r;
  };

  /** 같은 오류 문구가 병렬 실행에서 여러 번 뜨지 않게 합니다. */
  const reportError = (message, extra = {}) => {
    if (reported.has(message)) return;
    reported.add(message);
    ev({ type: 'error', message, ...extra });
  };

  const ctx = {
    prompt, history, agents, settings, memo, signal, ev, resolveFor, runLog, reportError, memory,
  };

  try {
    if (!agents.length) {
      ev({ type: 'error', message: '에이전트가 없습니다. 사이드바에서 추가하세요.' });
      ev({ type: 'end', reason: 'error' });
      return;
    }
    const lead = leadOf(agents);

    /* ---------- 0. 대화 기억 갱신(오래된 대화가 길 때만) ---------- */
    {
      const lm = resolveModel(lead?.model, settings);
      if (lead && !lm.missingKey) {
        ctx.memory = await updateMemory({ history, memory, agents, settings, signal, ev, lead, leadModel: lm });
      }
    }

    /* ---------- 라운지: 대장(또는 지목된 에이전트)이 바로 답한다 ---------- */
    if (mode === 'lounge' && !all) {
      const who = mention && agents.some((a) => a.id === mention.id) ? mention : lead;
      ev({ type: 'plan', steps: [{ agentId: who.id, task: '가볍게 짧게 답한다', model: resolveModel(who.model, settings).model }], note: '', artifactTitle: '' });
      const r = await runAgent({
        ...ctx, agent: who, task: '가볍게 짧게 답한다. 인사 없이 3~6줄.', kind: 'msg', brief: true,
      });
      ev({ type: 'status', text: r === 'fatal' ? '중단됨' : '완료' });
      ev({ type: 'end', reason: r === 'fatal' ? 'error' : 'done' });
      return;
    }

    /* ---------- 1. 계획 ---------- */
    ev({ type: 'stage', id: 'plan', status: 'active' });
    ev({ type: 'status', text: `${lead?.name || '대장'}${josa(lead?.name, '이', '가')} 계획을 세우는 중…` });
    const leadModel = resolveFor(lead);
    if (leadModel.missingKey) {
      ev({ type: 'error', message: `API 키가 하나도 없습니다. 설정 → 연결에서 키를 넣거나 데모 모드를 켜세요.` });
      ev({ type: 'end', reason: 'error' });
      return;
    }

    let plan = null;
    let planErr = null;
    if (all) {
      plan = {
        steps: agents.filter((a) => !isLeadId(a.id)).map((a) => ({
          agentId: a.id,
          task: `${a.roleKo} 관점에서 핵심 한 가지를 짧게 제안`,
        })),
        note: '전원 의견을 동시에 모으겠습니다.',
        artifactTitle: '',
      };
    } else {
      try {
        const planRaw = await chat({
          provider: leadModel.provider,
          apiKey: settings.providers?.[leadModel.provider]?.apiKey,
          baseUrl: settings.providers?.[leadModel.provider]?.baseUrl,
          model: leadModel.model,
          temperature: settings.temperature,
          signal,
          jsonMode: true,
          onUsage: (u) => ev({ type: 'usage', agentId: lead.id, usage: u, model: leadModel.model }),
          onMeta: ({ retry }) => { if (retry) ev({ type: 'status', text: `계획 요청 재시도 중… (${retry.attempt}/2)` }); },
          messages: [
            {
              role: 'system',
              content: `${PLAN_SYSTEM}\n\n[현재 모드]\n${MODE_PLAN_LINE[mode] || MODE_PLAN_LINE.ops}\n\n[사용 가능한 에이전트]\n${rosterBlock(agents, settings)}`,
            },
            {
              role: 'user',
              content: [
                ctx.memory?.text ? `[앞선 대화 요약 — 팀 기억]\n${ctx.memory.text}` : '',
                `[지금까지의 팀 대화]\n${buildTranscript(history, agents, { limit: 8, maxChars: 3500 }) || '(아직 대화 없음)'}`,
                `[사용자 요청]\n${prompt}`,
                mention && !isLeadId(mention.id) ? `[참고] ${mention.name}${josa(mention.name, '이', '가')} 먼저 답변합니다. 같은 일을 다시 시키지 마세요.` : '',
                memoBlock(memo).trim(),
              ].filter(Boolean).join('\n\n'),
            },
          ],
        });
        plan = parsePlan(planRaw);
      } catch (e) {
        if (e.name === 'AbortError' || signal?.aborted) throw e;
        planErr = e;
        console.warn('[engine] 계획 생성 실패, 기본 계획 사용:', e);
      }
    }

    // 키/크레딧/모델 문제는 다음 요청도 똑같이 실패한다 → 즉시 중단
    if (planErr && isFatal(planErr)) {
      ev({ type: 'error', message: planErr.message });
      ev({ type: 'end', reason: 'error' });
      return;
    }

    if (!plan || !plan.steps.length) {
      plan = { steps: fallbackPlan(agents, mode), note: '기본 순서로 진행하겠습니다.', artifactTitle: '' };
    }
    plan.steps = plan.steps.filter((s) => agents.some((a) => a.id === s.agentId) && !isLeadId(s.agentId));
    if (!plan.steps.length) plan.steps = fallbackPlan(agents, mode);
    plan.steps = plan.steps.map((s) => {
      const a = agents.find((x) => x.id === s.agentId);
      return { ...s, model: resolveModel(a?.model, settings).model };
    });

    const parallel = all || mode === 'board';
    ev({ type: 'plan', steps: plan.steps, note: plan.note, artifactTitle: plan.artifactTitle, parallel });

    if (lead) {
      // @all 은 계획 표를 길게 보여주지 않습니다.
      const text = all
        ? `${plan.note || '의견을 모아보겠습니다.'}\n\n${plan.steps.map((s) => `@${agents.find((a) => a.id === s.agentId)?.name}`).join(' ')}`
        : planToMarkdown(plan.steps, agents, plan.note, mode, settings, parallel);
      ev({ type: 'agent-start', agentId: lead.id, kind: 'plan', model: leadModel.model, provider: leadModel.provider });
      ev({ type: 'agent-delta', agentId: lead.id, delta: text, full: text });
      ev({ type: 'agent-end', agentId: lead.id, kind: 'plan', ok: true });
    }
    ev({ type: 'stage', id: 'plan', status: 'done' });

    /* ---------- 2. 지목된 에이전트 먼저 ---------- */
    let fatal = false;
    if (mention && !isLeadId(mention.id) && agents.some((a) => a.id === mention.id)) {
      const r = await runAgent({
        ...ctx, agent: mention, task: '사용자가 직접 지목한 요청에 네 역할로서 답한다.',
      });
      if (r === 'fatal') fatal = true;
    }

    /* ---------- 3. 단계 실행 ---------- */
    const steps = plan.steps.filter((s) => !(mention && mention.id === s.agentId));
    if (!fatal && parallel) {
      ev({ type: 'status', text: `${steps.length}명이 동시에 작업 중…` });
      await pool(steps, PARALLEL_LIMIT, async (step) => {
        const agent = agents.find((a) => a.id === step.agentId);
        if (!agent) return;
        // 브레인스토밍은 서로의 답에 끌려가지 않도록(앵커링 방지) 이번 실행 결과를 공유하지 않습니다.
        const r = await runAgent({ ...ctx, agent, task: step.task, brief: true, isolated: true });
        if (r === 'fatal') fatal = true;
      }, () => fatal || signal?.aborted);
    } else if (!fatal) {
      for (const step of steps) {
        const agent = agents.find((a) => a.id === step.agentId);
        if (!agent) continue;
        // eslint-disable-next-line no-await-in-loop
        const r = await runAgent({ ...ctx, agent, task: step.task });
        if (r === 'fatal') { fatal = true; break; }
      }
    }
    if (signal?.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' });
    if (fatal) {
      ev({ type: 'end', reason: 'error' });
      return;
    }

    /* ---------- 3.5 검수 → 수정 라운드 (지휘실) ---------- */
    if (!parallel && mode === 'ops' && settings.reviewLoop !== false) {
      const review = [...runLog].reverse().find((r) => stageOf(agents.find((a) => a.id === r.agentId)) === 'review');
      const reviewer = review && agents.find((a) => a.id === review.agentId);
      const targets = review ? reviewTargets(review.text, agents, { leadId: lead?.id, reviewerId: review.agentId }) : [];
      if (targets.length) {
        ev({
          type: 'plan-add',
          steps: targets.map((a) => ({ agentId: a.id, task: `${reviewer?.name || '검수'} 의견 반영 수정본`, model: resolveModel(a.model, settings).model, revision: true })),
        });
        ev({ type: 'status', text: `검수 의견을 반영하는 중… (${targets.map((a) => a.name).join(', ')})` });
        for (const agent of targets) {
          // eslint-disable-next-line no-await-in-loop
          const r = await runAgent({
            ...ctx, agent, revision: true,
            task: `검수 담당 ${reviewer?.name || ''}의 의견 중 너에게 해당하는 수정 요청을 모두 반영해, 네 결과물의 **수정본(완성본)**을 다시 낸다. 첫 줄은 "▶ 수정:" 으로 무엇을 고쳤는지 한 문장, 그 다음 바로 쓸 수 있는 완성본.`,
          });
          if (r === 'fatal') { ev({ type: 'end', reason: 'error' }); return; }
        }
      }
    }

    /* ---------- 4. 최종 종합 ---------- */
    if (lead) {
      const ok = await runFinal({ ...ctx, lead, leadModel, all, mode });
      if (!ok) {
        ev({ type: 'end', reason: 'error' });
        return;
      }
    }

    ev({ type: 'status', text: '완료' });
    ev({ type: 'end', reason: 'done' });
  } catch (e) {
    if (e.name === 'AbortError' || signal?.aborted) {
      ev({ type: 'status', text: '중지됨' });
      ev({ type: 'end', reason: 'aborted' });
      return;
    }
    ev({ type: 'error', message: e instanceof ApiError ? e.message : `오류가 발생했습니다: ${e.message || e}` });
    ev({ type: 'end', reason: 'error' });
  }
}

/* ------------------------------------------------------------------ */
function stopNotice(ev, agent, stop) {
  if (stop === 'length') ev({ type: 'notice', level: 'warn', text: `${agent.name}의 답변이 길이 제한에 걸려 중간에 끝났습니다.` });
  if (stop === 'refusal') ev({ type: 'notice', level: 'warn', text: `${agent.name}의 모델이 안전 정책에 따라 답변을 거절했습니다. 요청 표현을 바꿔 다시 시도하세요.` });
  if (stop === 'filter') ev({ type: 'notice', level: 'warn', text: `${agent.name}의 답변이 프로바이더 콘텐츠 필터로 잘렸습니다.` });
}

async function runAgent({
  agent, task, prompt, history, agents, settings, memo, signal, ev, resolveFor, runLog, reportError, memory = null,
  kind = 'msg', brief = false, isolated = false, revision = false,
}) {
  const stage = stageOf(agent);
  const picked = resolveFor(agent);

  if (picked.missingKey) {
    reportError(`${agent.name}에 배정된 ${picked.model}(${providerName(picked.provider)}) 키가 없습니다. 설정 → 연결에서 ${providerName(picked.provider)} 키를 넣거나 에이전트 모델을 바꾸세요.`, { agentId: agent.id });
    return 'fatal';
  }

  ev({ type: 'stage', id: stage, status: 'active' });
  ev({ type: 'status', text: `${agent.name} 작업 중… (${picked.model})` });
  ev({ type: 'agent-start', agentId: agent.id, kind, model: picked.model, provider: picked.provider, revision });

  const lengthRule = brief
    ? '이번에는 짧게: 착수 한 줄 + 핵심 3~5줄. 아이디어라면 2~3개만.'
    : '길면 14줄 안쪽으로 압축한다. 실제로 쓸 수 있는 내용만.';

  const userContent = [
    ...contextBlocks(history, isolated ? [] : runLog, agents, { memory }),
    `[사용자 요청]\n${prompt}`,
    `[네가 맡은 일]\n${task}`,
    `지금 ${agent.name}${josa(agent.name, '으로', '로')}서 이어서 답해라. ${lengthRule}`,
  ].join('\n\n');

  let text = '';
  let stop = '';
  try {
    text = await chat({
      provider: picked.provider,
      apiKey: settings.providers?.[picked.provider]?.apiKey,
      baseUrl: settings.providers?.[picked.provider]?.baseUrl,
      model: picked.model,
      temperature: settings.temperature,
      signal,
      onUsage: (u) => ev({ type: 'usage', agentId: agent.id, usage: u, model: picked.model }),
      onMeta: (m) => {
        if (m.stop) stop = m.stop;
        if (m.retry) ev({ type: 'status', text: `${agent.name} 재시도 중… (${m.retry.attempt}/2)` });
      },
      messages: [
        { role: 'system', content: agentSystem(agent, agents, memo) },
        { role: 'user', content: userContent },
      ],
      onDelta: (delta, full) => { text = full; ev({ type: 'agent-delta', agentId: agent.id, delta, full }); },
    });
    if (text) runLog.push({ agentId: agent.id, text, revision });
    ev({ type: 'agent-end', agentId: agent.id, kind, ok: true });
    stopNotice(ev, agent, stop);
    ev({ type: 'stage', id: stage, status: 'done' });
    return 'ok';
  } catch (e) {
    if (e.name === 'AbortError' || signal?.aborted) {
      ev({ type: 'agent-end', agentId: agent.id, kind, ok: false, aborted: true });
      throw e;
    }
    const msg = e instanceof ApiError ? e.message : String(e.message || e);
    if (text) runLog.push({ agentId: agent.id, text });
    ev({ type: 'agent-end', agentId: agent.id, kind, ok: false });
    reportError(`${agent.name} 실패 — ${msg}`, { soft: true, agentId: agent.id });
    ev({ type: 'stage', id: stage, status: 'done' });
    return isFatal(e) ? 'fatal' : 'ok';
  }
}

async function runFinal({
  lead, leadModel, all, mode, prompt, history, agents, settings, memo, signal, ev, runLog, reportError, memory = null,
}) {
  ev({ type: 'stage', id: 'final', status: 'active' });
  ev({ type: 'status', text: `${lead.name}${josa(lead.name, '이', '가')} 결과를 종합하는 중…` });
  ev({ type: 'agent-start', agentId: lead.id, kind: 'final', model: leadModel.model, provider: leadModel.provider });

  const finalInstruction = all
    ? '\n\n이번 요청은 @all 라운드테이블이다. 결론 3줄 + 다음 액션 1줄로 아주 짧게.'
    : mode === 'board'
      ? '\n\n이번은 브레인스토밍이다. 가장 강한 아이디어 3개를 고르고, 왜 그런지와 첫 실행 한 줄을 붙여라.'
      : '\n\n검수 담당이 수정 요청을 냈다면 그 요청을 반영한 상태로 최종본을 낸다. 같은 팀원의 "수정본"이 있으면 처음 버전 대신 수정본을 기준으로 쓴다.';

  let stop = '';
  let acc = '';
  try {
    const finalText = await chat({
      provider: leadModel.provider,
      apiKey: settings.providers?.[leadModel.provider]?.apiKey,
      baseUrl: settings.providers?.[leadModel.provider]?.baseUrl,
      model: leadModel.model,
      temperature: settings.temperature,
      signal,
      onUsage: (u) => ev({ type: 'usage', agentId: lead.id, usage: u, model: leadModel.model }),
      onMeta: (m) => { if (m.stop) stop = m.stop; },
      messages: [
        { role: 'system', content: `${FINAL_SYSTEM}${finalInstruction}\n\n[팀 구성]\n${rosterBlock(agents, settings)}${memoBlock(memo)}` },
        {
          role: 'user',
          content: [
            `[사용자 원래 요청]\n${prompt}`,
            `[이번 작업에서 팀원들이 낸 결과 — 이것을 종합한다]\n${buildRunLog(runLog, agents, { perMsg: 3500, maxChars: 20000 }) || '(팀원 결과 없음 — 네가 직접 답한다)'}`,
            memory?.text ? `[참고: 앞선 대화 요약]\n${memory.text}` : '',
            `[참고: 이전 대화]\n${buildTranscript(history, agents, { limit: 6, maxChars: 3000 }) || '(없음)'}`,
          ].filter(Boolean).join('\n\n'),
        },
      ],
      onDelta: (d, full) => { acc = full; ev({ type: 'agent-delta', agentId: lead.id, delta: d, full }); },
    });
    if (!finalText && acc) ev({ type: 'agent-delta', agentId: lead.id, delta: '', full: acc });
    ev({ type: 'agent-end', agentId: lead.id, kind: 'final', ok: true });
    stopNotice(ev, lead, stop);
    ev({ type: 'stage', id: 'final', status: 'done' });
    return true;
  } catch (e) {
    if (e.name === 'AbortError' || signal?.aborted) {
      ev({ type: 'agent-end', agentId: lead.id, kind: 'final', ok: false, aborted: true });
      throw e;
    }
    ev({ type: 'agent-end', agentId: lead.id, kind: 'final', ok: false });
    reportError(`${lead.name} 최종 종합 실패 — ${e instanceof ApiError ? e.message : e.message || e}`, { agentId: lead.id });
    ev({ type: 'stage', id: 'final', status: 'done' });
    return false;
  }
}
