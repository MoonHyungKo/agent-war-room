# Agent War Room — 멀티에이전트 메신저 (v3.1)

AI 에이전트 8명(대장 1 + 전문 7)을 한 채팅방에 모아, 대장 **클로드**가 일을 쪼개 지시하고
팀원끼리 `@멘션`으로 피드백하며 **최종 결과물을 자동으로 만들어 작업실에 쌓는** 웹앱입니다.

- **기본 팀 8명**: 👑 클로드(대장) · ⚡ 챗지피티 · ✨ 제미나이 · 💙 베프 · 🌙 루나 · 🎨 뮤즈 · 🔑 키링 · 🛡️ 부이
- **이름·역할·임무는 언제든 교체**: 설정 또는 에이전트 편집 창에서 이름, 역할(한 줄 소개),
  **임무(시스템 프롬프트)** 를 바로 고치고 저장하면 다음 답변부터 새 임무로 일합니다.
- **3개 프로바이더 BYOK**: OpenAI · Anthropic(Claude) · Google(Gemini) 키를 각각 넣고 연결 테스트
- **에이전트별 모델 배정**: 한 팀 안에서 GPT · Claude · Gemini 를 섞어 쓸 수 있고,
  에이전트마다 **실제 공식 모델 ID**(`gpt-6.2-sol`, `claude-opus-5-5`, `gemini-4-hydrogen` …)를
  드롭다운으로 바로 바꿀 수 있습니다. 목록에 없는 신규 모델은 **직접 입력(커스텀 ID)** 으로 추가.
- 채널(방) 3종: 🏛️ **대회의실**(브레인스토밍) · 🎯 **지휘실**(지휘·배분·검수) · ☕ **라운지**(자유 대화)
- 탭 4종: **회의실**(채팅) · **작업실**(산출물) · **에이전트 현황**(모델·상태·토큰·비용) · **공유 메모**(브리프)
- 하단 원터치 `@멘션` 칩(8명 모두 표시·가로 스크롤), `@` 자동완성, 실시간 타이핑/워크플로우 스테퍼
- **데모 모드**(키 없이 즉시 체험) + **실연동**(각사 SSE 스트리밍)
- 다크/라이트 테마, PC/모바일 반응형, PWA 메타 태그

빌드 도구가 없습니다. 정적 파일만으로 동작하며 그대로 정적 호스팅에 올릴 수 있습니다.

---

## 1. 폰에서 바로 열기 (설치 없음)

**<https://moonhyungko.github.io/agent-war-room/>**

- 첫 화면이 **데모 모드**라서 API 키 없이 바로 전체 협업 흐름을 볼 수 있습니다.
- 홈 화면에 추가하면 앱처럼 열립니다(크롬: ⋮ → **홈 화면에 추가**).
- 저장 데이터(설정·대화·산출물)는 그 브라우저의 `localStorage`에만 남습니다. 폰과 PC는 서로 공유되지 않습니다.

---

## 2. 집 PC에서 테스트하기

ES Module을 쓰기 때문에 **`index.html`을 더블클릭해서 `file://`로 열면 동작하지 않습니다.**
아래 세 가지 방법 중 편한 것을 쓰세요.

### 방법 A — 배포된 주소를 브라우저로 열기 (가장 간단)

크롬 주소창에 <https://moonhyungko.github.io/agent-war-room/> 입력. 폰과 완전히 같은 화면입니다.

### 방법 B — ZIP을 받아 로컬 서버로 띄우기 (파일 수정 없이 확인)

1. `agent-war-room.zip`(채팅으로 받은 파일)을 압축 해제합니다(예: `C:\Users\내이름\agent-war-room`).
   저장소에서 직접 받으려면 <https://github.com/MoonHyungKo/agent-war-room> → 초록 **Code** 버튼 → **Download ZIP**.
2. 그 폴더에서 **Shift + 마우스 오른쪽 클릭 → "터미널에서 열기"**(또는 "PowerShell 창 여기서 열기").
3. 아래 중 하나를 실행합니다.

```powershell
py -m http.server 8080
# 또는 (Python 명령이 py가 아닐 때)
python -m http.server 8080
# 또는 (Node.js가 설치되어 있을 때)
npx serve -l 8080
```

4. 브라우저에서 **<http://localhost:8080>** 접속.
5. 끝낼 때는 터미널에서 `Ctrl + C`.

> 포트 8080이 이미 쓰이고 있으면 `8080`을 `8081` 등으로 바꿔 실행하고 주소도 같이 바꿉니다.
> `py`도 `python`도 없다는 오류가 나면 <https://www.python.org/downloads/windows/> 에서 설치하고,
> 설치 화면에서 **"Add python.exe to PATH"** 를 체크하세요. Node.js는 <https://nodejs.org/ko> 에서 LTS 설치.

### 방법 C — git clone 후 수정하기 (Codex / Claude Code로 이어서 개발)

```powershell
git clone https://github.com/MoonHyungKo/agent-war-room.git
cd agent-war-room
py -m http.server 8080
```

- 코드를 고치면 **브라우저 새로고침(F5)** 만으로 반영됩니다(빌드 단계 없음). `Ctrl + Shift + R`로 캐시를 비우면 확실합니다.
- VS Code로 폴더를 열고 편집하는 것을 권장합니다. `js/config.js`(에이전트·모델·가격), `js/ui.js`(화면),
  `js/engine.js`(진행 순서)만 알면 대부분의 수정이 됩니다.
- 수정 후 반영하려면:

```powershell
git add -A
git commit -m "수정 내용"
git push
```

푸시하고 1~2분 뒤 Pages 주소를 새로고침하면 배포본에도 반영됩니다.

---

## 3. API 연결 (3개 프로바이더, 각각 BYOK)

우측 상단 **⚙ 설정 · API 연결** 에서 세 칸을 각각 채웁니다. **셋 다 넣을 필요는 없습니다**
(넣은 것만 실연동에 쓰이고, 나머지 에이전트는 키가 있는 모델로 자동 대체됩니다).

| 프로바이더 | 키 발급 | 저장 위치 | 호출 주소 |
|---|---|---|---|
| OpenAI | <https://platform.openai.com/api-keys> | `localStorage` `providers.openai.apiKey` | `https://api.openai.com/v1/chat/completions` |
| Anthropic (Claude) | <https://platform.claude.com/settings/keys> | `providers.anthropic.apiKey` | `https://api.anthropic.com/v1/messages` |
| Google (Gemini) | <https://aistudio.google.com/apikey> | `providers.google.apiKey` | `https://generativelanguage.googleapis.com/v1beta/models/{model}:streamGenerateContent?alt=sse` |

1. 키를 붙여넣고 그 줄의 **연결 테스트** 를 누르면 목록 조회로 키를 검증합니다(토큰 소모 없음).
2. **저장** 하면 키가 있던 프로바이더만 실연동으로 전환되고 데모 모드는 자동으로 꺼집니다.
3. **기본 모델** 은 “모델을 지정하지 않은 에이전트”가 쓰는 모델입니다. 목록에서 고르거나 ID를 직접 입력합니다.

### 3.1 프로바이더별 요청 형식 (브라우저 직접 호출)

- **OpenAI** — `POST /chat/completions`, `Authorization: Bearer`, SSE + `stream_options.include_usage: true`.
  계획(JSON) 호출만 비스트리밍 + `response_format: {type:'json_object'}`.
- **Anthropic** — `POST /messages`, 헤더 `x-api-key`, `anthropic-version: 2023-06-01`,
  **`anthropic-dangerous-direct-browser-access: true`** (브라우저 CORS 허용용 공식 헤더), `stream: true`.
  `system` 은 메시지가 아니라 최상위 문자열로 보내고, `max_tokens` 는 필수라 4096으로 보냅니다.
- **Gemini** — `POST /v1beta/models/{model}:streamGenerateContent?alt=sse&key={apiKey}`,
  `systemInstruction` + `contents`, `generationConfig.maxOutputTokens`. `usageMetadata` 로 토큰을 집계하고,
  `thought: true` 파트는 말풍선에서 제외합니다.
- **temperature** 는 지원하는 모델에만 보냅니다(GPT-5/6 계열·Claude 5 계열·Gemini 4/3.6+ 는 샘플링 파라미터를
  무시하거나 거부하므로 `js/config.js` 의 `temp` 플래그로 제어).

> **키 보관 주의** — 키는 그 브라우저의 `localStorage`에만 저장되고 이 저장소나 서버로 전송되지 않습니다.
> 공용 PC나 공개 배포에서는 키를 브라우저에 두지 말고, 아래 "확장 포인트"의 프록시를 두세요.

비용은 **에이전트 현황** 탭에서 호출 수·입출력 토큰·**모델별 추정 비용**으로 볼 수 있습니다
(`js/config.js`의 `PRICING` 은 2026-12-01 기준 각사 공개 가격표입니다).

### 3.2 에이전트별 모델 바꾸는 방법 (3가지)

1. **에이전트 현황 탭 카드의 모델 드롭다운** — 카드마다 있는 `gpt-6.2-sol ▾` 를 열어 바로 전환.
   프로바이더별로 묶여 있어 `claude-sonnet-5-5 → claude-opus-5-5`, `gpt-6.2-sol → gpt-6.2-astra` 처럼
   같은 회사 안에서 티어만 바꾸거나, 다른 회사 모델로 갈아탈 수 있습니다. `직접 입력…` 을 고르면 편집 창이 열립니다.
2. **`모델 변경` 버튼 / 사이드바 연필 아이콘** — 에이전트 편집 창에서 **이름 · 역할 · 프로바이더 · 담당 모델** 을 한 번에 수정.
3. **전체 교체** — 편집 창의 **프로바이더** 를 바꾸면 담당 모델 목록이 그 회사 모델로만 다시 채워집니다.

모델을 비우면 설정의 **기본 모델** 을 씁니다. 목록에 없는 신규 모델은 `담당 모델 → 직접 입력` 에서
정확한 API 모델 ID를 넣으면 됩니다(예: `gpt-6.2-astra`). 프리셋에 없는 ID도 그대로 호출합니다.

말풍선에는 **그 답변을 실제로 만든 모델 ID** 가, 에이전트 현황 카드에는 **배정된 모델 ID** 가 표시됩니다.

### 3.3 기본 배정과 모델 목록 (2026-12-01 기준 공식 ID)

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

> 대장(`LEAD`)은 id `claude` 인 에이전트입니다. 이름·역할·임무는 바꿔도 대장 자리는 유지되며
> (옛 id `captain` 도 대장으로 인식), 계획 작성과 최종 종합은 항상 이 에이전트가 맡습니다.

### 3.4 기본 팀 이름·역할·임무 바꾸기 (언제든)

기본 8명의 이름과 역할은 출발점일 뿐입니다. 두 곳에서 모두 바꿀 수 있습니다.

1. **⚙ 설정 · API 연결 → 에이전트별 이름·역할·모델·임무**
   - 이름·역할(한 줄 소개)·담당 모델은 칸에서 바로 고칩니다.
   - **임무 · 시스템 프롬프트** 를 펼쳐 지시사항을 고칩니다. **저장** 을 누르면 다음 답변부터 적용됩니다.
2. **사이드바/에이전트 현황의 연필 아이콘(에이전트 편집)**
   - 아이콘·이름·역할·색·워크플로우 단계·프로바이더·모델·**시스템 프롬프트(임무)** 를 한 번에 수정.

- 바꾼 값은 `localStorage` 의 `agents[].name / roleKo / system` 에 저장되어 새로고침해도 유지됩니다.
- 임무는 **그 에이전트의 LLM 호출 시스템 프롬프트 맨 앞**에 그대로 들어갑니다. 대화·산출물은 지우지 않습니다.
- 임무를 지우면 이름과 역할만으로 답합니다. `/tmp` 같은 메모가 아니라 서버가 없는 브라우저 저장소라는 점만 주의하세요.

**OpenAI** — `gpt-6.2-astra`($8/$40), `gpt-6.2-sol`($2/$10), `gpt-6-luna`($0.10/$0.50),
`gpt-6.1-terra`($1/$5), `gpt-5.6-sol`($4/$20), `gpt-5.4-mini`($0.75/$4.50), `gpt-5.2`($1.75/$14),
`gpt-5-mini`($0.25/$2), `gpt-4.1`($2/$8), `gpt-4.1-mini`($0.40/$1.60), `gpt-4o`($2.50/$10), `gpt-4o-mini`($0.15/$0.60)

**Anthropic (Claude)** — `claude-fable-5-2`($8/$40), `claude-opus-5-5`($4/$20), `claude-sonnet-5-5`($2/$10),
`claude-haiku-5-5`($0.10/$0.50), `claude-opus-5`($5/$25), `claude-opus-4-8`($5/$25),
`claude-sonnet-5`($2/$10), `claude-sonnet-4-6`($3/$15)

**Google (Gemini)** — `gemini-4-carbon`($4/$20), `gemini-4-argon`($4/$20), `gemini-4-neon`($3/$15),
`gemini-4-hydrogen`($1.50/$7.50), `gemini-3.8-flash`($0.75/$3.75), `gemini-3.6-flash`($0.75/$3.75),
`gemini-3.5-flash-lite`($0.30/$2.50), `gemini-3.1-flash-lite`($0.10/$0.40)

> 괄호는 **1M 토큰당 입력/출력 USD**(공개 가격). 배치·캐시·장문 할인은 반영하지 않은 단순 추정치입니다.
> 모델이 단종되면(예: `gemini-2.5-*`, `claude-sonnet-4-5`) 404/400 오류가 나고, 앱은 그 사실을 그대로 알려 줍니다.
> 단종·신모델 목록은 각사 문서에서 확인하세요 — OpenAI · Anthropic · Google 순서대로 링크:
> <https://developers.openai.com/api/docs/models>, <https://platform.claude.com/docs/en/models/overview>,
> <https://ai.google.dev/gemini-api/docs/models>

---

## 4. 파일 구조

```
agent-war-room/
├─ index.html            # 마크업 (사이드바 · 탭 · 채널 · 뷰 4종 · 모달)
├─ styles.css            # 디자인 시스템 (CSS 변수 · 다크/라이트 · 반응형)
├─ app.js                # 진입점: 상태·UI·엔진 연결, 이벤트 → 화면 반영
├─ manifest.webmanifest  # PWA 매니페스트
├─ icon.svg              # 앱 아이콘
└─ js/
   ├─ config.js          # ★ 에이전트 역할/프롬프트, 채널, 프리셋, 프로바이더, 모델, 가격표
   ├─ store.js           # localStorage 스키마(awr.v2), 마이그레이션, 사용량/내보내기
   ├─ ui.js              # ★ 렌더러: 탭·채널·메시지·산출물·현황·설정·모델 선택
   ├─ markdown.js        # 의존성 없는 마크다운 렌더러(표·코드·@멘션 하이라이트)
   ├─ llm.js             # ★ 멀티 프로바이더 클라이언트(OpenAI·Anthropic·Gemini SSE)
   ├─ openai.js          # 2.x 호환용 재수출(→ llm.js)
   ├─ engine.js          # ★ 오케스트레이터: 계획 → 배분 → 실행 → 종합 (에이전트별 모델)
   └─ demo.js            # 데모 대본 엔진 (같은 이벤트를 흉내)
```

> `tests/`(Playwright 검증 스크립트)와 `screenshots/`는 개발용이라 배포에는 필요 없습니다.

**책임 경계**

| 모듈 | 책임 | 바꿔도 되는 것 |
|---|---|---|
| `config.js` | 팀 구성·성격·프리셋·프로바이더·모델·가격표 | 거의 모든 제품 성격 |
| `llm.js` | 각사 API 형식·헤더·SSE 파싱·오류 매핑 | 새 프로바이더 추가 |
| `engine.js` | 어떤 순서로 누구를 부를지, 어느 모델로 부를지 | 프롬프트 전략 |
| `ui.js` | 화면과 입력 | 디자인·컴포넌트 |
| `store.js` | 저장 방식 | IndexedDB/Supabase 등으로 교체 |
| `app.js` | 위 셋의 배선 | 거의 손댈 일 없음 |

---

## 5. 동작 방식

### 5.1 채널 모드별 파이프라인

| 모드 | 흐름 | 결과물 |
|---|---|---|
| 🎯 `ops` 지휘실 | 클로드 계획(JSON) → 배분 → 각자 산출 → 부이 검수 → 클로드 종합 | 작업실 아티팩트 생성 |
| 🏛️ `board` 대회의실 | 클로드 프레임 → 전원(7명)이 각자 아이디어(짧게) → 클로드가 3개로 압축 | 아티팩트 생성 |
| ☕ `lounge` 라운지 | 클로드(또는 지목된 에이전트)가 3~6줄로 즉답 | 없음 |
| `@all` | 전원이 한마디씩 → 클로드가 짧게 정리 | 아티팩트 생성 |
| `@에이전트` | 그 에이전트가 먼저 답 → 클로드가 이어서 계획·진행 | 모드에 따름 |

### 5.2 엔진 ↔ UI 이벤트 계약

`engine.js`와 `demo.js`는 **같은 이벤트**를 emit하고, `app.js`가 이를 상태에 반영합니다.
새 엔진(로컬 Ollama, 사내 API)을 붙일 때도 이 계약만 지키면 UI는 그대로 동작합니다.

```js
{ type:'status',      text }
{ type:'stage',       id, status:'active'|'done' }        // STAGES 5단계
{ type:'plan',        steps:[{agentId, task, model}], note, artifactTitle }
{ type:'agent-start', agentId, kind:'plan'|'msg'|'final', model, provider }
{ type:'agent-delta', agentId, delta, full }              // 스트리밍 누적 텍스트
{ type:'agent-end',   agentId, kind }
{ type:'usage',       agentId, usage:{in, out}, model }    // 토큰 사용량 + 모델
{ type:'notice',      text }                              // 키 없음 → 모델 대체 안내
{ type:'error',       message, soft? }
{ type:'end',         reason:'done'|'aborted'|'error' }
```

### 5.3 모델 배정 해석 순서

1. 에이전트에 배정된 모델의 프로바이더 키가 있으면 → **그 모델 그대로** 호출.
2. 없으면 → 설정의 **기본 모델**(키가 있는 경우)로 대체하고 `notice` 로 한 번 알립니다.
3. 그것도 없으면 → 키가 있는 **다른 프로바이더의 기본 모델**로 대체합니다.
4. 키가 하나도 없으면 → “데모 모드를 끄고 키를 넣어라”는 명확한 오류를 띄우고 멈춥니다.

### 5.4 프롬프트 설계 요점

- 모든 에이전트 프롬프트에 **`▶ 착수: …` 한 줄 → 본문** 규칙을 넣어 "알겠습니다"식 빈 응답을 막습니다.
- `@이름`으로 다음 담당을 호출하게 해 대화가 릴레이처럼 이어집니다.
- 팀 구성 블록에 각자의 **모델 ID** 를 넣어, 모델별 강점을 살린 역할 분담을 유도합니다.
- 대장(클로드)의 계획은 JSON 으로 받아 파싱하고, 실패하면 기본 순서로 폴백합니다.
- 401/403/404/429/키없음 은 파이프라인을 즉시 중단합니다(같은 실패를 7번 반복하지 않음).

---

## 6. 검증 (개발용)

```bash
cd agent-war-room
python3 -m http.server 8811 &
PLAYWRIGHT_BROWSERS_PATH=/workspace/.pw-browsers python3 tests/verify.py            # 데모·UI 전반
PLAYWRIGHT_BROWSERS_PATH=/workspace/.pw-browsers python3 tests/verify_providers.py  # 3사 실연동(모의)
PLAYWRIGHT_BROWSERS_PATH=/workspace/.pw-browsers python3 tests/verify_pages.py      # 배포본(Pages) 확인
```

- `tests/verify.py` — 데모 파이프라인 완주(8명 발언), 모델명 표시, 카드에서 모델 전환·`localStorage` 유지,
  편집 창의 프로바이더/모델/커스텀 입력, 설정의 3개 키 칸과 **이름·역할·임무(system) 편집 → 새로고침 후 유지**,
  **3.0 기본 멤버(캡틴·스카우트·라이터·비주얼·크리틱) 데이터의 8인 자동 전환**(키·대화·산출물·모델 보존),
  PC·모바일 레이아웃, **콘솔 에러 0건**.
- `tests/verify_providers.py` — Playwright route 로 세 프로바이더 응답을 흉내 내
  **요청 URL·헤더·본문 형식**, SSE 누적, 토큰 집계, 키 없음 대체, 401 안내,
  **바꾼 임무(system)가 실제 요청에 실리는지**를 검증합니다.
  스크린샷은 `screenshots/` 에 저장됩니다.

---

## 7. 확장 포인트 (Codex / Claude Code 로 이어가기)

1. **에이전트 추가** — UI의 `+ 추가`로 즉시. 코드로 고정하려면 `js/config.js`의 `DEFAULT_AGENTS`에 객체 추가
   (`stage`는 `STAGES`의 id 중 하나, `model` 은 모델 ID). 기본 멤버를 통째로 바꾸려면
   `DEFAULT_AGENTS` + `TEAM_REV` 를 올리고, 옛 정체성은 `LEGACY_AGENTS` 에 한 줄 추가하면
   기존 사용자 브라우저도 자동으로 새 구성으로 이동합니다.
2. **모델 추가/교체** — `js/config.js`의 `MODELS`(id·provider·label·temp)와 `PRICING` 에 한 줄씩.
   UI 드롭다운과 가격 계산이 자동으로 따라옵니다.
3. **새 프로바이더** — `PROVIDERS` 에 항목 추가 + `js/llm.js` 에 `chatXxx()` 를 만들고 `chat()` 의 switch 에 연결.
   5.2의 이벤트만 emit하면 UI 는 그대로 동작합니다.
4. **서버 프록시** — 설정의 프로바이더별 `Base URL` 을 사내 Worker/Express 주소로 바꾸고 키는 서버 환경변수로.
5. **저장소 교체** — `js/store.js`의 `load()`/`save()`만 교체.
6. **PWA 오프라인** — `sw.js`(cache-first)를 추가하고 `app.js`에서 등록. 데모 모드는 오프라인에서도 완전히 동작합니다.

### localStorage 스키마 (`awr.v2`, 3.1)

```jsonc
{
  "version": 2,
  "team": 3,                       // 팀 구성 버전 — 부족하면 로드 시 기본 멤버를 자동 업그레이드
  "settings": {
    "providers": {
      "openai":    { "apiKey": "", "baseUrl": "https://api.openai.com/v1" },
      "anthropic": { "apiKey": "", "baseUrl": "https://api.anthropic.com/v1" },
      "google":    { "apiKey": "", "baseUrl": "https://generativelanguage.googleapis.com/v1beta" }
    },
    "model": "gpt-6.2-sol", "demo": true, "temperature": 0.8, "speed": 1, "theme": "dark"
  },
  "agents":   [{ "id": "claude", "name": "클로드", "emoji": "👑", "role": "Captain",
                 "roleKo": "대장 · 오케스트레이터", "color": "#f5b942", "stage": "plan",
                 "model": "claude-opus-5-5", "system": "…언제든 바뀔 수 있는 임무…" }],
  "channels": [{ "id": "ch_ops", "name": "지휘실", "mode": "ops",
                 "messages": [{ "role": "agent", "agentId": "keyring", "model": "claude-sonnet-5-5", "text": "…" }],
                 "plan": [], "stages": {},
                 "artifacts": [{ "id": "art_…", "title": "…", "kind": "doc|code",
                                 "agentId": "claude", "text": "…", "createdAt": 0 }],
                 "memo": { "brief": "", "rules": "" },
                 "usage": { "calls": 0, "in": 0, "out": 0,
                            "byAgent": { "keyring": { "calls": 1, "in": 120, "out": 80, "model": "claude-sonnet-5-5" } } } }],
  "activeChannelId": "ch_ops"
}
```

> **팀 구성 자동 업그레이드 (`team < 3`)** — 3.0 의 기본 멤버(캡틴·스카우트·라이터·비주얼·크리틱)
> 또는 중간 5인 구성이 저장된 브라우저는 첫 실행 시 다음을 **자동으로** 처리합니다.
> - 사용자가 손대지 않은 기본 멤버 → 새 8인(클로드 대장 포함)으로 교체. 옛 id 는 새 id 로 이어집니다
>   (`captain→claude`, `scout→gemini`, `writer→keyring`, `visual→muse`, `critic→buoy`).
> - **API 키·설정·대화·산출물·공유 메모·사용량은 그대로 보존** 하고, 대화 안의 `@캡틴` 같은 옛 호칭도
>   새 이름으로 바꿔 이어 줍니다.
> - 사용자가 바꿔 둔 **모델·이름·역할은 유지**합니다(임무가 옛 기본값 그대로면 새 임무로 교체).
> - 직접 추가한 에이전트는 지우지 않고 기본 8명 뒤에 붙입니다. 업그레이드는 한 번만 일어나며(`team` 기록),
>   이후의 에이전트 삭제·이름 변경은 그대로 존중됩니다.
> 2.x 데이터(`settings.apiKey`, `settings.baseUrl`, `agents[].model` 없음)는 **OpenAI 키를 `providers.openai` 로 이관**하고
> 에이전트는 기본 모델을 쓰도록 변환합니다. 이전 버전(`awr.v1`, 방=대화)도 지휘실 채널로 이관됩니다.

---

## 8. 알려진 한계 / 다음 후보

- 브라우저에서 각사 API로 직접 호출하므로 **키가 브라우저에 남습니다.** 실서비스는 프록시 권장.
- Anthropic 브라우저 직접 호출은 조직 설정에 따라 CORS 가 막힐 수 있습니다(그 경우 프록시 Base URL 사용).
- 글자 크기가 16px보다 작은 입력창에서 iOS가 자동 확대되거나, 특정 네트워크에서 CORS로 막히면
  설정의 `Base URL` 을 프록시로 바꿔 우회합니다.
- 스트리밍 중 응답이 끊기면 그때까지 받은 텍스트만 남습니다(재시도 버튼은 아직 없음).
- 아티팩트는 채널당 최근 60개까지만 저장(용량 보호). 필요하면 `store.js`의 `save()` 상한 조정.
- 팀 대화가 길어지면 프롬프트가 잘립니다(최근 18~30개 메시지, 앞부분 절단). 요약 압축은 미구현.
- 파일 업로드·이미지 생성 연동, 음성 입력은 범위 밖입니다.
