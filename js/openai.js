/**
 * openai.js — OpenAI Chat Completions 클라이언트 (브라우저 직접 호출).
 *
 * 키는 이 브라우저에만 저장되고, 요청은 브라우저 → api.openai.com 으로 바로 나갑니다.
 * 프록시를 쓰려면 settings.baseUrl 을 바꾸면 됩니다. (예: Cloudflare Worker)
 *
 * chat() 은 응답 텍스트를 돌려주고, 토큰 사용량은 onUsage({in,out}) 로 알려줍니다.
 * 스트리밍에서도 사용량을 받으려면 stream_options.include_usage 를 켭니다.
 */

export const DEFAULT_BASE = 'https://api.openai.com/v1';

export class ApiError extends Error {
  constructor(status, message, detail) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.detail = detail;
  }
}

const joinUrl = (base, path) => `${String(base || DEFAULT_BASE).replace(/\/+$/, '')}${path}`;

function buildBody({ model, messages, temperature, stream, jsonMode }) {
  const body = { model, messages, stream: !!stream };
  const isReasoning = /^(o\d|gpt-5)/i.test(model || '');
  const isOSeries = /^o\d/i.test(model || '');

  if (!isReasoning && typeof temperature === 'number') body.temperature = temperature;
  if (isOSeries) {
    body.messages = messages.map((m) => (m.role === 'system' ? { ...m, role: 'developer' } : m));
  }
  if (jsonMode && !isReasoning) body.response_format = { type: 'json_object' };
  if (stream) body.stream_options = { include_usage: true };
  return body;
}

async function readError(res) {
  let msg = `HTTP ${res.status}`;
  let detail = '';
  try {
    const j = await res.json();
    detail = j?.error?.message || JSON.stringify(j).slice(0, 400);
    if (j?.error?.message) msg = j.error.message;
  } catch {
    try { detail = (await res.text()).slice(0, 400); } catch { /* noop */ }
  }
  return { msg, detail };
}

/**
 * @param {object} p
 * @param {(u:{in:number,out:number})=>void} [p.onUsage]
 * @returns {Promise<string>} 응답 텍스트
 */
export async function chat({
  apiKey, baseUrl, model, messages,
  temperature = 0.8, signal, onDelta = null, onUsage = null, jsonMode = false,
}) {
  if (!apiKey) {
    throw new ApiError(0, 'API 키가 없습니다. 설정에서 OpenAI API 키를 입력하거나 데모 모드를 사용하세요.');
  }

  const res = await fetch(joinUrl(baseUrl, '/chat/completions'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify(buildBody({ model, messages, temperature, stream: !!onDelta, jsonMode })),
    signal,
  });

  if (!res.ok) {
    const { msg, detail } = await readError(res);
    throw new ApiError(res.status, translateError(res.status, msg), detail);
  }

  if (!onDelta) {
    const j = await res.json();
    if (j?.usage && onUsage) {
      onUsage({ in: j.usage.prompt_tokens || 0, out: j.usage.completion_tokens || 0 });
    }
    return j?.choices?.[0]?.message?.content?.trim() || '';
  }

  // ---- SSE 스트리밍 ----
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let full = '';

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let nl;
    while ((nl = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (!line || line.startsWith(':') || !line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (data === '[DONE]') continue;
      try {
        const json = JSON.parse(data);
        const delta = json?.choices?.[0]?.delta?.content;
        if (delta) {
          full += delta;
          onDelta(delta, full);
        }
        if (json?.usage && onUsage) {
          onUsage({ in: json.usage.prompt_tokens || 0, out: json.usage.completion_tokens || 0 });
        }
      } catch { /* 부분 청크 무시 */ }
    }
  }
  return full.trim();
}

/** 저장된 키가 실제로 동작하는지 확인 (토큰 소모 없음) */
export async function testKey({ apiKey, baseUrl }) {
  if (!apiKey) throw new ApiError(0, 'API 키를 먼저 입력하세요.');
  const res = await fetch(joinUrl(baseUrl, '/models'), { headers: { Authorization: `Bearer ${apiKey}` } });
  if (!res.ok) {
    const { msg } = await readError(res);
    throw new ApiError(res.status, translateError(res.status, msg));
  }
  const j = await res.json();
  return { ok: true, count: Array.isArray(j?.data) ? j.data.length : 0 };
}

function translateError(status, msg) {
  const map = {
    401: 'API 키가 올바르지 않습니다 (401).',
    403: '이 키로는 접근이 거부되었습니다 (403). 프로젝트 권한을 확인하세요.',
    404: '모델을 찾을 수 없습니다 (404). 모델 이름을 확인하세요.',
    429: '요청 한도/크레딧을 초과했습니다 (429). 결제·사용량을 확인하세요.',
    500: 'OpenAI 서버 오류 (500). 잠시 후 다시 시도하세요.',
    503: 'OpenAI 서버가 혼잡합니다 (503). 잠시 후 다시 시도하세요.',
  };
  const base = map[status] || `요청 실패 (${status}).`;
  return msg && !/^HTTP \d+$/.test(msg) ? `${base} ${msg}` : base;
}
