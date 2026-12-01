/**
 * llm.js — 멀티 프로바이더 LLM 클라이언트 (브라우저 직접 호출 / BYOK).
 *
 *   OpenAI    POST {base}/chat/completions                       (SSE, stream_options.include_usage)
 *   Anthropic POST {base}/messages                               (SSE, x-api-key + anthropic-version
 *                                                                 + anthropic-dangerous-direct-browser-access)
 *   Google    POST {base}/models/{model}:streamGenerateContent?alt=sse  (x-goog-api-key 헤더)
 *
 * 키는 이 브라우저(localStorage)에만 저장되고, 요청은 브라우저 → 각사 API 로 바로 나갑니다.
 *
 * 모든 함수는 공통 계약을 씁니다.
 *   chat({ provider, apiKey, baseUrl, model, messages, temperature, jsonMode, signal,
 *          onDelta(delta, full), onUsage({in, out}), onMeta({stop, retry}) }) → Promise<string>
 *   messages: [{ role:'system'|'user'|'assistant', content:string }]
 *
 * 4.0 변경점
 *   - 일시 오류(408·409·425·5xx·529·네트워크)는 지수 백오프로 최대 2회 재시도, 429 는 retry-after 를 지켜 1회.
 *   - 종료 사유(stop)를 공통 값으로 알려 줍니다: 'end' | 'length' | 'refusal' | 'filter'.
 *   - Anthropic max_tokens 를 넉넉히(스트리밍 16k) — Opus 5.5·Fable 등은 thinking 이 항상 켜져 있고
 *     thinking 토큰도 max_tokens 에 포함되므로 4k 로는 최종 종합이 잘릴 수 있습니다.
 *   - Gemini 토큰 사용량은 스트림이 끝날 때 한 번만 보고합니다(청크마다 누적값이 와서 중복 집계되던 문제).
 *     출력 토큰 = candidates + thoughts(사고 토큰도 출력 단가로 과금).
 *   - Gemini 키는 URL 쿼리 대신 x-goog-api-key 헤더로 보냅니다(브라우저 기록·로그 노출 방지).
 */

import {
  providerOfModel, supportsTemperature, providerById, PROVIDERS,
} from './config.js';

export class ApiError extends Error {
  constructor(status, message, detail, provider = '') {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.detail = detail;
    this.provider = provider;
  }
}

const DEFAULT_BASE = {
  openai: 'https://api.openai.com/v1',
  anthropic: 'https://api.anthropic.com/v1',
  google: 'https://generativelanguage.googleapis.com/v1beta',
};

const ANTHROPIC_VERSION = '2023-06-01';
/** 스트리밍 응답 상한. thinking 토큰을 포함하므로 넉넉하게 둡니다(실제 과금은 쓴 만큼). */
const ANTHROPIC_MAX_TOKENS_STREAM = 16000;
/** 계획(JSON) 같은 비스트리밍 호출 상한 */
const ANTHROPIC_MAX_TOKENS_JSON = 8192;
const GOOGLE_MAX_TOKENS = 16384;

/** 재시도 정책 */
const RETRY_STATUS = [408, 409, 425, 500, 502, 503, 504, 529];
const MAX_RETRIES = 2;
const MAX_RETRY_WAIT = 8000;

const joinUrl = (base, path, fallback) =>
  `${String(base || fallback).replace(/\/+$/, '')}${path}`;

/* ------------------------------------------------------------------ */
/* 공통 유틸                                                           */
/* ------------------------------------------------------------------ */
async function readError(res) {
  let msg = `HTTP ${res.status}`;
  let detail = '';
  try {
    const j = await res.json();
    detail = j?.error?.message || j?.message || JSON.stringify(j).slice(0, 400);
    if (j?.error?.message) msg = j.error.message;
    else if (typeof j?.error === 'string') msg = j.error;
    else if (j?.message) msg = j.message;
  } catch {
    try { detail = (await res.text()).slice(0, 400); } catch { /* noop */ }
  }
  return { msg, detail };
}

const COMMON_ERRORS = {
  0: '',
  400: '요청이 거부되었습니다 (400). 모델 ID·파라미터를 확인하세요.',
  401: 'API 키가 올바르지 않습니다 (401).',
  403: '이 키로는 접근이 거부되었습니다 (403). 권한·결제 상태를 확인하세요.',
  404: '모델을 찾을 수 없습니다 (404). 모델 ID를 확인하세요.',
  413: '요청이 너무 큽니다 (413). 대화가 길면 새 채널에서 시작하세요.',
  429: '요청 한도/크레딧을 초과했습니다 (429). 결제·사용량을 확인하세요.',
  500: '프로바이더 서버 오류 (500). 잠시 후 다시 시도하세요.',
  503: '프로바이더가 혼잡합니다 (503). 잠시 후 다시 시도하세요.',
  529: '프로바이더가 혼잡합니다 (529). 잠시 후 다시 시도하세요.',
};

function translateError(status, msg, provider) {
  const name = providerById(provider).name;
  const base = COMMON_ERRORS[status] || `요청 실패 (${status}).`;
  const head = base ? `${name} · ${base}` : `${name} · 요청 실패 (${status}).`;
  return msg && !/^HTTP \d+$/.test(msg) ? `${head} ${msg}` : head;
}

const abortError = () => Object.assign(new Error('aborted'), { name: 'AbortError' });

const wait = (ms, signal) => new Promise((resolve, reject) => {
  if (signal?.aborted) { reject(abortError()); return; }
  const t = setTimeout(resolve, ms);
  signal?.addEventListener('abort', () => { clearTimeout(t); reject(abortError()); }, { once: true });
});

function retryAfterMs(res) {
  const h = res.headers?.get?.('retry-after');
  if (!h) return 0;
  const sec = Number(h);
  if (Number.isFinite(sec)) return Math.min(MAX_RETRY_WAIT, Math.max(0, sec * 1000));
  const at = Date.parse(h);
  return Number.isFinite(at) ? Math.min(MAX_RETRY_WAIT, Math.max(0, at - Date.now())) : 0;
}

/**
 * fetch + 일시 오류 재시도. 응답 본문을 읽기 전에만 재시도하므로 스트리밍 중복은 생기지 않습니다.
 * @param {(info:{attempt:number, wait:number, status:number}) => void} [onRetry]
 */
async function fetchWithRetry(url, init, { provider, onRetry } = {}) {
  let attempt = 0;
  let rateRetried = false;
  // eslint-disable-next-line no-constant-condition
  while (true) {
    let res;
    try {
      res = await fetch(url, init);
    } catch (e) {
      if (e?.name === 'AbortError' || init?.signal?.aborted) throw abortError();
      if (attempt >= MAX_RETRIES) {
        throw new ApiError(0, `${providerById(provider).name} · 네트워크 오류로 연결하지 못했습니다. 인터넷 연결·CORS·Base URL 을 확인하세요.`, String(e?.message || e), provider);
      }
      attempt += 1;
      const ms = backoff(attempt);
      onRetry?.({ attempt, wait: ms, status: 0 });
      await wait(ms, init?.signal);
      continue;
    }

    if (res.ok) return res;

    const retryable = RETRY_STATUS.includes(res.status) && attempt < MAX_RETRIES;
    const rateLimited = res.status === 429 && !rateRetried;
    if (!retryable && !rateLimited) return res;

    if (rateLimited) rateRetried = true;
    attempt += 1;
    const ms = retryAfterMs(res) || backoff(attempt);
    try { await res.body?.cancel(); } catch { /* noop */ }
    onRetry?.({ attempt, wait: ms, status: res.status });
    await wait(ms, init?.signal);
  }
}

const backoff = (attempt) => Math.min(MAX_RETRY_WAIT, 700 * 2 ** (attempt - 1) + Math.round(Math.random() * 300));

async function ensureOk(res, provider) {
  if (res.ok) return;
  const { msg, detail } = await readError(res);
  throw new ApiError(res.status, translateError(res.status, msg, provider), detail, provider);
}

/** SSE 본문을 줄 단위로 읽습니다(청크 경계 처리). */
async function* readLines(res) {
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let nl;
      while ((nl = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, nl).replace(/\r$/, '');
        buffer = buffer.slice(nl + 1);
        yield line;
      }
    }
    buffer += decoder.decode();
    if (buffer.trim()) yield buffer.replace(/\r$/, '');
  } finally {
    try { reader.releaseLock(); } catch { /* noop */ }
  }
}

/** `data: {...}` 한 줄에서 JSON 을 꺼냅니다. */
const dataOf = (line) => {
  const t = line.trim();
  if (!t || t.startsWith(':') || t.startsWith('event:')) return null;
  if (!t.startsWith('data:')) return null;
  const raw = t.slice(5).trim();
  if (!raw || raw === '[DONE]') return null;
  try { return JSON.parse(raw); } catch { return null; }
};

const normalizeMessages = (messages = []) =>
  messages
    .filter((m) => m && typeof m.content === 'string' && m.content.trim())
    .map((m) => ({ role: m.role === 'assistant' || m.role === 'model' ? 'assistant' : m.role, content: m.content }));

/** 프로바이더별 종료 사유 → 공통 값 */
function normalizeStop(provider, raw) {
  const r = String(raw || '').toLowerCase();
  if (!r) return '';
  if (provider === 'anthropic') {
    if (r === 'max_tokens') return 'length';
    if (r === 'refusal') return 'refusal';
    return 'end';
  }
  if (provider === 'google') {
    if (r === 'max_tokens') return 'length';
    if (['safety', 'recitation', 'blocklist', 'prohibited_content', 'spii'].includes(r)) return 'filter';
    return 'end';
  }
  if (r === 'length') return 'length';
  if (r === 'content_filter') return 'filter';
  return 'end';
}

/* ------------------------------------------------------------------ */
/* OpenAI                                                              */
/* ------------------------------------------------------------------ */
function openaiBody({ model, messages, temperature, jsonMode, stream }) {
  const body = { model, messages, stream: !!stream };
  if (supportsTemperature(model) && typeof temperature === 'number') body.temperature = temperature;
  if (jsonMode) body.response_format = { type: 'json_object' };
  if (stream) body.stream_options = { include_usage: true };
  // o-시리즈는 system 대신 developer 역할을 씁니다.
  if (/^o\d/i.test(model || '')) {
    body.messages = messages.map((m) => (m.role === 'system' ? { ...m, role: 'developer' } : m));
  }
  return body;
}

async function chatOpenAI({ apiKey, baseUrl, model, messages, temperature, jsonMode, signal, onDelta, onUsage, onMeta }) {
  const res = await fetchWithRetry(joinUrl(baseUrl, '/chat/completions', DEFAULT_BASE.openai), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify(openaiBody({ model, messages, temperature, jsonMode, stream: !!onDelta })),
    signal,
  }, { provider: 'openai', onRetry: (r) => onMeta?.({ retry: r }) });
  await ensureOk(res, 'openai');

  if (!onDelta) {
    const j = await res.json();
    if (j?.usage && onUsage) onUsage({ in: j.usage.prompt_tokens || 0, out: j.usage.completion_tokens || 0 });
    onMeta?.({ stop: normalizeStop('openai', j?.choices?.[0]?.finish_reason) });
    return j?.choices?.[0]?.message?.content?.trim() || '';
  }

  let full = '';
  let stop = '';
  for await (const line of readLines(res)) {
    const json = dataOf(line);
    if (!json) continue;
    if (json.error) throw new ApiError(0, translateError(0, json.error.message || '스트림 오류', 'openai'), '', 'openai');
    const choice = json?.choices?.[0];
    const delta = choice?.delta?.content;
    if (delta) {
      full += delta;
      onDelta(delta, full);
    }
    if (choice?.finish_reason) stop = choice.finish_reason;
    if (json?.usage && onUsage) {
      onUsage({ in: json.usage.prompt_tokens || 0, out: json.usage.completion_tokens || 0 });
    }
  }
  onMeta?.({ stop: normalizeStop('openai', stop) });
  return full.trim();
}

/* ------------------------------------------------------------------ */
/* Anthropic (Claude)                                                  */
/* ------------------------------------------------------------------ */
function anthropicParts({ messages, jsonMode }) {
  const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
  const turns = messages
    .filter((m) => m.role !== 'system')
    .map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content }));
  // Anthropic 은 첫 턴이 user 여야 하며 user/assistant 가 번갈아야 합니다.
  const merged = [];
  turns.forEach((t) => {
    const last = merged[merged.length - 1];
    if (last && last.role === t.role) last.content = `${last.content}\n\n${t.content}`;
    else merged.push({ ...t });
  });
  if (!merged.length || merged[0].role !== 'user') merged.unshift({ role: 'user', content: '(계속)' });
  // 최신 Claude 모델은 assistant 프리필을 거부하므로 마지막 턴은 항상 user 로 둡니다.
  if (merged[merged.length - 1].role !== 'user') merged.push({ role: 'user', content: '이어서 답해 주세요.' });
  const sys = jsonMode
    ? `${system}\n\n[출력 형식] 설명·인사·코드펜스 없이 JSON 객체 하나만 출력한다.`.trim()
    : system;
  return { system: sys, messages: merged };
}

async function chatAnthropic({ apiKey, baseUrl, model, messages, jsonMode, signal, onDelta, onUsage, onMeta }) {
  const { system, messages: turns } = anthropicParts({ messages, jsonMode });
  const body = {
    model,
    max_tokens: onDelta ? ANTHROPIC_MAX_TOKENS_STREAM : ANTHROPIC_MAX_TOKENS_JSON,
    messages: turns,
    stream: !!onDelta,
  };
  if (system) body.system = system;

  const res = await fetchWithRetry(joinUrl(baseUrl, '/messages', DEFAULT_BASE.anthropic), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': ANTHROPIC_VERSION,
      // 브라우저에서 직접 호출하기 위한 공식 헤더 (CORS 허용)
      'anthropic-dangerous-direct-browser-access': 'true',
    },
    body: JSON.stringify(body),
    signal,
  }, { provider: 'anthropic', onRetry: (r) => onMeta?.({ retry: r }) });
  await ensureOk(res, 'anthropic');

  if (!onDelta) {
    const j = await res.json();
    if (j?.usage && onUsage) onUsage({ in: j.usage.input_tokens || 0, out: j.usage.output_tokens || 0 });
    onMeta?.({ stop: normalizeStop('anthropic', j?.stop_reason) });
    // thinking 블록은 제외하고 text 블록만 씁니다.
    return (j?.content || []).filter((b) => b?.type === 'text').map((b) => b.text || '').join('').trim();
  }

  let full = '';
  let stop = '';
  const usage = { in: 0, out: 0 };
  for await (const line of readLines(res)) {
    const json = dataOf(line);
    if (!json) continue;
    switch (json.type) {
      case 'message_start':
        usage.in = json?.message?.usage?.input_tokens || usage.in;
        usage.out = json?.message?.usage?.output_tokens || usage.out;
        break;
      case 'content_block_delta': {
        // text_delta 만 말풍선에 씁니다(thinking_delta·signature_delta 제외).
        const t = json?.delta?.type === 'text_delta' || json?.delta?.text != null ? json?.delta?.text : '';
        if (t) {
          full += t;
          onDelta(t, full);
        }
        break;
      }
      case 'message_delta':
        if (json?.usage?.output_tokens) usage.out = json.usage.output_tokens;
        if (json?.usage?.input_tokens) usage.in = json.usage.input_tokens;
        if (json?.delta?.stop_reason) stop = json.delta.stop_reason;
        break;
      case 'error':
        throw new ApiError(0, translateError(0, json?.error?.message || '스트림 오류', 'anthropic'), '', 'anthropic');
      default:
        break;
    }
  }
  if (onUsage && (usage.in || usage.out)) onUsage(usage);
  onMeta?.({ stop: normalizeStop('anthropic', stop) });
  return full.trim();
}

/* ------------------------------------------------------------------ */
/* Google (Gemini)                                                     */
/* ------------------------------------------------------------------ */
function googleBody({ messages, temperature, jsonMode, model }) {
  const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
  const contents = messages
    .filter((m) => m.role !== 'system')
    .map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] }));
  const generationConfig = { maxOutputTokens: GOOGLE_MAX_TOKENS };
  if (jsonMode) generationConfig.responseMimeType = 'application/json';
  if (supportsTemperature(model) && typeof temperature === 'number') generationConfig.temperature = temperature;

  const body = { contents };
  if (system) body.systemInstruction = { parts: [{ text: system }] };
  body.generationConfig = generationConfig;
  return body;
}

const GEMINI_BASE = DEFAULT_BASE.google;

async function chatGoogle({ apiKey, baseUrl, model, messages, temperature, jsonMode, signal, onDelta, onUsage, onMeta }) {
  const base = String(baseUrl || GEMINI_BASE).replace(/\/+$/, '');
  const id = String(model || '').replace(/^models\//, '');
  const method = onDelta ? 'streamGenerateContent' : 'generateContent';
  const url = `${base}/models/${encodeURIComponent(id)}:${method}${onDelta ? '?alt=sse' : ''}`;

  const res = await fetchWithRetry(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
    body: JSON.stringify(googleBody({ messages, temperature, jsonMode, model: id })),
    signal,
  }, { provider: 'google', onRetry: (r) => onMeta?.({ retry: r }) });
  await ensureOk(res, 'google');

  const usageOf = (meta) => (meta ? {
    in: meta.promptTokenCount || 0,
    out: (meta.candidatesTokenCount || 0) + (meta.thoughtsTokenCount || 0),
  } : null);
  const textOf = (cand) =>
    (cand?.content?.parts || [])
      .filter((p) => p && !p.thought && typeof p.text === 'string')
      .map((p) => p.text)
      .join('');

  if (!onDelta) {
    const j = await res.json();
    const u = usageOf(j?.usageMetadata);
    if (u && onUsage) onUsage(u);
    onMeta?.({ stop: normalizeStop('google', j?.candidates?.[0]?.finishReason) });
    return (j?.candidates || []).map(textOf).join('').trim();
  }

  let full = '';
  let stop = '';
  let lastUsage = null;
  for await (const line of readLines(res)) {
    const json = dataOf(line);
    if (!json) continue;
    if (json.error) throw new ApiError(json.error.code || 0, translateError(json.error.code || 0, json.error.message, 'google'), '', 'google');
    const chunk = (json?.candidates || []).map(textOf).join('');
    if (chunk) {
      full += chunk;
      onDelta(chunk, full);
    }
    // usageMetadata 는 청크마다 "누적값"으로 옵니다 → 마지막 값만 씁니다.
    const u = usageOf(json?.usageMetadata);
    if (u) lastUsage = u;
    const fr = json?.candidates?.[0]?.finishReason;
    if (fr) stop = fr;
    const blocked = json?.promptFeedback?.blockReason;
    if (blocked) {
      throw new ApiError(0, `Google · 요청이 안전 정책으로 차단되었습니다 (${blocked}).`, '', 'google');
    }
  }
  if (lastUsage && onUsage) onUsage(lastUsage);
  onMeta?.({ stop: normalizeStop('google', stop) });
  return full.trim();
}

/* ------------------------------------------------------------------ */
/* 진입점                                                              */
/* ------------------------------------------------------------------ */
/**
 * @param {object} p
 * @param {'openai'|'anthropic'|'google'} [p.provider] 생략하면 model 접두사로 추론
 */
export async function chat({
  provider, apiKey, baseUrl, model, messages,
  temperature = 0.8, signal, onDelta = null, onUsage = null, onMeta = null, jsonMode = false,
}) {
  const pid = provider || providerOfModel(model);
  const meta = providerById(pid);
  if (!apiKey) {
    throw new ApiError(
      0,
      `${meta.name} API 키가 없습니다. 설정에서 ${meta.name} 키를 입력하거나 데모 모드를 사용하세요.`,
      '', pid,
    );
  }
  if (!model) {
    throw new ApiError(0, '모델 ID가 비어 있습니다. 설정에서 모델을 선택하세요.', '', pid);
  }

  const msgs = normalizeMessages(messages);
  const args = { apiKey, baseUrl, model, messages: msgs, temperature, signal, onDelta, onUsage, onMeta, jsonMode };

  switch (pid) {
    case 'anthropic': return chatAnthropic(args);
    case 'google': return chatGoogle(args);
    case 'openai':
    default: return chatOpenAI(args);
  }
}

/* ------------------------------------------------------------------ */
/* 연결 테스트 — 토큰을 쓰지 않는 목록 조회                             */
/* ------------------------------------------------------------------ */
export async function testKey({ provider, apiKey, baseUrl }) {
  const pid = provider || 'openai';
  const meta = providerById(pid);
  if (!apiKey) throw new ApiError(0, `${meta.name} API 키를 먼저 입력하세요.`, '', pid);

  let res;
  try {
    if (pid === 'openai') {
      res = await fetch(joinUrl(baseUrl, '/models', DEFAULT_BASE.openai), {
        headers: { Authorization: `Bearer ${apiKey}` },
      });
    } else if (pid === 'anthropic') {
      res = await fetch(joinUrl(baseUrl, '/models?limit=100', DEFAULT_BASE.anthropic), {
        headers: {
          'x-api-key': apiKey,
          'anthropic-version': ANTHROPIC_VERSION,
          'anthropic-dangerous-direct-browser-access': 'true',
        },
      });
    } else {
      const base = String(baseUrl || GEMINI_BASE).replace(/\/+$/, '');
      res = await fetch(`${base}/models?pageSize=200`, { headers: { 'x-goog-api-key': apiKey } });
    }
  } catch (e) {
    throw new ApiError(0, `${meta.name} · 네트워크 오류로 연결하지 못했습니다. 인터넷 연결·CORS·Base URL 을 확인하세요.`, String(e?.message || e), pid);
  }

  await ensureOk(res, pid);

  const j = await res.json();
  const list = pid === 'google' ? (j?.models || []) : (j?.data || []);
  const usable = pid === 'google'
    ? list.filter((m) => (m.supportedGenerationMethods || []).includes('generateContent'))
    : list;
  const ids = usable
    .map((m) => String(m.id || m.name || '').replace(/^models\//, ''))
    .filter(Boolean);
  return { ok: true, count: usable.length, ids };
}

/** 채팅 요청에 쓸 실제 endpoint (설정 화면 표시용) */
export const endpointOf = (provider) => providerById(provider).endpoint;
export { PROVIDERS };
