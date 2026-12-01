import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handle } from '../../proxy/worker.js';

const env = { ACCESS_TOKEN: 'tok-123', OPENAI_API_KEY: 'sk-real', ANTHROPIC_API_KEY: 'ant-real', GEMINI_API_KEY: 'g-real', ALLOWED_ORIGINS: 'https://app.example' };
const req = (path, { method = 'POST', headers = {}, body = '{}' } = {}) =>
  new Request(`https://proxy.example${path}`, { method, headers: { origin: 'https://app.example', 'content-type': 'application/json', ...headers }, body: method === 'POST' ? body : undefined });
const upstream = (seen) => async (url, init) => { seen.push({ url, headers: Object.fromEntries(init.headers) }); return new Response('data: {}\n\n', { status: 200, headers: { 'content-type': 'text/event-stream' } }); };

test('프리플라이트(OPTIONS) 허용 · CORS 헤더', async () => {
  const r = await handle(new Request('https://proxy.example/openai/chat/completions', { method: 'OPTIONS', headers: { origin: 'https://app.example' } }), env);
  assert.equal(r.status, 204);
  assert.equal(r.headers.get('access-control-allow-origin'), 'https://app.example');
});

test('허용되지 않은 출처 · 잘못된 토큰 · 막힌 경로', async () => {
  const bad = await handle(new Request('https://proxy.example/openai/chat/completions', { method: 'POST', headers: { origin: 'https://evil.example', authorization: 'Bearer tok-123' }, body: '{}' }), env, upstream([]));
  assert.equal(bad.status, 403);
  assert.equal((await handle(req('/openai/chat/completions', { headers: { authorization: 'Bearer nope' } }), env, upstream([]))).status, 401);
  assert.equal((await handle(req('/openai/files', { headers: { authorization: 'Bearer tok-123' } }), env, upstream([]))).status, 404);
  assert.equal((await handle(req('/other/x'), env, upstream([]))).status, 404);
});

test('토큰 → 실제 키로 바꿔 전달(3사), 쿼리 key= 제거, 스트림 그대로', async () => {
  const seen = [];
  const f = upstream(seen);
  const r1 = await handle(req('/openai/chat/completions', { headers: { authorization: 'Bearer tok-123' } }), env, f);
  assert.equal(r1.status, 200);
  assert.equal(r1.headers.get('content-type'), 'text/event-stream');
  assert.equal(seen[0].url, 'https://api.openai.com/v1/chat/completions');
  assert.equal(seen[0].headers.authorization, 'Bearer sk-real');

  await handle(req('/anthropic/messages', { headers: { 'x-api-key': 'tok-123', 'anthropic-version': '2023-06-01' } }), env, f);
  assert.equal(seen[1].url, 'https://api.anthropic.com/v1/messages');
  assert.equal(seen[1].headers['x-api-key'], 'ant-real');
  assert.equal(seen[1].headers['anthropic-dangerous-direct-browser-access'], undefined);

  await handle(req('/google/models/gemini-4-neon:streamGenerateContent?alt=sse&key=leak', { headers: { 'x-goog-api-key': 'tok-123' } }), env, f);
  assert.equal(seen[2].url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-4-neon:streamGenerateContent?alt=sse');
  assert.equal(seen[2].headers['x-goog-api-key'], 'g-real');
});

test('키가 없는 프로바이더는 501', async () => {
  const r = await handle(req('/openai/chat/completions', { headers: { authorization: 'Bearer tok-123' } }), { ...env, OPENAI_API_KEY: '' }, upstream([]));
  assert.equal(r.status, 501);
});
