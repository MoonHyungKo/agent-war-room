/**
 * engine.js — OpenAI 기반 멀티에이전트 오케스트레이션.
 *
 * 채널 모드에 따라 파이프라인이 달라집니다.
 *   ops    (지휘실)  : 캡틴 계획 → 배분 → 실행 → 검수 → 최종 종합
 *   board  (대회의실): 캡틴 프레임 → 전원 아이디어 → 캡틴 종합
 *   lounge (라운지)  : 필요한 1~2명이 짧게 답변 (결과물 생성 없음)
 *   @all            : 전원이 짧게 한마디 → 캡틴 wrap
 *
 * UI와는 아래 이벤트만 주고받습니다. (demo.js 도 같은 이벤트를 냅니다)
 *   {type:'status', text}
 *   {type:'stage', id, status:'active'|'done'}
 *   {type:'plan', steps:[{agentId, task}], note, artifactTitle}
 *   {type:'agent-start', agentId, kind:'plan'|'msg'|'final'}
 *   {type:'agent-delta', agentId, delta, full}
 *   {type:'agent-end', agentId, kind}
 *   {type:'usage', agentId, usage:{in,out}}
 *   {type:'error', message, soft?}
 *   {type:'end', reason:'done'|'aborted'|'error'}
 */

import { chat, ApiError } from './openai.js';
import {
  PLAN_SYSTEM, FINAL_SYSTEM, FALLBACK_PLAN, STAGES, MODE_INFO,
} from './config.js';

/** 이 상태코드는 파이프라인을 계속해도 결과가 같으므로 즉시 중단한다. */
const FATAL_STATUS = [401, 403, 404, 429];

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
export function buildTranscript(messages, agents, { limit = 18, maxChars = 9000 } = {}) {
  const nameOf = (id) => agents.find((a) => a.id === id)?.name || '에이전트';
  const rows = [];
  for (const m of messages.slice(-limit)) {
    if (m.role === 'user') rows.push(`[사용자] ${clip(m.text, 1200)}`);
    else if (m.role === 'notice') continue;
    else if (m.text) rows.push(`[${nameOf(m.agentId)}] ${clip(m.text, 1600)}`);
  }
  let out = rows.join('\n\n');
  if (out.length > maxChars) out = out.slice(out.length - maxChars);
  return out || '(아직 대화 없음)';
}

/** 계획 → 채팅용 마크다운 */
export function planToMarkdown(steps, agents, note = '', mode = 'ops') {
  if (!steps.length) return '이번 요청은 제가 바로 정리하겠습니다.';
  const rows = steps.map((s, i) => {
    const a = agents.find((x) => x.id === s.agentId);
    return `| ${i + 1} | @${a?.name || s.agentId} | ${String(s.task).replace(/\|/g, '/')} |`;
  });
  const head = mode === 'board'
    ? '각자 관점에서 아이디어를 내고, 제가 하나로 묶겠습니다.'
    : '순서대로 진행하고, 마지막에 제가 하나의 결과물로 정리합니다.';
  return [
    note ? `${note}\n` : '',
    '| # | 담당 | 맡길 일 |',
    '|---|---|---|',
    ...rows,
    '',
    head,
  ].filter(Boolean).join('\n');
}

function rosterBlock(agents) {
  return agents.map((a) => `- ${a.id} · ${a.name} (${a.roleKo})`).join('\n');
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
  return `${agent.system || `너는 팀의 '${agent.name}'다.`}

---
[팀 구성]
${rosterBlock(agents)}

[협업 규칙]
- 너는 팀 채팅방에 참여 중이다. 다른 팀원의 발언 뒤에 이어서 말한다.
- 네 역할에서 새로운 정보·산출물만 더한다. 인사·동의 문구 없이 바로 일한다.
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
    return {
      steps: steps
        .filter((x) => x && typeof x.agent === 'string')
        .map((x) => ({ agentId: x.agent, task: String(x.task || '').trim() || '산출물을 작성한다' }))
        .slice(0, 5),
      note: String(j.note || '').trim(),
      artifactTitle: String(j.artifact || '').trim(),
    };
  } catch {
    return null;
  }
}

function fallbackPlan(agents, mode) {
  const pool = agents.filter((a) => a.id !== 'captain');
  if (mode === 'board') {
    return pool.map((a) => ({ agentId: a.id, task: `${a.roleKo} 관점에서 아이디어 2개와 근거` }));
  }
  return FALLBACK_PLAN
    .filter((id) => agents.some((a) => a.id === id))
    .map((id) => ({
      agentId: id,
      task: id === 'scout' ? '시장·타깃 맥락을 조사해 인사이트를 낸다.'
        : id === 'writer' ? '조사된 내용으로 카피·문서 초안을 쓴다.'
        : '초안의 허점과 리스크를 검수한다.',
    }));
}

const MODE_PLAN_LINE = {
  ops: '지휘실 모드: 캡틴이 일을 2~4단계로 쪼개 배분한다. 조사(scout) → 제작(writer/visual) → 검수(critic) 순서.',
  board: '대회의실 모드: 브레인스토밍이다. 서로 다른 관점이 필요하므로 전문 에이전트를 가능한 한 모두 넣는다(최대 4명). 각자 아이디어를 내게 한다.',
  lounge: '라운지 모드: 가벼운 질문이다. 1~2명만 부르고 결과물 제작이 아니라 짧은 의견을 받는다.',
};

/* ------------------------------------------------------------------ */
/* 메인                                                                */
/* ------------------------------------------------------------------ */
export async function runLive({
  prompt, mention = null, all = false, mode = 'ops',
  agents, settings, memo = null, history = [], signal, emit,
}) {
  const ev = (e) => emit?.(e);
  const base = {
    apiKey: settings.apiKey,
    baseUrl: settings.baseUrl,
    model: settings.model,
    temperature: settings.temperature,
    signal,
  };
  const countUsage = (agentId) => (u) => ev({ type: 'usage', agentId, usage: u });

  try {
    /* ---------- 라운지 & 지목 없음: 캡틴이 바로 답한다 ---------- */
    if (mode === 'lounge' && !mention && !all) {
      const captain = agents.find((a) => a.id === 'captain') || agents[0];
      await runAgent({
        agent: captain, task: '가볍게 짧게 답한다. 인사 없이 3~6줄.', prompt, history,
        agents, settings, memo, signal, ev, kind: 'msg', brief: true,
      });
      ev({ type: 'status', text: '완료' });
      ev({ type: 'end', reason: 'done' });
      return;
    }

    /* ---------- 1. 계획 ---------- */
    ev({ type: 'stage', id: 'plan', status: 'active' });
    ev({ type: 'status', text: '캡틴이 계획을 세우는 중…' });

    let plan = null;
    let planErr = null;
    if (all) {
      plan = {
        steps: agents.filter((a) => a.id !== 'captain').map((a) => ({
          agentId: a.id,
          task: `${a.roleKo} 관점에서 핵심 한 가지를 짧게 제안`,
        })),
        note: '전원 의견을 빠르게 모으겠습니다.',
        artifactTitle: '',
      };
    } else {
      try {
        const planRaw = await chat({
          ...base,
          jsonMode: true,
          onUsage: countUsage('captain'),
          messages: [
            {
              role: 'system',
              content: `${PLAN_SYSTEM}\n\n[현재 모드]\n${MODE_PLAN_LINE[mode] || MODE_PLAN_LINE.ops}\n\n[사용 가능한 에이전트]\n${rosterBlock(agents)}`,
            },
            {
              role: 'user',
              content: [
                `[지금까지의 팀 대화]\n${buildTranscript(history, agents, { limit: 8, maxChars: 3500 })}`,
                `[사용자 요청]\n${prompt}`,
                mention && mention.id !== 'captain' ? `[참고] ${mention.name}이(가) 먼저 답변합니다. 같은 일을 다시 시키지 마세요.` : '',
                memoBlock(memo).trim(),
              ].filter(Boolean).join('\n\n'),
            },
          ],
        });
        plan = parsePlan(planRaw);
      } catch (e) {
        if (e.name === 'AbortError') throw e;
        planErr = e;
        console.warn('[engine] 계획 생성 실패, 기본 계획 사용:', e);
      }
    }

    // 키/크레딧/모델 문제는 다음 요청도 똑같이 실패한다 → 즉시 중단
    if (planErr instanceof ApiError && FATAL_STATUS.includes(planErr.status)) {
      ev({ type: 'error', message: planErr.message });
      ev({ type: 'end', reason: 'error' });
      return;
    }

    if (!plan || !plan.steps.length) {
      plan = { steps: fallbackPlan(agents, mode), note: '기본 순서로 진행하겠습니다.', artifactTitle: '' };
    }
    plan.steps = plan.steps.filter((s) => agents.some((a) => a.id === s.agentId) && s.agentId !== 'captain');
    if (!plan.steps.length) plan.steps = fallbackPlan(agents, mode);

    ev({ type: 'plan', steps: plan.steps, note: plan.note, artifactTitle: plan.artifactTitle });

    const captain = agents.find((a) => a.id === 'captain');
    if (captain) {
      // 라운지·@all 은 계획 표를 길게 보여주지 않습니다.
      const text = (mode === 'lounge' || all)
        ? `${plan.note || '의견을 모아보겠습니다.'}\n\n${plan.steps.map((s) => `@${agents.find((a) => a.id === s.agentId)?.name}`).join(' ')}`
        : planToMarkdown(plan.steps, agents, plan.note, mode);
      ev({ type: 'agent-start', agentId: 'captain', kind: 'plan' });
      ev({ type: 'agent-delta', agentId: 'captain', delta: text, full: text });
      ev({ type: 'agent-end', agentId: 'captain', kind: 'plan' });
    }
    ev({ type: 'stage', id: 'plan', status: 'done' });

    /* ---------- 2. 지목된 에이전트 먼저 ---------- */
    if (mention && mention.id !== 'captain' && agents.some((a) => a.id === mention.id)) {
      await runAgent({
        agent: mention, task: '사용자가 직접 지목한 요청에 네 역할로서 답한다.',
        prompt, history, agents, settings, memo, signal, ev,
      });
    }

    /* ---------- 3. 단계 실행 ---------- */
    let fatal = false;
    for (const step of plan.steps) {
      const agent = agents.find((a) => a.id === step.agentId);
      if (!agent) continue;
      if (mention && mention.id === agent.id) continue; // 이미 답한 에이전트
      const brief = all || mode === 'board';
      const result = await runAgent({
        agent, task: step.task, prompt, history, agents, settings, memo, signal, ev, brief,
      });
      if (result === 'fatal') { fatal = true; break; }
    }
    if (fatal) {
      ev({ type: 'end', reason: 'error' });
      return;
    }

    /* ---------- 4. 최종 종합 ---------- */
    const needsFinal = mode !== 'lounge' || all;
    if (captain && needsFinal) {
      ev({ type: 'stage', id: 'final', status: 'active' });
      ev({ type: 'status', text: '캡틴이 결과를 종합하는 중…' });
      ev({ type: 'agent-start', agentId: 'captain', kind: 'final' });

      const finalInstruction = all
        ? '\n\n이번 요청은 @all 라운드테이블이다. 결론 3줄 + 다음 액션 1줄로 아주 짧게.'
        : mode === 'board'
          ? '\n\n이번은 브레인스토밍이다. 가장 강한 아이디어 3개를 고르고, 왜 그런지와 첫 실행 한 줄을 붙여라.'
          : '';

      let acc = '';
      const finalText = await chat({
        ...base,
        onUsage: countUsage('captain'),
        messages: [
          { role: 'system', content: `${FINAL_SYSTEM}${finalInstruction}\n\n[팀 구성]\n${rosterBlock(agents)}${memoBlock(memo)}` },
          {
            role: 'user',
            content: [
              `[사용자 원래 요청]\n${prompt}`,
              `[팀 대화 전문]\n${buildTranscript(history, agents, { limit: 30, maxChars: 12000 })}`,
            ].join('\n\n'),
          },
        ],
        onDelta: (_d, full) => { acc = full; ev({ type: 'agent-delta', agentId: 'captain', delta: _d, full }); },
      });

      if (!finalText && acc) ev({ type: 'agent-delta', agentId: 'captain', delta: '', full: acc });
      ev({ type: 'agent-end', agentId: 'captain', kind: 'final' });
      ev({ type: 'stage', id: 'final', status: 'done' });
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
async function runAgent({
  agent, task, prompt, history, agents, settings, memo, signal, ev, kind = 'msg', brief = false,
}) {
  const stage = stageOf(agent);
  ev({ type: 'stage', id: stage, status: 'active' });
  ev({ type: 'status', text: `${agent.name} 작업 중…` });
  ev({ type: 'agent-start', agentId: agent.id, kind });

  const lengthRule = brief
    ? '이번에는 짧게: 착수 한 줄 + 핵심 3~5줄. 아이디어라면 2~3개만.'
    : '길면 12줄 안쪽으로 압축한다. 실제로 쓸 수 있는 내용만.';

  const userContent = [
    `[지금까지의 팀 대화]\n${buildTranscript(history, agents)}`,
    `[사용자 요청]\n${prompt}`,
    `[네가 맡은 일]\n${task}`,
    `지금 ${agent.name}으로서 이 대화에 이어서 답해라. ${lengthRule}`,
  ].join('\n\n');

  try {
    await chat({
      apiKey: settings.apiKey,
      baseUrl: settings.baseUrl,
      model: settings.model,
      temperature: settings.temperature,
      signal,
      onUsage: (u) => ev({ type: 'usage', agentId: agent.id, usage: u }),
      messages: [
        { role: 'system', content: agentSystem(agent, agents, memo) },
        { role: 'user', content: userContent },
      ],
      onDelta: (delta, full) => ev({ type: 'agent-delta', agentId: agent.id, delta, full }),
    });
    ev({ type: 'agent-end', agentId: agent.id, kind });
    ev({ type: 'stage', id: stage, status: 'done' });
    ev({ type: 'status', text: '다음 단계로…' });
    return 'ok';
  } catch (e) {
    if (e.name === 'AbortError' || signal?.aborted) throw e;
    const msg = e instanceof ApiError ? e.message : String(e.message || e);
    ev({ type: 'error', message: `${agent.name} 실패 — ${msg}`, soft: true });
    ev({ type: 'agent-end', agentId: agent.id, kind });
    ev({ type: 'stage', id: stage, status: 'done' });
    return e instanceof ApiError && FATAL_STATUS.includes(e.status) ? 'fatal' : 'ok';
  }
}
