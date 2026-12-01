# Agent War Room — 멀티에이전트 작업실 (v5.0)

AI 에이전트 8명(대장 1 + 전문 7)을 한 방에 모아, 대장 **클로드**가 일을 쪼개 지시하고
팀원이 **앞사람의 결과를 이어받아** 작업한 뒤, 대장이 그 결과를 종합해 **최종 결과물을 산출물함에 자동 저장**하는 웹앱입니다.

> 버전별 평가·개선 내역과 검증 결과는 [`UPGRADE_REPORT.md`](UPGRADE_REPORT.md) 에 정리했습니다.

- **기본 팀 8명**: 👑 클로드(대장) · ⚡ 챗지피티 · ✨ 제미나이 · 💙 베프 · 🌙 루나 · 🎨 뮤즈 · 🔑 키링 · 🛡️ 부이
- **진짜 협업**: 지휘실에서는 각 팀원이 이번 작업에서 먼저 나온 팀원 결과를 받아 이어서 일하고, 대장은 그 결과 전체를 종합합니다.
- **검수 → 수정 라운드**: 검수 담당이 수정을 요청하면 지목된 팀원(최대 2명)이 수정본을 낸 뒤 대장이 수정본 기준으로 종합합니다.
- **팀 기억**: 대화가 길어지면 대장이 오래된 대화를 요약해 보관하고(브리프 보기에서 확인·삭제), 이후 모든 답변의 맥락으로 씁니다.
- **텍스트 첨부**: `.md .txt .csv .json …` 파일을 끌어다 놓거나 📎 로 붙이면 모든 담당 에이전트에게 전달됩니다(원문은 저장하지 않음).
- **병렬 브레인스토밍**: 대회의실·`@all` 은 팀원이 동시에(3명씩) 답해 2~3배 빠릅니다. 서로의 답에 끌려가지 않도록 독립적으로 발상합니다.
- **3개 프로바이더 BYOK**: OpenAI · Anthropic(Claude) · Google(Gemini). 에이전트마다 다른 회사 모델을 섞어 씁니다.
- **실행 현황 패널**: 단계 파이프라인 · 담당 배분(상태·소요 시간·토큰) · 이번 실행의 호출/토큰/추정 비용.
- **최종 결과물 카드**: 복사 · `.md` 다운로드 · 산출물 보기 · 다시 실행 + 소요 시간/토큰/비용.
- **안정성**: 일시 오류(5xx·529·네트워크) 자동 재시도, 401/403/404/429 즉시 중단, 응답 잘림·거절 안내, 실패 시 `다시 시도`.
- **보안**: 키 보관 방식 선택(브라우저 / 이 탭에서만), 실제 키를 서버에 두는 **보안 프록시**(`proxy/`, Cloudflare Worker), 엄격한 CSP.
- **모델 점검**: 연결 테스트로 받은 모델 목록과 배정을 대조해, 없는 모델은 실행 전에 경고합니다(404 예방).
- **편의 기능**: 명령 팔레트(`Ctrl/⌘ K`), `@` 자동완성·지목 메뉴, 메시지마다 복사·이어 묻기, 작업 중 다른 채널 둘러보기, 산출물 검색, 백업 내보내기/가져오기, 오프라인(PWA).
- **품질**: 다크/라이트·PC/모바일 전 화면 **axe-core 접근성 위반 0건**, 단위 테스트 30개 + 브라우저 검증 87항목, GitHub Actions CI.

빌드 도구가 없습니다. 정적 파일만으로 동작하며 그대로 정적 호스팅(GitHub Pages 등)에 올릴 수 있습니다.

---

## 1. 실행하기

ES Module 을 쓰기 때문에 **`index.html` 을 더블클릭(`file://`)하면 동작하지 않습니다.** 로컬 서버로 띄우세요.

```powershell
# 압축을 푼 폴더에서
py -m http.server 8080        # 또는 python -m http.server 8080 / npx serve -l 8080
```

브라우저에서 <http://localhost:8080> 접속. 첫 화면은 **데모 모드**라 API 키 없이 전체 협업 흐름을 볼 수 있습니다.

- 홈 화면에 추가하면 앱처럼 열리고, 한 번 열어 둔 뒤에는 오프라인에서도 데모가 동작합니다(`sw.js`, 네트워크 우선이라 배포하면 바로 최신본이 반영됨).
- 저장 데이터(설정·대화·산출물)는 그 브라우저의 `localStorage` 에만 남습니다. 기기 간 이동은 **설정 → 일반 → 백업 내보내기/가져오기**.
- 기존 v3.x 를 쓰던 브라우저에서 열면 키·대화·산출물이 그대로 이어집니다(같은 저장 키 `awr.v2`).

GitHub Pages 배포는 이전과 같습니다: 저장소 루트에 파일을 올리고 `git push` → 1~2분 뒤 반영.

---

## 2. 화면 구성

| 영역 | 내용 |
|---|---|
| 왼쪽 사이드바 | **채널**(실행 중이면 회전 표시, 산출물 수 배지) · **팀**(클릭하면 @지목, 연필은 편집, 작업 중이면 테두리가 숨쉼) · 연결 상태 카드 |
| 상단 | 채널 이름·모드 · 보기 전환(**대화 · 산출물 · 팀 현황 · 브리프**) · 테마 · 채널 메뉴(내보내기·편집·비우기·삭제) · 실행 현황 토글 |
| 대화 | 계획 카드 → 팀원 답변(동시 스트리밍) → **최종 결과물 카드**. 위로 스크롤해 읽는 중이면 끌어내리지 않고 `최신 메시지` 버튼만 띄웁니다. |
| 입력창 | `@ 지목` 메뉴, 모드 안내, 보내기/중지. `Enter` 전송 · `Shift+Enter` 줄바꿈 · `Esc` 중지 |
| 실행 현황 | 단계 파이프라인 · 담당 배분(순차/동시) · 이번 실행 통계 · 채널 정보. 1280px 이하에서는 오버레이로 열립니다. |

**단축키** — `Ctrl/⌘ K` 명령 팔레트 · `/` 입력창으로 · `Ctrl/⌘ S` 브리프 저장 · `Esc` 메뉴/창 닫기(입력창에서는 작업 중지) · 보기 탭에서 `←/→`

---

## 3. API 연결 (3개 프로바이더, 각각 BYOK)

사이드바 아래 **연결 카드** 또는 **설정 → 연결** 에서 키를 넣습니다. **셋 다 넣을 필요는 없습니다**
(넣은 것만 실연동에 쓰이고, 키가 없는 회사 모델을 배정받은 에이전트는 키가 있는 모델로 자동 대체되며 알림이 뜹니다).

| 프로바이더 | 키 발급 | 호출 주소 · 인증 |
|---|---|---|
| OpenAI | <https://platform.openai.com/api-keys> | `POST {base}/chat/completions` · `Authorization: Bearer` |
| Anthropic | <https://platform.claude.com/settings/keys> | `POST {base}/messages` · `x-api-key` + `anthropic-version: 2023-06-01` + `anthropic-dangerous-direct-browser-access: true` |
| Google | <https://aistudio.google.com/apikey> | `POST {base}/models/{model}:streamGenerateContent?alt=sse` · **`x-goog-api-key` 헤더**(v4부터 URL에 키를 넣지 않음) |

1. 키를 붙여넣고 **연결 테스트** — 모델 목록 조회로 검증합니다(토큰 소모 없음).
2. **저장** 하면 데모 모드가 자동으로 꺼지고 라이브로 전환됩니다.
3. **설정 → 일반 → 기본 모델** 은 모델을 지정하지 않은 에이전트가 씁니다.

### 3.1 요청 세부

- **OpenAI** — SSE + `stream_options.include_usage`. 계획(JSON) 호출만 비스트리밍 + `response_format: json_object`.
- **Anthropic** — 스트리밍 `max_tokens: 16000`, 계획 호출 `8192`. Claude Opus 5.5·Fable 등은 thinking 이 항상 켜져 있고
  thinking 토큰도 `max_tokens` 에 포함되므로 넉넉히 둡니다(과금은 실제 사용량만). `text_delta` 만 말풍선에 쓰고 thinking 블록은 제외.
  `stop_reason: refusal`·`max_tokens` 는 대화에 안내합니다.
- **Gemini** — `systemInstruction` + `contents`. 사용량은 스트림 끝에서 **한 번만** 집계(청크마다 누적값이 오므로), 출력 = candidates + thoughts.
- **temperature** 는 지원하는 모델에만 보냅니다(`js/config.js` 의 `temp` 플래그).
- **재시도** — 408·409·425·5xx·529·네트워크 오류는 지수 백오프로 최대 2회, 429 는 `retry-after` 를 지켜 1회. 401/403/404 는 즉시 중단.

> **키 보관 주의** — 키는 그 브라우저의 `localStorage` 에만 저장되고 서버로 전송되지 않습니다.
> 공용 PC나 공개 배포에서는 키를 브라우저에 두지 말고 각 프로바이더의 **Base URL** 을 사내 프록시로 바꾸세요.

### 3.2 키 보관 · 보안 프록시

- **설정 → 연결 → 키 보관 방식**: `이 브라우저에 저장`(기본) 또는 `이 탭에서만`(sessionStorage — localStorage 에 키가 남지 않고 탭을 닫으면 삭제).
- **보안 프록시**: `proxy/worker.js` 를 Cloudflare Workers 에 배포하면 실제 키는 서버 시크릿으로만 존재하고, 브라우저에는 접근 토큰만 둡니다.
  설정 → 연결 → **보안 프록시로 한 번에 설정** 에 주소·토큰을 넣고 `적용` → `저장`. 배포 방법은 [`proxy/README.md`](proxy/README.md).
- **CSP**: `script-src 'self'` — 인라인·외부 스크립트 주입이 실행되지 않습니다(키가 담긴 저장소 보호). 네트워크는 https 와 localhost 만 허용.
- **연결 테스트**는 그 키로 쓸 수 있는 모델 목록을 저장해 두고, 배정된 모델이 목록에 없으면 설정·실행 전에 알려 줍니다.

### 3.3 에이전트별 모델 바꾸기

1. **팀 현황** 카드의 모델 드롭다운에서 바로 전환(프로바이더별로 묶여 있음, `직접 입력…` 은 편집 창으로).
2. 사이드바 팀원 **연필 아이콘** → 이름·아이콘·색·역할·단계·프로바이더·모델·**임무(시스템 프롬프트)** 를 한 번에 수정.
3. **설정 → 팀 구성** 에서 8명을 한 화면에서 일괄 수정.

목록에 없는 신규 모델은 `직접 입력` 으로 정확한 API 모델 ID 를 넣으면 그대로 호출합니다.
에이전트 이름은 `@멘션` 에 쓰이므로 한글·영문·숫자·`_` 만 허용하고, 중복과 `all` 은 막습니다.

### 3.4 기본 배정 (2026-12-01 기준 공식 ID)

| 에이전트 | 역할 | 기본 모델 | 프로바이더 |
|---|---|---|---|
| 👑 클로드 (**LEAD**) | 대장 · 오케스트레이터 (분해·배분·종합) | `claude-opus-5-5` | Anthropic |
| ⚡ 챗지피티 | 전략 · 추론 | `gpt-6.2-sol` | OpenAI |
| ✨ 제미나이 | 리서치 · 멀티모달 | `gemini-4-hydrogen` | Google |
| 💙 베프 | 실행 · 조율 | `gpt-6.2-sol` | OpenAI |
| 🌙 루나 | 분석 · 기획 | `gemini-4-neon` | Google |
| 🎨 뮤즈 | 크리에이티브 · 비주얼 | `gemini-4-neon` | Google |
| 🔑 키링 | 카피 · 문서 | `claude-sonnet-5-5` | Anthropic |
| 🛡️ 부이 | 검수 · 품질관리 | `gpt-6.2-astra` | OpenAI |

모델 목록·단가는 `js/config.js` 의 `MODELS`·`PRICING` 에 있습니다(1M 토큰당 입력/출력 USD, 캐시·배치 할인 미반영 추정치).
단종·신모델은 각사 문서에서 주기적으로 확인하세요 —
<https://developers.openai.com/api/docs/models> · <https://platform.claude.com/docs/en/models/overview> · <https://ai.google.dev/gemini-api/docs/models>

---

## 4. 파일 구조

```
agent-war-room/
├─ index.html            # 마크업 (CSP · 아이콘 스프라이트 · 사이드바 · 보기 4종 · 실행 현황 · 모달·팔레트)
├─ styles.css            # 디자인 시스템 (토큰 · 다크/라이트 · 3단 반응형)
├─ app.js                # 진입점: 상태 ↔ 엔진 이벤트 ↔ UI, 실행 통계, 첨부, 백업
├─ sw.js                 # 오프라인 캐시(네트워크 우선)
├─ manifest.webmanifest · icon.svg
├─ package.json          # 개발용 스크립트(테스트) — 앱 실행에는 필요 없음
├─ js/
│  ├─ boot.js            # 첫 페인트 전 테마 적용 + 웹폰트 비동기 로드
│  ├─ config.js          # ★ 팀·프롬프트·채널·프로바이더·모델·가격표·첨부 제한
│  ├─ store.js           # localStorage(awr.v2) · 세션 키 보관 · 마이그레이션 · 백업
│  ├─ ui.js              # ★ 렌더러 (병렬 말풍선 · 실행 현황 · 설정 탭 · 팔레트 · 접근성)
│  ├─ markdown.js        # 의존성 없는 마크다운 (표 · 코드 복사 · 체크리스트 · @멘션)
│  ├─ llm.js             # ★ 3사 클라이언트 (SSE · 재시도 · 종료 사유 · 모델 목록)
│  ├─ engine.js          # ★ 오케스트레이터 (기억 → 계획 → 순차/병렬 → 수정 라운드 → 종합)
│  ├─ demo.js            # 데모 대본 엔진 (같은 이벤트)
│  └─ openai.js          # 2.x 호환 재수출
├─ proxy/                # 보안 프록시 (Cloudflare Worker · wrangler.toml · 안내)
├─ tests/
│  ├─ unit/*.test.mjs    # 단위 테스트 (엔진·LLM·마크다운·저장소·프록시) — 브라우저 불필요
│  └─ verify.cjs         # Playwright 브라우저 검증 (데모·모의 3사·접근성)
└─ .github/workflows/ci.yml
```

---

## 5. 동작 방식

### 5.1 채널 모드별 파이프라인

| 모드 | 흐름 | 결과물 |
|---|---|---|
| 🎯 `ops` 지휘실 | 클로드 계획(JSON) → **순차** 실행(각자 앞사람 결과를 받음) → 검수 → **수정 라운드**(요청 시) → 클로드 종합 | 산출물 저장 |
| 🏛️ `board` 대회의실 | 클로드 프레임 → 전원 **동시** 발상(독립) → 클로드가 3개로 압축 | 산출물 저장 |
| ☕ `lounge` 라운지 | 클로드 또는 **지목된 에이전트**가 바로 3~6줄 (계획 호출 없음) | 없음 |
| `@all` | 전원 동시 한마디 → 클로드 짧게 정리 | 산출물 저장 |
| `@에이전트` | 그 에이전트가 먼저 답 → 이어서 계획대로 진행 | 모드에 따름 |

### 5.2 엔진 ↔ UI 이벤트 계약

`engine.js` 와 `demo.js` 는 같은 이벤트를 냅니다. 여러 에이전트가 동시에 말할 수 있으므로 UI 는 `agentId` 로 말풍선을 구분합니다.

```js
{ type:'status',      text }
{ type:'stage',       id, status:'active'|'done' }                 // 병렬이면 같은 단계가 여러 번 active
{ type:'plan',        steps:[{agentId, task, model}], note, artifactTitle, parallel }
{ type:'plan-add',    steps:[{agentId, task, model, revision:true}] }  // 수정 라운드
{ type:'memory',      text, uptoId, count }                            // 팀 기억 갱신
{ type:'agent-start', agentId, kind:'plan'|'msg'|'final', model, provider, revision? }
{ type:'agent-delta', agentId, delta, full }
{ type:'agent-end',   agentId, kind, ok, aborted? }
{ type:'usage',       agentId, usage:{in, out}, model }             // 호출당 1회
{ type:'notice',      text, level:'info'|'warn' }                   // 모델 대체 · 응답 잘림 · 거절
{ type:'error',       message, soft?, agentId? }
{ type:'end',         reason:'done'|'aborted'|'error' }
```

### 5.3 프롬프트 맥락 구성

각 팀원 호출의 user 메시지는 `[앞선 대화 요약 — 팀 기억]` · `[최근 대화]` · `[이번 작업 — 지금까지 나온 팀원 결과]` · `[사용자 요청]` · `[네가 맡은 일]` 로 나뉩니다.
팀 기억은 최근 12개를 뺀 오래된 대화가 6,000자를 넘을 때 대장이 8~15줄로 요약·갱신합니다(`MEMORY_KEEP`·`MEMORY_TRIGGER_CHARS`).
수정 라운드는 검수 결과에 "수정 요청/수정 후/보완 필요" 등이 있으면 그 뒤에 지목된 팀원(대장·검수자 제외, 최대 2명)을 다시 부릅니다(설정 → 일반에서 끌 수 있음).
최종 종합은 `[이번 작업에서 팀원들이 낸 결과]`(메시지당 최대 3,500자, 합계 20,000자)를 받아 편집·압축합니다.
브리프·팀 규칙은 모든 시스템 프롬프트 뒤에 붙습니다(빈 칸은 생략).

### 5.4 모델 배정 해석 순서

1. 배정된 모델의 프로바이더 키가 있으면 그대로 호출.
2. 없으면 기본 모델(키가 있는 경우)로 대체하고 알림.
3. 그것도 없으면 키가 있는 다른 프로바이더의 대체 모델로.
4. 키가 하나도 없으면 명확한 오류 + `설정 열기` 버튼.

---

## 6. 검증 (개발용)

```bash
npm install                      # playwright · axe-core (개발용)
npm test                         # 단위 테스트 30개 — 브라우저 없이 1~2초
npx playwright install chromium
npm run serve &                  # http://localhost:8080
npm run test:e2e                 # 브라우저 검증 87항목
```

- **단위**: 계획 파싱, 맥락 구성, 모델 대체 순서, 수정 대상 선정, 기억 요약 범위, 3사 SSE 파싱·사용량·종료 사유·재시도·401, 마크다운 XSS 방지,
  저장소 이관·세션 키·임시 필드 제외·백업, 프록시 출처·토큰·경로 제한·키 교체.
- **브라우저**: 데모 완주(수정 라운드 포함), 병렬 스트리밍, 모의 3사 실연동(팀원 간 결과 전달·최종 종합 입력·수정본 전달), 기억 요약,
  첨부, 503 재시도, 401 중단, 중지, 이관, 설정 유지, 세션 키, 모델 점검, 프록시 적용, CSP 차단, **axe-core 위반 0건**, 모바일 가로 넘침·콘솔 오류 0건.
- 푸시하면 `.github/workflows/ci.yml` 이 같은 검증을 돌립니다.

---

## 7. 확장 포인트

1. **에이전트 추가** — UI 의 `+` 로 즉시. 코드로 고정하려면 `DEFAULT_AGENTS` 에 추가(기본 멤버를 바꾸면 `TEAM_REV` 를 올리고 `LEGACY_AGENTS` 에 옛 정체성 한 줄).
2. **모델 추가** — `MODELS` 와 `PRICING` 에 한 줄씩.
3. **새 프로바이더** — `PROVIDERS` 에 항목 + `llm.js` 에 `chatXxx()` → `chat()` switch 에 연결. 5.2 이벤트만 지키면 UI 는 그대로.
4. **서버 프록시** — 프로바이더별 Base URL 을 사내 Worker/Express 로, 키는 서버 환경변수로.
5. **저장소 교체** — `store.js` 의 `load()`/`save()` 만 교체(`serialize`·`fromSaved` 재사용).
6. **병렬 동시성** — `engine.js` 의 `PARALLEL_LIMIT`(기본 3). 레이트 리밋이 낮으면 2로.

### localStorage 스키마 (`awr.v2`, v4)

v3.1 과 호환됩니다. v4·v5 에서 추가된 필드만 표시합니다. `_` 로 시작하는 실행 중 임시 값은 저장하지 않습니다.

```jsonc
{
  "version": 2, "team": 3, "appVersion": "4.0.0",
  "view": "chat",                                     // 마지막으로 본 보기
  "settings": { "providers": { … }, "model": "gpt-6.2-sol", "demo": true, "temperature": 0.8, "speed": 1, "theme": "dark",
                "reviewLoop": true, "keyStorage": "local",          // "session" 이면 키는 sessionStorage(awr.keys)에만
                "models": { "openai": ["gpt-6.2-sol", …] } },       // 연결 테스트로 받은 사용 가능 모델
  "agents": [ … ],
  "channels": [{
    "id": "ch_ops", "mode": "ops", "messages": [
      { "role": "agent", "kind": "final", "text": "…", "artifactId": "art_…", "title": "…",
        "stats": { "ms": 30200, "in": 1600, "out": 1100, "cost": 0.02 } },
      { "role": "notice", "level": "error", "text": "…", "retry": true }
    ],
    "plan": [{ "agentId": "gemini", "task": "…", "model": "…", "status": "done", "ms": 2400, "in": 182, "out": 102 }],
    "planParallel": false,
    "lastPrompt": "…",
    "memory": { "text": "- 결정: …", "uptoId": "m_…", "count": 24 },   // 팀 기억(요약)
    "lastRun": { "status": "done", "ms": 30200, "calls": 9, "in": 1600, "out": 1100, "cost": 0.02, "agents": 8 }
  }]
}
```

UI 환경설정(실행 현황 패널 열림 여부)은 `awr.ui` 에 따로 둡니다.

---

## 8. 알려진 한계

- 프록시 없이 직접 호출하면 키가 브라우저(또는 탭)에 있습니다. 공개 배포는 `proxy/` 를 쓰세요.
- Anthropic 브라우저 직접 호출은 조직 설정에 따라 CORS 가 막힐 수 있습니다(프록시로 해결).
- 산출물은 채널당 최근 60개, 메시지는 200개까지 저장(용량 보호). 저장 공간이 차면 경고합니다.
- 한 번에 한 채널만 실행합니다(다른 채널은 둘러볼 수 있음).
- 첨부는 텍스트 파일만(파일당 4만 자, 합계 8만 자). PDF·이미지·음성은 범위 밖입니다.
- 모델 ID·단가표는 2026-12-01 기준입니다. 연결 테스트가 실제 사용 가능 여부를 알려 주지만 단가는 직접 갱신해야 합니다.
