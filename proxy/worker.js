/**
 * proxy/worker.js — Agent War Room 보안 프록시 (Cloudflare Workers)
 *
 * 브라우저에는 실제 API 키 대신 "접근 토큰"만 둡니다. 이 Worker 가
 *   1) 요청 출처(Origin)가 허용 목록에 있는지,
 *   2) 접근 토큰이 맞는지 확인한 뒤,
 *   3) 토큰을 서버에 보관한 실제 키로 바꿔 각사 API 로 전달하고 응답(SSE 포함)을 그대로 흘려보냅니다.
 *
 * 경로
 *   /openai/*     → https://api.openai.com/v1/*                        (Authorization: Bearer <토큰>)
 *   /anthropic/*  → https://api.anthropic.com/v1/*                     (x-api-key: <토큰>)
 *   /google/*     → https://generativelanguage.googleapis.com/v1beta/* (x-goog-api-key: <토큰>)
 *
 * 앱 설정 → 연결 → "보안 프록시로 한 번에 설정" 에 Worker 주소와 접근 토큰을 넣으면 됩니다.
 *
 * 환경 변수(시크릿): ACCESS_TOKEN, OPENAI_API_KEY, ANTHROPIC_API_KEY, GEMINI_API_KEY
 * 일반 변수: ALLOWED_ORIGINS (쉼표 구분, 예: "https://you.github.io,http://localhost:8080")
 */

const UPSTREAM = {
  openai: 'https://api.openai.com/v1',
  anthropic: 'https://api.anthropic.com/v1',
  google: 'https://generativelanguage.googleapis.com/v1beta',
};

const ALLOWED_PATHS = {
  openai: [/^\/chat\/completions$/, /^\/models$/],
  anthropic: [/^\/messages$/, /^\/models$/],
  google: [/^\/models$/, /^\/models\/[\w.\-]+:(streamGenerateContent|generateContent)$/],
};

const MAX_BODY = 2 * 1024 * 1024; // 2MB

function corsHeaders(origin) {
  return {
    'Access-Control-Allow-Origin': origin || '*',
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
    'Access-Control-Allow-Headers': 'content-type,authorization,x-api-key,x-goog-api-key,anthropic-version,anthropic-dangerous-direct-browser-access,anthropic-beta',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

const json = (status, message, headers = {}) =>
  new Response(JSON.stringify({ error: { message } }), { status, headers: { 'content-type': 'application/json', ...headers } });

/** 길이가 달라도 같은 시간에 비교합니다. */
function safeEqual(a, b) {
  const x = new TextEncoder().encode(String(a || ''));
  const y = new TextEncoder().encode(String(b || ''));
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i += 1) diff |= (x[i] || 0) ^ (y[i] || 0);
  return diff === 0;
}

function tokenOf(provider, headers) {
  if (provider === 'openai') return (headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (provider === 'anthropic') return headers.get('x-api-key') || '';
  return headers.get('x-goog-api-key') || '';
}

export async function handle(request, env, fetchImpl = fetch) {
  const origin = request.headers.get('origin') || '';
  const allowed = String(env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  const originOk = !allowed.length || allowed.includes(origin);
  const cors = corsHeaders(originOk ? origin : '');

  if (request.method === 'OPTIONS') return new Response(null, { status: originOk ? 204 : 403, headers: cors });
  if (!originOk) return json(403, '허용되지 않은 출처입니다.', cors);
  if (!['GET', 'POST'].includes(request.method)) return json(405, 'GET/POST 만 허용합니다.', cors);

  const url = new URL(request.url);
  const m = url.pathname.match(/^\/(openai|anthropic|google)(\/.*)$/);
  if (!m) return json(404, '경로는 /openai, /anthropic, /google 로 시작해야 합니다.', cors);
  const [, provider, rest] = m;
  if (!ALLOWED_PATHS[provider].some((re) => re.test(rest))) return json(404, '허용되지 않은 API 경로입니다.', cors);

  if (!env.ACCESS_TOKEN) return json(500, '프록시에 ACCESS_TOKEN 이 설정되지 않았습니다.', cors);
  if (!safeEqual(tokenOf(provider, request.headers), env.ACCESS_TOKEN)) return json(401, '접근 토큰이 올바르지 않습니다.', cors);

  const realKey = { openai: env.OPENAI_API_KEY, anthropic: env.ANTHROPIC_API_KEY, google: env.GEMINI_API_KEY }[provider];
  if (!realKey) return json(501, `${provider} 키가 프록시에 설정되지 않았습니다.`, cors);

  const len = Number(request.headers.get('content-length') || 0);
  if (len > MAX_BODY) return json(413, '요청이 너무 큽니다.', cors);

  const headers = new Headers();
  headers.set('content-type', request.headers.get('content-type') || 'application/json');
  if (provider === 'openai') headers.set('authorization', `Bearer ${realKey}`);
  if (provider === 'anthropic') {
    headers.set('x-api-key', realKey);
    headers.set('anthropic-version', request.headers.get('anthropic-version') || '2023-06-01');
    const beta = request.headers.get('anthropic-beta');
    if (beta) headers.set('anthropic-beta', beta);
  }
  if (provider === 'google') headers.set('x-goog-api-key', realKey);

  // 쿼리의 key= 는 버립니다(키는 헤더로만).
  const q = new URLSearchParams(url.search);
  q.delete('key');
  const qs = q.toString();
  const target = `${UPSTREAM[provider]}${rest}${qs ? `?${qs}` : ''}`;

  const upstream = await fetchImpl(target, {
    method: request.method,
    headers,
    body: request.method === 'POST' ? request.body : undefined,
  });

  const out = new Headers(cors);
  ['content-type', 'retry-after', 'request-id', 'x-request-id'].forEach((h) => {
    const v = upstream.headers.get(h);
    if (v) out.set(h, v);
  });
  out.set('cache-control', 'no-store');
  return new Response(upstream.body, { status: upstream.status, headers: out });
}

export default { fetch: (request, env) => handle(request, env) };
