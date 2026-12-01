/**
 * llm.js — 멀티 프로바이더 LLM 클라이언트 (브라우저 직접 호출 / BYOK).
 *
 *   OpenAI    POST {base}/chat/completions                       (SSE, stream_options.include_usage)
 *   Anthropic POST {base}/messages                               (SSE, x-api-key + anthropic-version
 *                                                                 + anthropic-dangerous-direct-browser-access)
 *   Google    POST {base}/models/{model}:streamGenerateContent?alt=sse&key=…
 *
 * 키는 이 브라우저(localStorage)에만 저장되고, 요청은 브라우저 → 각사 API 로 바로 나갑니다.
 *
 * 모든 함수는 공통 계약을 씁니다.
 *   chat({ provider, apiKey, baseUrl, model, messages, temperature, jsonMode, signal,
 *          onDelta(delta, full), onUsage({in, out}) }) → Promise<string>
 *   messages: [{ role:'system'|'user'|'assistant', content:string }]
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
const ANTHROPIC_MAX_TOKENS = 4096;
const GOOGLE_MAX_TOKENS = 8192;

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

/** SSE 본문을 줄 단위로 읽습니다(청크 경계 처리). */
async function* readLines(res) {
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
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
  if (buffer.trim()) yield buffer.replace(/\r$/, '');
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

async function chatOpenAI({ apiKey, baseUrl, model, messages, temperature, jsonMode, signal, onDelta, onUsage }) {
  const res = await fetch(joinUrl(baseUrl, '/chat/completions', DEFAULT_BASE.openai), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify(openaiBody({ model, messages, temperature, jsonMode, stream: !!onDelta })),
    signal,
  });

  if (!res.ok) {
    const { msg, detail } = await readError(res);
    throw new ApiError(res.status, translateError(res.status, msg, 'openai'), detail, 'openai');
  }

  if (!onDelta) {
    const j = await res.json();
    if (j?.usage && onUsage) onUsage({ in: j.usage.prompt_tokens || 0, out: j.usage.completion_tokens || 0 });
    return j?.choices?.[0]?.message?.content?.trim() || '';
  }

  let full = '';
  for await (const line of readLines(res)) {
    const json = dataOf(line);
    if (!json) continue;
    const delta = json?.choices?.[0]?.delta?.content;
    if (delta) {
      full += delta;
      onDelta(delta, full);
    }
    if (json?.usage && onUsage) {
      onUsage({ in: json.usage.prompt_tokens || 0, out: json.usage.completion_tokens || 0 });
    }
  }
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
  const sys = jsonMode
    ? `${system}\n\n[출력 형식] 설명·인사·코드펜스 없이 JSON 객체 하나만 출력한다.`.trim()
    : system;
  return { system: sys, messages: merged };
}

async function chatAnthropic({ apiKey, baseUrl, model, messages, jsonMode, signal, onDelta, onUsage }) {
  const { system, messages: turns } = anthropicParts({ messages, jsonMode });
  const body = {
    model,
    max_tokens: ANTHROPIC_MAX_TOKENS,
    messages: turns,
    stream: !!onDelta,
  };
  if (system) body.system = system;

  const res = await fetch(joinUrl(baseUrl, '/messages', DEFAULT_BASE.anthropic), {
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
  });

  if (!res.ok) {
    const { msg, detail } = await readError(res);
    throw new ApiError(res.status, translateError(res.status, msg, 'anthropic'), detail, 'anthropic');
  }

  if (!onDelta) {
    const j = await res.json();
    if (j?.usage && onUsage) onUsage({ in: j.usage.input_tokens || 0, out: j.usage.output_tokens || 0 });
    return (j?.content || []).map((b) => b?.text || '').join('').trim();
  }

  let full = '';
  let usage = { in: 0, out: 0 };
  for await (const line of readLines(res)) {
    const json = dataOf(line);
    if (!json) continue;
    switch (json.type) {
      case 'message_start':
        usage.in = json?.message?.usage?.input_tokens || usage.in;
        usage.out = json?.message?.usage?.output_tokens || usage.out;
        break;
      case 'content_block_delta': {
        const t = json?.delta?.text;
        if (t) {
          full += t;
          onDelta(t, full);
        }
        break;
      }
      case 'message_delta':
        if (json?.usage?.output_tokens) usage.out = json.usage.output_tokens;
        break;
      case 'error':
        throw new ApiError(0, translateError(0, json?.error?.message || '스트림 오류', 'anthropic'), '', 'anthropic');
      default:
        break;
    }
  }
  if (onUsage && (usage.in || usage.out)) onUsage(usage);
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
  if (Object.keys(generationConfig).length) body.generationConfig = generationConfig;
  return body;
}

const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta';

async function chatGoogle({ apiKey, baseUrl, model, messages, temperature, jsonMode, signal, onDelta, onUsage }) {
  const base = String(baseUrl || GEMINI_BASE).replace(/\/+$/, '');
  const id = String(model || '').replace(/^models\//, '');
  const method = onDelta ? 'streamGenerateContent' : 'generateContent';
  const url = `${base}/models/${encodeURIComponent(id)}:${method}?key=${encodeURIComponent(apiKey)}${onDelta ? '&alt=sse' : ''}`;

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(googleBody({ messages, temperature, jsonMode, model: id })),
    signal,
  });

  if (!res.ok) {
    const { msg, detail } = await readError(res);
    throw new ApiError(res.status, translateError(res.status, msg, 'google'), detail, 'google');
  }

  const pickUsage = (meta) => {
    if (!meta || !onUsage) return;
    onUsage({
      in: meta.promptTokenCount || 0,
      out: meta.candidatesTokenCount || meta.thoughtsTokenCount || 0,
    });
  };
  const textOf = (cand) =>
    (cand?.content?.parts || [])
      .filter((p) => p && !p.thought && typeof p.text === 'string')
      .map((p) => p.text)
      .join('');

  if (!onDelta) {
    const j = await res.json();
    pickUsage(j?.usageMetadata);
    return (j?.candidates || []).map(textOf).join('').trim();
  }

  let full = '';
  for await (const line of readLines(res)) {
    const json = dataOf(line);
    if (!json) continue;
    const chunk = (json?.candidates || []).map(textOf).join('');
    if (chunk) {
      full += chunk;
      onDelta(chunk, full);
    }
    pickUsage(json?.usageMetadata);
    const blocked = json?.promptFeedback?.blockReason;
    if (blocked) {
      throw new ApiError(0, `Google · 요청이 안전 정책으로 차단되었습니다 (${blocked}).`, '', 'google');
    }
  }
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
  temperature = 0.8, signal, onDelta = null, onUsage = null, jsonMode = false,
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
  const args = { apiKey, baseUrl, model, messages: msgs, temperature, signal, onDelta, onUsage, jsonMode };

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
    res = await fetch(`${base}/models?key=${encodeURIComponent(apiKey)}&pageSize=200`);
  }

  if (!res.ok) {
    const { msg } = await readError(res);
    throw new ApiError(res.status, translateError(res.status, msg, pid), '', pid);
  }

  const j = await res.json();
  const list = pid === 'google' ? (j?.models || []) : (j?.data || []);
  const usable = pid === 'google'
    ? list.filter((m) => (m.supportedGenerationMethods || []).includes('generateContent'))
    : list;
  return { ok: true, count: usable.length };
}

/** 채팅 요청에 쓸 실제 endpoint (설정 화면 표시용) */
export const endpointOf = (provider) => providerById(provider).endpoint;
export { PROVIDERS };
