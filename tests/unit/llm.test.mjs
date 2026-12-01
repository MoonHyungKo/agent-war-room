import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { chat, testKey, ApiError } from '../../js/llm.js';

const realFetch = globalThis.fetch;
let calls = [];
const sse = (events) => events.map((e) => (typeof e === 'string' ? e : `data: ${JSON.stringify(e)}`)).join('\n\n') + '\n\n';
const respond = (queue) => {
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), init, body: init?.body ? JSON.parse(init.body) : null });
    const next = queue.shift();
    if (!next) throw new Error('예상보다 많은 요청');
    if (next instanceof Error) throw next;
    return new Response(next.body, { status: next.status || 200, headers: next.headers || { 'content-type': 'text/event-stream' } });
  };
};
beforeEach(() => { calls = []; });
afterEach(() => { globalThis.fetch = realFetch; });

const msgs = [{ role: 'system', content: 'sys' }, { role: 'user', content: 'hi' }];

test('OpenAI SSE: 텍스트 누적 · usage · 종료 사유 length', async () => {
  respond([{ body: sse([{ choices: [{ delta: { content: '안녕' } }] }, { choices: [{ delta: { content: '하세요' }, finish_reason: 'length' }] }, { choices: [], usage: { prompt_tokens: 7, completion_tokens: 3 } }, 'data: [DONE]']) }]);
  const deltas = []; const usage = []; const meta = [];
  const out = await chat({ provider: 'openai', apiKey: 'k', model: 'gpt-6.2-sol', messages: msgs, onDelta: (d) => deltas.push(d), onUsage: (u) => usage.push(u), onMeta: (m) => meta.push(m) });
  assert.equal(out, '안녕하세요');
  assert.deepEqual(usage, [{ in: 7, out: 3 }]);
  assert.ok(meta.some((m) => m.stop === 'length'));
  assert.equal(calls[0].init.headers.Authorization, 'Bearer k');
  assert.equal(calls[0].body.stream_options.include_usage, true);
  assert.equal('temperature' in calls[0].body, false, 'temp 미지원 모델');
});

test('Anthropic SSE: thinking 제외 · usage 합산 · refusal · 헤더 · max_tokens', async () => {
  respond([{ body: sse([
    { type: 'message_start', message: { usage: { input_tokens: 11, output_tokens: 1 } } },
    { type: 'content_block_delta', delta: { type: 'thinking_delta', thinking: '비밀' } },
    { type: 'content_block_delta', delta: { type: 'text_delta', text: '답' } },
    { type: 'message_delta', delta: { stop_reason: 'refusal' }, usage: { output_tokens: 9 } },
  ]) }]);
  const usage = []; const meta = [];
  const out = await chat({ provider: 'anthropic', apiKey: 'ak', model: 'claude-opus-5-5', messages: msgs, onDelta: () => {}, onUsage: (u) => usage.push(u), onMeta: (m) => meta.push(m) });
  assert.equal(out, '답');
  assert.deepEqual(usage, [{ in: 11, out: 9 }]);
  assert.ok(meta.some((m) => m.stop === 'refusal'));
  const h = calls[0].init.headers;
  assert.equal(h['x-api-key'], 'ak');
  assert.equal(h['anthropic-dangerous-direct-browser-access'], 'true');
  assert.equal(calls[0].body.max_tokens, 16000);
  assert.equal(calls[0].body.system, 'sys');
});

test('Gemini SSE: 키는 헤더로 · usage 는 마지막 누적값 1회 · thought 제외', async () => {
  respond([{ body: sse([
    { candidates: [{ content: { parts: [{ text: 'A' }] } }], usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 1 } },
    { candidates: [{ content: { parts: [{ text: '생각', thought: true }, { text: 'B' }] }, finishReason: 'MAX_TOKENS' }], usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 4, thoughtsTokenCount: 2 } },
  ]) }]);
  const usage = []; const meta = [];
  const out = await chat({ provider: 'google', apiKey: 'gk', model: 'gemini-4-hydrogen', messages: msgs, onDelta: () => {}, onUsage: (u) => usage.push(u), onMeta: (m) => meta.push(m) });
  assert.equal(out, 'AB');
  assert.deepEqual(usage, [{ in: 5, out: 6 }]);
  assert.ok(meta.some((m) => m.stop === 'length'));
  assert.equal(calls[0].init.headers['x-goog-api-key'], 'gk');
  assert.doesNotMatch(calls[0].url, /key=/);
});

test('재시도: 503 → 성공, 재시도 정보를 알린다', async () => {
  respond([
    { status: 503, body: JSON.stringify({ error: { message: 'busy' } }), headers: { 'content-type': 'application/json', 'retry-after': '0' } },
    { body: sse([{ choices: [{ delta: { content: 'ok' } }] }, 'data: [DONE]']) },
  ]);
  const meta = [];
  const out = await chat({ provider: 'openai', apiKey: 'k', model: 'gpt-6.2-sol', messages: msgs, onDelta: () => {}, onMeta: (m) => meta.push(m) });
  assert.equal(out, 'ok');
  assert.equal(calls.length, 2);
  assert.ok(meta.some((m) => m.retry?.status === 503));
});

test('401 은 재시도하지 않고 ApiError(401)', async () => {
  respond([{ status: 401, body: JSON.stringify({ error: { message: 'bad key' } }), headers: { 'content-type': 'application/json' } }]);
  await assert.rejects(
    chat({ provider: 'openai', apiKey: 'k', model: 'gpt-6.2-sol', messages: msgs, onDelta: () => {} }),
    (e) => e instanceof ApiError && e.status === 401 && /올바르지 않습니다/.test(e.message),
  );
  assert.equal(calls.length, 1);
});

test('네트워크 오류는 재시도 후 친절한 메시지', async () => {
  respond([new TypeError('Failed to fetch'), new TypeError('Failed to fetch'), new TypeError('Failed to fetch')]);
  await assert.rejects(
    chat({ provider: 'anthropic', apiKey: 'k', model: 'claude-sonnet-5-5', messages: msgs, onDelta: () => {} }),
    (e) => e instanceof ApiError && /네트워크 오류/.test(e.message),
  );
  assert.equal(calls.length, 3);
});

test('키 없음 · 모델 없음은 요청 전에 막는다', async () => {
  await assert.rejects(chat({ provider: 'openai', apiKey: '', model: 'gpt-6.2-sol', messages: msgs }), /키가 없습니다/);
  await assert.rejects(chat({ provider: 'openai', apiKey: 'k', model: '', messages: msgs }), /모델 ID/);
});

test('testKey: 모델 ID 목록을 돌려준다(Gemini 는 models/ 접두사 제거)', async () => {
  respond([{ body: JSON.stringify({ models: [{ name: 'models/gemini-4-neon', supportedGenerationMethods: ['generateContent'] }, { name: 'models/embed', supportedGenerationMethods: ['embedContent'] }] }), headers: { 'content-type': 'application/json' } }]);
  const r = await testKey({ provider: 'google', apiKey: 'gk' });
  assert.deepEqual(r.ids, ['gemini-4-neon']);
  assert.equal(calls[0].init.headers['x-goog-api-key'], 'gk');
});
