import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parsePlan, buildTranscript, buildRunLog, resolveModel, reviewTargets, memoryCandidates, planToMarkdown,
} from '../../js/engine.js';
import { DEFAULT_AGENTS, DEFAULT_SETTINGS } from '../../js/config.js';

const agents = structuredClone(DEFAULT_AGENTS);
const keys = (o = {}) => ({
  ...structuredClone(DEFAULT_SETTINGS),
  providers: {
    openai: { apiKey: o.openai || '' }, anthropic: { apiKey: o.anthropic || '' }, google: { apiKey: o.google || '' },
  },
});

test('parsePlan: 코드펜스·앞뒤 설명·중복 담당을 처리한다', () => {
  const raw = '계획입니다\n```json\n{"steps":[{"agent":"gemini","task":"조사"},{"agent":"gemini","task":"또"},{"agent":"keyring"}],"note":"n","artifact":"제목"}\n```\n끝';
  const p = parsePlan(raw);
  assert.deepEqual(p.steps.map((s) => s.agentId), ['gemini', 'keyring']);
  assert.equal(p.steps[1].task, '산출물을 작성한다');
  assert.equal(p.artifactTitle, '제목');
  assert.equal(parsePlan('JSON 아님'), null);
  assert.equal(parsePlan(''), null);
});

test('buildTranscript: 알림은 빼고, 첨부 이름을 붙이고, 길이를 자른다', () => {
  const msgs = [
    { role: 'user', text: '요청', attachments: [{ name: 'a.md', chars: 10 }] },
    { role: 'notice', text: '알림' },
    { role: 'agent', agentId: 'gemini', text: 'x'.repeat(5000) },
  ];
  const t = buildTranscript(msgs, agents, { perMsg: 100 });
  assert.match(t, /\[사용자\] 요청 \(첨부: a\.md\)/);
  assert.doesNotMatch(t, /알림/);
  assert.match(t, /\[제미나이\] x{100}…/);
  assert.ok(buildTranscript(msgs, agents, { maxChars: 50 }).length <= 51);
});

test('buildRunLog: 수정본 표시', () => {
  const t = buildRunLog([{ agentId: 'keyring', text: 'A' }, { agentId: 'keyring', text: 'B', revision: true }], agents);
  assert.match(t, /\[키링\] A/);
  assert.match(t, /\[키링\] \(수정본\) B/);
});

test('resolveModel: 키가 있으면 그대로, 없으면 기본 모델 → 다른 프로바이더 순으로 대체', () => {
  assert.deepEqual(resolveModel('claude-opus-5-5', keys({ anthropic: 'k' })), { model: 'claude-opus-5-5', provider: 'anthropic', substituted: false });
  const s1 = resolveModel('claude-opus-5-5', { ...keys({ openai: 'k' }), model: 'gpt-6.2-sol' });
  assert.equal(s1.model, 'gpt-6.2-sol');
  assert.equal(s1.substituted, true);
  const s2 = resolveModel('claude-opus-5-5', { ...keys({ google: 'k' }), model: 'gpt-6.2-sol' });
  assert.equal(s2.provider, 'google');
  assert.equal(resolveModel('claude-opus-5-5', keys()).missingKey, true);
});

test('reviewTargets: 통과면 없음, 수정 요청이면 대상(대장·검수자 제외, 최대 2명)', () => {
  const opts = { leadId: 'claude', reviewerId: 'buoy' };
  assert.deepEqual(reviewTargets('문제 없음. **출고 가능**.', agents, opts), []);
  assert.deepEqual(reviewTargets('좋습니다. @키링 잘했어요.', agents, opts), [], '수정 표현이 없으면 없음');
  const t = '@뮤즈 컨셉은 좋음.\n**수정 요청**: @클로드 확인, @부이 , @키링 카피 수정, @베프 일정, @루나 지표';
  assert.deepEqual(reviewTargets(t, agents, opts).map((a) => a.id), ['keyring', 'beff']);
  assert.deepEqual(reviewTargets('보완 필요: @루나 지표 근거', agents, opts).map((a) => a.id), ['luna']);
});

test('memoryCandidates: 최근 대화는 남기고, 오래된 대화가 길 때만 요약 대상', () => {
  const mk = (n, len) => Array.from({ length: n }, (_, i) => ({ id: `m${i}`, role: i % 2 ? 'agent' : 'user', agentId: 'gemini', text: 'x'.repeat(len) }));
  assert.equal(memoryCandidates(mk(10, 2000)), null, '12개 이하');
  assert.equal(memoryCandidates(mk(20, 100)), null, '짧으면 없음');
  const pick = memoryCandidates(mk(20, 1000));
  assert.equal(pick.messages.length, 8);
  assert.equal(pick.uptoId, 'm7');
  assert.equal(memoryCandidates(mk(20, 1000), { text: 's', uptoId: 'm7' }), null, '이미 요약된 범위는 다시 안 함');
  assert.equal(memoryCandidates(mk(40, 1000), { text: 's', uptoId: 'm7' }).messages[0].id, 'm8');
});

test('planToMarkdown: 표에 모델과 담당이 들어간다', () => {
  const md = planToMarkdown([{ agentId: 'gemini', task: 'a|b', model: 'gemini-4-hydrogen' }], agents, '노트');
  assert.match(md, /\| 1 \| @제미나이 \| a\/b \| `gemini-4-hydrogen` \|/);
  assert.match(md, /^▶ 노트/);
});
