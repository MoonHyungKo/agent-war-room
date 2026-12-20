# Agent War Room

> A multi-agent AI war room in a single static web page: one lead agent plans the work, delegates to specialist agents, hands each agent's result to the next, runs a review-and-revision round, and saves the synthesized final artifact — streamed live in the browser.

[![CI](https://github.com/MoonHyungKo/agent-war-room/actions/workflows/ci.yml/badge.svg)](https://github.com/MoonHyungKo/agent-war-room/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

> **[Agent War Room for your own AI agent](https://www.agensi.io/skills/agent-war-room-for-plan-reviews-and-decision-logs)** · $9.99 once on Agensi
>
> Try this decision with the free demo or your own agent. Twelve guests are coming, the workshop seats eight and the demo seats twenty. You have one host and one session. Which format would you choose, and what would make you switch?
>
> The paid skill turns that review into a decision log. In this example, choose the demo and reconsider the workshop if attendance drops to eight or fewer and hands-on practice becomes the priority. A single agent can run the review.

**Live Demo:** <https://moonhyungko.github.io/agent-war-room/>

No build step, no backend, no runtime dependencies. The app is plain HTML, CSS and native ES modules, and it runs entirely in the browser. **Demo mode is on by default**, so the whole collaboration flow can be tried without an API key. Connect your own OpenAI, Anthropic (Claude) and/or Google (Gemini) key — or an optional self-hosted proxy — to go live.

The UI language is Korean. This README has an English guide first and a Korean guide at the end ([한국어 안내](#한국어-안내)).

---

## Contents

- [Live Demo](#live-demo)
- [Features](#features)
- [Architecture](#architecture)
- [Quick Start & Testing](#quick-start--testing)
- [Supported Providers (OpenAI / Anthropic / Google / Proxy)](#supported-providers-openai--anthropic--google--proxy)
- [Security & Privacy](#security--privacy)
- [Contributing](#contributing)
- [License](#license)
- [한국어 안내](#한국어-안내)

---

## Live Demo

**<https://moonhyungko.github.io/agent-war-room/>**

- Opens in **demo mode** with a scripted 8-agent team, so you can watch an entire run (plan → agent replies → review/revision → final artifact) with no setup.
- To use real models: **Settings → Connection** (or the connection card at the bottom of the sidebar), paste a key, run **Test connection**, then Save. Demo mode turns off automatically once a key is saved.
- Everything you enter stays in your own browser (see [Security & Privacy](#security--privacy)).

---

## Features

- **8-agent default team, fully editable** — one lead orchestrator (Claude) and seven specialists (strategist, researcher, operator, analyst, creative, copywriter, QA reviewer). Every agent's name, emoji, color, role, workflow stage, provider, model and system prompt can be changed in the UI.

  | Default agent | Role | Default model (provider) |
  |---|---|---|
  | 클로드 (Claude) — **lead** | Captain · orchestrator | `claude-opus-5-5` (Anthropic) |
  | 챗지피티 (ChatGPT) | Strategy · reasoning | `gpt-6.2-sol` (OpenAI) |
  | 제미나이 (Gemini) | Research · multimodal | `gemini-4-hydrogen` (Google) |
  | 베프 (Beff) | Execution · coordination | `gpt-6.2-sol` (OpenAI) |
  | 루나 (Luna) | Analysis · planning | `gemini-4-neon` (Google) |
  | 뮤즈 (Muse) | Creative · visual | `gemini-4-neon` (Google) |
  | 키링 (Keyring) | Copy · documents | `claude-sonnet-5-5` (Anthropic) |
  | 부이 (Buoy) | Review · QA | `gpt-6.2-astra` (OpenAI) |

  The model catalog, prices and default prompts live in [`js/config.js`](js/config.js).

- **Real hand-off orchestration** — the lead splits a request into steps and assigns agents; in the command-room channel each agent receives the results already produced in the same run, and the lead's final synthesis receives all teammate outputs. Channels are work modes:

  | Mode | Flow | Saves an artifact |
  |---|---|---|
  | 🎯 `ops` Command Room | lead plan (JSON) → agents run **sequentially**, each seeing earlier results → review → **revision round** if requested → lead synthesizes | Yes |
  | 🏛️ `board` Boardroom | lead frames the topic → all agents brainstorm **in parallel** (independent, no anchoring) → lead condenses | Yes |
  | ☕ `lounge` Lounge | lead (or the `@mentioned` agent) answers directly in 3–6 lines, no plan call | No |
  | `@all` | every agent speaks at once (parallel) → lead wraps up | Yes |
  | `@agent` | that agent answers first, then the plan proceeds | depends on mode |

- **Review → revision round** — when the reviewer asks for changes, the named teammates (up to 2, excluding the lead and reviewer) submit revisions that are marked as revision bubbles, and the lead synthesizes from the revised results. Can be turned off in Settings.
- **Team memory** — when the conversation gets long, older messages (keeping the latest 12; triggered after 6,000 characters of older history) are summarized by the lead into a compact memory that is included in later prompts. Viewable and deletable from the Brief view.
- **Parallel brainstorming** — boardroom and `@all` run up to 3 agents concurrently (streaming bubbles update side by side).
- **Text attachments** — drag & drop, paste, or 📎 to attach `.txt .md .markdown .csv .tsv .json .html .xml .yaml .yml .log` files (3 files, 40,000 chars per file, 80,000 chars total). Attachments are passed to the agents for the run and the raw text is **not** written to storage.
- **Three LLM providers, bring your own key (BYOK)** — OpenAI, Anthropic (Claude) and Google (Gemini) can be mixed agent by agent. One key is enough: agents assigned to a provider without a key fall back automatically (assigned model → default model → another provider whose key exists) with an on-screen notice; with no keys at all you get a clear error and a shortcut to Settings.
- **Connection test & model check** — testing a key fetches the models that key can actually use (no token cost). If an agent's assigned model is not in that list, the app warns before the run (prevents 404s).
- **Streaming & run status panel** — SSE streaming; a run panel shows the stage pipeline, per-agent assignment (status, elapsed time, tokens, model), and the run's calls, tokens and estimated cost.
- **Final result card** — copy, download as `.md`, open in the Artifacts view, or rerun, with elapsed time / tokens / cost. Artifacts are saved automatically per channel and searchable.
- **Resilience** — transient errors (408, 409, 425, 5xx, 529, network) are retried with exponential backoff (up to 2 retries); 429 honours `retry-after` for one retry; 401/403/404 stop immediately. Truncated (`length`/`max_tokens`), refused (`refusal`) and filtered responses are surfaced as notices; failed runs can be retried.
- **Channels, brief, backup** — three channels by default, a shared Brief (brief + team rules appended to every system prompt), per-channel export to Markdown, and full backup export/import (keys excluded by default; importing a keyless backup keeps the current browser's keys).
- **Command palette & shortcuts** — `Ctrl/⌘ K` palette, `/` to focus the input, `Ctrl/⌘ S` to save the brief, `Esc` to stop a run, `←/→` to switch views via tabs.
- **PWA / offline** — installable web app with a network-first service worker (`sw.js`): the newest files are always fetched online and the last cache is used offline; demo mode works offline.
- **Accessibility** — axe-core reports **0 violations** across light/dark themes, all four views, and a 390 px mobile viewport (checked in CI). Keyboard operable, focus-trapped dialogs, live-region announcements, reduced-motion support.
- **Security by design** — strict CSP (`script-src 'self'`), HTML-escaped Markdown rendering, optional session-only key storage, and an optional Cloudflare Worker proxy that keeps the real keys server-side. See [Security & Privacy](#security--privacy).

---

## Architecture

Agent War Room is a **static single-page application**. There is no bundler, no framework and no server-side component; the same files are served by GitHub Pages.

```
agent-war-room/
├─ index.html              # Markup: CSP meta, SVG icon sprite, sidebar, 4 views, run panel, modal, palette
├─ styles.css              # Design tokens, dark/light themes, 3-breakpoint responsive layout
├─ app.js                  # Entry point: state ↔ engine events ↔ UI, run stats, attachments, backup
├─ sw.js                   # Service worker (network-first cache for offline use)
├─ manifest.webmanifest    # PWA manifest
├─ icon.svg
├─ package.json            # Dev scripts only (tests) — not needed to run the app
├─ js/
│  ├─ boot.js              # Pre-paint theme + async web font (kept in a file because of CSP)
│  ├─ config.js            # Team, prompts, channels, providers, model catalog, pricing, limits
│  ├─ store.js             # localStorage (awr.v2), session-only keys, migration, backup
│  ├─ ui.js                # Renderer: parallel bubbles, run panel, settings tabs, palette, a11y
│  ├─ markdown.js          # Dependency-free Markdown (tables, code copy, checklists, @mentions), XSS-safe
│  ├─ llm.js               # LLM clients: OpenAI / Anthropic / Google (SSE, retries, stop reasons, model list)
│  ├─ engine.js            # Orchestrator: memory → plan → sequential/parallel runs → revision → synthesis
│  ├─ demo.js              # Scripted demo engine (emits the exact same events as engine.js)
│  └─ openai.js            # 2.x compatibility re-export
├─ proxy/
│  ├─ worker.js            # Optional Cloudflare Worker security proxy (token → real key)
│  ├─ wrangler.toml
│  └─ README.md            # 5-minute deploy guide (Korean)
├─ tests/
│  ├─ unit/*.test.mjs      # 30 node:test unit tests (engine, LLM, markdown, store, proxy)
│  └─ verify.cjs           # 98-check Playwright browser verification (demo, mocked 3 providers, axe-core)
├─ UPGRADE_REPORT.md       # Engineering / QA report for v3.1 → v5.0 (Korean)
├─ CONTRIBUTING.md
├─ SECURITY.md
├─ LICENSE                 # MIT
└─ .github/
   ├─ workflows/ci.yml     # Unit tests + browser verification on push / PR
   ├─ ISSUE_TEMPLATE/bug_report.md, feature_request.md
   └─ pull_request_template.md
```

### How a run works

`js/engine.js` (live) and `js/demo.js` (demo) emit the **same event stream**; the UI does not need to know which one is running. Because several agents can speak at once, every event carries the `agentId` so the UI can key bubbles separately.

```js
{ type:'status',      text }
{ type:'stage',       id, status:'active'|'done' }                     // may be active for several agents in parallel
{ type:'plan',        steps:[{agentId, task, model}], note, artifactTitle, parallel }
{ type:'plan-add',    steps:[{agentId, task, model, revision:true}] }  // revision round
{ type:'memory',      text, uptoId, count }                            // team memory updated
{ type:'agent-start', agentId, kind:'plan'|'msg'|'final', model, provider, revision? }
{ type:'agent-delta', agentId, delta, full }
{ type:'agent-end',   agentId, kind, ok, aborted? }
{ type:'usage',       agentId, usage:{in, out}, model }               // once per call
{ type:'notice',      text, level:'info'|'warn' }                      // model fallback, truncation, refusal
{ type:'error',       message, soft?, agentId? }
{ type:'end',         reason:'done'|'aborted'|'error' }
```

**Context given to each call** is assembled from `[team memory]`, `[recent transcript]`, `[this run — teammate results so far]`, `[user request]` and `[your assignment]`. Final synthesis receives teammate outputs capped at 3,500 chars per message and 20,000 chars total. Results from parallel brainstorming are **not** shared between agents to avoid anchoring.

**Model resolution order** (`resolveModel`):

1. the agent's assigned model, if its provider has a key;
2. otherwise the default model from settings, if its provider has a key;
3. otherwise the fallback model of another provider whose key exists;
4. otherwise a clear error with a shortcut to Settings.

### Client-side storage

| Key | Where | Contents |
|---|---|---|
| `awr.v2` | `localStorage` | Settings, agents, channels, messages, artifacts, per-channel memory & usage. With **key storage = "this browser"**, provider keys are inside `settings.providers`. |
| `awr.keys` | `sessionStorage` | Provider keys **only** when "this tab only" is selected; `awr.v2` is then saved without keys and the keys vanish when the tab closes. |
| `awr.ui` | `localStorage` | UI-only preference (whether the run panel is open). |
| `awr.v1` | `localStorage` | Legacy key from 2.x; migrated automatically and removed on reset. |

Storage is serialized through `store.serialize()`: runtime-only fields starting with `_` (in-flight state, attachment text) and `streaming` flags are stripped; each channel keeps the latest 200 messages and latest 60 artifacts. The schema is versioned (`version: 2`, `appVersion`, `team`) with migration code for older saved teams.

### Extending

- **Add an agent** — from the UI (`+`). To change defaults, edit `DEFAULT_AGENTS` in `js/config.js` and bump `TEAM_REV` (with a legacy identity line in `LEGACY_AGENTS`).
- **Add a model** — add one line each to `MODELS` and `PRICING` in `js/config.js`.
- **Add a provider** — add an entry to `PROVIDERS` in `js/config.js`, a `chatXxx()` function in `js/llm.js`, and wire it into `chat()`; keeping the event contract means the UI needs no changes.
- **Parallelism** — `PARALLEL_LIMIT` in `js/engine.js` (default 3).
- **Swap storage** — replace `load()` / `save()` in `js/store.js` and reuse `serialize()` / `fromSaved()`.

### Known limitations

- Without the optional proxy, keys live in browser storage (localStorage, or sessionStorage for the current tab). Don't store keys on shared computers; use the proxy for shared deployments.
- Anthropic direct browser requests may be blocked by organization CORS settings — the proxy resolves this.
- Messages are capped at 200 and artifacts at 60 per channel to protect storage quota; the app warns when storage is full.
- One channel runs at a time (other channels can be browsed while a run is in progress).
- Attachments accept text files only (PDF, images and audio are out of scope).
- Model IDs and prices in `js/config.js` were last verified against provider documentation on 2026-12-01. The connection test tells you which models a key can actually use, but prices must be updated manually.

---

## Quick Start & Testing

### Run locally

No installation is needed to use the app (no build, no runtime dependencies). ES modules require HTTP — opening `index.html` via `file://` will not work.

```bash
git clone https://github.com/MoonHyungKo/agent-war-room.git
cd agent-war-room
python3 -m http.server 8080      # or: npm run serve
# open http://localhost:8080
```

The first screen is **demo mode** — press a sample prompt and watch the full collaboration flow. To go live, open Settings → Connection, paste at least one API key, test it, and save.

### Run the tests

Node.js **>= 20** is required for tests only (CI uses Node 22).

```bash
npm install                        # dev dependencies only: playwright, axe-core
npm test                           # 30 unit tests via node --test (~3 s)
npx playwright install chromium    # first time only
npm run serve &                    # http://localhost:8080
npm run test:e2e                   # 98 browser checks (Playwright + axe-core)
```

- **Unit tests** (`tests/unit/*.test.mjs`, 30 tests, no browser needed) cover: plan parsing, transcript/context building, model fallback order, revision-target selection, memory summarization bounds, Markdown XSS safety and sanitization, storage migration/session-only keys/backup, SSE parsing and usage accounting for all three providers, stop reasons, retries, 401 handling, and the proxy (origin, token, path allowlist, key swap).
- **Browser verification** (`tests/verify.cjs`, 98 checks, as of v5.0.0) covers: demo command-room run to completion (including the revision round), parallel streaming in the boardroom, live mode against mocked OpenAI/Anthropic/Google endpoints (request format and headers, hand-off of results between agents, final synthesis receiving every teammate output, revision input, memory, attachments, 503 retry, 401 abort, stop, migration from 3.0 data, settings persistence, duplicate-name rejection, session-only keys, model check, proxy setup, CSP blocking an injected inline script), **axe-core 0 violations** on dark/light × 4 views, 390 px mobile layout checks, and 0 console errors.
- **CI** — [`.github/workflows/ci.yml`](.github/workflows/ci.yml) runs the unit tests and the browser verification on every push and pull request.

---

## Supported Providers (OpenAI / Anthropic / Google / Proxy)

Keys are bring-your-own (BYOK), per provider, entered in **Settings → Connection** or the sidebar connection card. You do **not** need all three.

| Provider | Default endpoint | Auth | Get a key |
|---|---|---|---|
| **OpenAI** | `POST https://api.openai.com/v1/chat/completions` | `Authorization: Bearer <key>` | <https://platform.openai.com/api-keys> |
| **Anthropic (Claude)** | `POST https://api.anthropic.com/v1/messages` | `x-api-key: <key>` + `anthropic-version: 2023-06-01` + `anthropic-dangerous-direct-browser-access: true` | <https://platform.claude.com/settings/keys> |
| **Google (Gemini)** | `POST https://generativelanguage.googleapis.com/v1beta/models/{model}:streamGenerateContent?alt=sse` | `x-goog-api-key: <key>` header (never in the URL) | <https://aistudio.google.com/apikey> |
| **Proxy** (optional, any provider) | your Cloudflare Worker URL + `/openai`, `/anthropic` or `/google` | access token sent the same way as a provider key | see below |

**Request details**

- All three chat endpoints stream via SSE. OpenAI uses `stream_options.include_usage`; the lead's plan call is non-streaming JSON (`response_format: json_object` for OpenAI).
- Anthropic uses `max_tokens: 16000` for streaming and `8192` for the plan call (thinking tokens count toward the limit); only `text_delta` is shown, thinking blocks are excluded; `refusal` / `max_tokens` stops are reported.
- Gemini usage is counted once at the end of the stream (not per chunk), and output tokens include thoughts; `systemInstruction` + `contents` are used.
- `temperature` is sent only to models flagged `temp: true` in `js/config.js`.
- **Retries**: 408, 409, 425, 500, 502, 503, 504, 529 and network errors → exponential backoff, up to 2 retries; 429 → honour `retry-after`, 1 retry; 401/403/404 → stop immediately.
- **Custom base URL**: each provider has an editable base URL, so you can point it at your own gateway.
- **Model catalog**: `MODELS` and `PRICING` in `js/config.js` (USD per 1M tokens; prices are estimates and exclude cache/batch discounts). Unknown model IDs can be typed in directly. A connection test stores the model IDs the key can list and warns before a run if an assigned model is not available.

### Proxy mode (optional)

[`proxy/worker.js`](proxy/worker.js) is a small **Cloudflare Worker** that keeps real API keys on the server. The browser stores only an access token; the Worker verifies it and swaps in the real key for each provider.

- Routes: `/openai/*` → `https://api.openai.com/v1/*`, `/anthropic/*` → `https://api.anthropic.com/v1/*`, `/google/*` → `https://generativelanguage.googleapis.com/v1beta/*`.
- Secrets: `ACCESS_TOKEN`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`. Variable: `ALLOWED_ORIGINS` (comma-separated list of allowed origins).
- Safety rails: origin allowlist, timing-safe token comparison, path allowlist (only chat and model-list endpoints), 2 MB body limit, strips any `key=` query parameter, forwards streaming responses unchanged, `cache-control: no-store`. Rotating a leaked token does not touch the real keys.
- Deploy: see [`proxy/README.md`](proxy/README.md) (about 5 minutes with `wrangler`). Then in the app: Settings → Connection → the one-click proxy setup, enter the Worker URL and access token, Apply → Save. Each provider's base URL becomes `…/openai`, `…/anthropic`, `…/google` and its key field holds the access token.

---

## Security & Privacy

- **Local-only data.** There is no backend and no analytics. Settings, conversations, artifacts and usage stay in the browser's `localStorage` (`awr.v2`).
- **API keys stay in your browser unless you send them to a provider.** Keys are stored in `localStorage` by default, or only in `sessionStorage` (`awr.keys`) when "this tab only" is chosen. Requests go directly from the browser to the provider endpoint (or the base URL/proxy you configure). Keys are never sent to this project's servers — there are none.
- **Backups exclude keys by default.** Export has an explicit opt-in to include keys; importing a backup without keys keeps the keys already in the browser.
- **Strict CSP** in `index.html`: `default-src 'self'`, `script-src 'self'`, `object-src 'none'`, `base-uri 'none'`, `form-action 'none'`, `connect-src` limited to `https:` and localhost, `worker-src 'self'`. Inline and third-party scripts cannot execute (verified in CI by injecting an inline script that must not run).
- **Safe rendering.** The Markdown renderer HTML-escapes all input before formatting; links are allowed only for `http(s)`/`mailto` and open with `rel="noopener noreferrer"`; colors are restricted to `#hex`; stored values (names, emoji, etc.) are escaped. This protects against prompt-injected HTML from model output.
- **Attachments** are text-only and are not persisted; only name and length metadata are kept.
- **Third-party asset.** The only external resource is the Pretendard web font stylesheet from `cdn.jsdelivr.net` (CSS/fonts only; scripts are blocked by CSP; if it fails to load, system fonts are used). No `Referer` is sent (`referrer: no-referrer`).
- **Proxy** (optional) enforces the allowlist and limits described above. If no proxy is used, any script running on the same origin could read browser-stored keys — which is why the app ships a strict CSP and loads no third-party scripts.
- **Known limits.** A key stored in a browser profile is visible to anyone who can use that profile; avoid storing keys on shared PCs. Direct Anthropic browser calls may be blocked by organization CORS (use the proxy). This is a client-side app without accounts or server-side authorization.

**Reporting a vulnerability:** please do **not** open a public issue. See [`SECURITY.md`](SECURITY.md) for the private reporting channel and what to include.

---

## Contributing

Contributions are welcome — bug reports, feature ideas, documentation fixes and pull requests. Start with [`CONTRIBUTING.md`](CONTRIBUTING.md), and use the [issue templates](.github/ISSUE_TEMPLATE/) for bugs and feature requests. Please report security issues privately as described in [`SECURITY.md`](SECURITY.md).

By contributing, you agree that your contributions are licensed under the MIT License.

---

## License

[MIT](LICENSE) © 2026 MoonHyung Ko

---

## 한국어 안내

AI 에이전트 8명(대장 1 + 전문 7)을 한 방에 모아, 대장이 일을 쪼개 지시하고 팀원이 앞사람의 결과를 이어받아 작업한 뒤, 검수·수정 라운드를 거쳐 대장이 최종 결과물을 산출물함에 자동 저장하는 정적 웹앱입니다. 빌드 도구·백엔드·런타임 의존성이 없으며, 브라우저에서만 동작합니다. 화면 언어는 한국어입니다.

### 라이브 데모

**<https://moonhyungko.github.io/agent-war-room/>** — 기본이 **데모 모드**라 API 키 없이 전체 흐름을 볼 수 있습니다. 실연동은 **설정 → 연결**(또는 사이드바 아래 연결 카드)에서 키를 넣고 **연결 테스트** 후 저장하면 데모 모드가 자동으로 꺼집니다.

### 주요 기능

- **기본 팀 8명**: 클로드(대장) · 챗지피티 · 제미나이 · 베프 · 루나 · 뮤즈 · 키링 · 부이. 이름·아이콘·색·역할·단계·프로바이더·모델·임무(시스템 프롬프트)를 화면에서 바로 수정할 수 있습니다.
- **채널(작업 모드)**: 🎯 지휘실(`ops`, 계획 → 순차 실행 → 검수 → 수정 라운드 → 종합) · 🏛️ 대회의실(`board`, 독립 병렬 브레인스토밍) · ☕ 라운지(`lounge`, 짧은 직접 답변). `@에이전트` 지목과 `@all`도 지원합니다.
- **진짜 협업**: 지휘실에서 각 팀원은 이번 실행에서 앞서 나온 팀원 결과를 받고, 최종 종합은 팀원 결과 전체를 받습니다. 검수자가 수정을 요청하면 지목된 팀원(최대 2명)이 수정본을 냅니다(설정에서 끄기 가능).
- **팀 기억**: 최근 12개를 뺀 오래된 대화가 6,000자를 넘으면 대장이 요약해 보관하고 이후 맥락으로 씁니다(브리프 보기에서 확인·삭제).
- **텍스트 첨부**: `.txt .md .csv .json` 등 텍스트 파일을 끌어다 놓거나 📎로 첨부(파일당 4만 자·합계 8만 자·3개). 원문은 저장하지 않습니다.
- **3개 프로바이더 BYOK**: OpenAI · Anthropic(Claude) · Google(Gemini). 에이전트마다 다른 회사 모델을 섞어 쓸 수 있고, 키가 없는 프로바이더의 모델은 자동으로 대체되며 알림이 뜹니다. 연결 테스트로 사용 가능한 모델 목록을 확인해 실행 전에 없는 모델을 경고합니다.
- **실행 현황·결과물**: 단계 파이프라인, 담당별 상태·소요 시간·토큰, 실행별 호출/토큰/추정 비용. 최종 결과물은 복사·`.md` 다운로드·산출물 보기·다시 실행을 지원합니다.
- **안정성**: 일시 오류(5xx·529·네트워크 등) 자동 재시도, 401/403/404/429 즉시 중단, 응답 잘림·거절 안내, 실패 시 다시 시도.
- **편의 기능**: 명령 팔레트(`Ctrl/⌘ K`), `@` 자동완성, 메시지 복사·이어 묻기, 작업 중 다른 채널 둘러보기, 산출물 검색, 백업 내보내기/가져오기(키 제외 기본), 오프라인(PWA).
- **접근성**: axe-core 자동 감사에서 다크/라이트 × 화면 4종 + 모바일 390px **위반 0건**(CI에서 검증).
- **보안**: 엄격한 CSP(`script-src 'self'`), HTML 이스케이프 기반 마크다운, 키 보관 방식 선택(이 브라우저 / 이 탭에서만), 선택형 보안 프록시(`proxy/`, Cloudflare Worker).

### 파일 구조 요약

`index.html` · `styles.css` · `app.js` · `sw.js` · `manifest.webmanifest` · `js/{config,store,llm,engine,demo,ui,markdown,boot,openai}.js` · `proxy/{worker.js,wrangler.toml,README.md}` · `tests/unit/*.test.mjs` · `tests/verify.cjs` · `.github/workflows/ci.yml`. 자세한 구조·엔진 이벤트 계약·저장소 스키마는 위 영문 [Architecture](#architecture) 절에 정리했습니다.

### 실행과 테스트

```bash
# 1) 그냥 사용하기 (설치·빌드 없음, ES 모듈이라 file:// 은 불가)
git clone https://github.com/MoonHyungKo/agent-war-room.git
cd agent-war-room
python3 -m http.server 8080      # 또는 npm run serve → http://localhost:8080

# 2) 테스트 (Node.js 20 이상, 개발 의존성만 설치)
npm install                      # playwright · axe-core (개발용)
npm test                         # 단위 테스트 30개 (~3초)
npx playwright install chromium
npm run serve &                  # http://localhost:8080
npm run test:e2e                 # 브라우저 검증 98항목 (Playwright + axe-core)
```

푸시·PR마다 `.github/workflows/ci.yml`이 같은 단위 테스트와 브라우저 검증을 자동 실행합니다. 상세한 평가·개선 내역은 [`UPGRADE_REPORT.md`](UPGRADE_REPORT.md)에 있습니다.

### 프로바이더·프록시

OpenAI(`/v1/chat/completions`, `Authorization: Bearer`) · Anthropic(`/v1/messages`, `x-api-key` + `anthropic-version` + `anthropic-dangerous-direct-browser-access`) · Google(`/v1beta/models/{model}:streamGenerateContent?alt=sse`, `x-goog-api-key` 헤더 — URL에 키를 넣지 않음). 셋 중 하나만 키를 넣어도 동작합니다. 실제 키를 서버에 두고 싶으면 `proxy/`의 Cloudflare Worker를 배포해 앱의 **설정 → 연결 → 보안 프록시로 한 번에 설정**에 주소와 접근 토큰을 넣으세요([`proxy/README.md`](proxy/README.md)). 프록시는 허용된 출처·경로만 통과시키고, 토큰은 일정 시간 비교, 본문 2MB 제한, `key=` 쿼리 제거, 응답 캐시 금지를 적용합니다.

### 보안·개인정보

백엔드와 분석 도구가 없습니다. 설정·대화·산출물은 브라우저 `localStorage`(`awr.v2`)에만 저장되고, 키는 기본적으로 `localStorage`에, "이 탭에서만"을 고르면 `sessionStorage`(`awr.keys`)에만 저장되어 탭을 닫으면 사라집니다. 키는 선택한 프로바이더(또는 직접 설정한 Base URL·프록시) 외 어디로도 전송되지 않습니다. 백업은 기본적으로 키를 제외합니다. CSP가 인라인·외부 스크립트 실행을 막고, 마크다운 렌더러는 모든 HTML을 이스케이프합니다. 외부 리소스는 Pretendard 웹폰트 CSS(`cdn.jsdelivr.net`)뿐입니다(스크립트 없음). 취약점은 공개 이슈가 아니라 [`SECURITY.md`](SECURITY.md)의 비공개 제보 절차를 이용해 주세요.

### 기여와 라이선스

이슈는 [버그 신고/기능 제안 템플릿](.github/ISSUE_TEMPLATE/)을 이용하고, PR 전 [`CONTRIBUTING.md`](CONTRIBUTING.md)를 읽어 주세요. 보안 취약점은 비공개로 제보해 주세요. 라이선스는 [MIT](LICENSE) © 2026 MoonHyung Ko 입니다.
