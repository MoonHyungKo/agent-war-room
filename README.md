# Agent War Room — 멀티에이전트 메신저 (MVP)

AI 에이전트 5명(대장 1 + 전문 4)을 한 채팅방에 모아, 대장이 일을 쪼개 지시하고
팀원끼리 `@멘션`으로 피드백하며 **최종 결과물을 자동으로 만들어 작업실에 쌓는** 웹앱입니다.

- 채널(방) 3종: 🏛️ **대회의실**(브레인스토밍) · 🎯 **지휘실**(지휘·배분·검수) · ☕ **라운지**(자유 대화)
- 탭 4종: **회의실**(채팅) · **작업실**(산출물) · **에이전트 현황**(상태·토큰·비용) · **공유 메모**(브리프)
- 하단 원터치 `@멘션` 칩, `@` 자동완성, 실시간 타이핑/워크플로우 스테퍼
- **데모 모드**(키 없이 즉시 체험) + **OpenAI BYOK 실연동**(스트리밍)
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
- VS Code로 폴더를 열고 편집하는 것을 권장합니다. `js/config.js`(에이전트·프리셋), `js/ui.js`(화면),
  `js/engine.js`(진행 순서)만 알면 대부분의 수정이 됩니다.
- 수정 후 반영하려면:

```powershell
git add -A
git commit -m "수정 내용"
git push
```

푸시하고 1~2분 뒤 Pages 주소를 새로고침하면 배포본에도 반영됩니다.

---

## 3. OpenAI 연결 (BYOK)

1. <https://platform.openai.com/api-keys> → **Create new secret key** → `sk-...` 복사
2. 이 앱 우측 상단 **⚙ 설정** → API Key 붙여넣기 → 모델 선택 → **연결 테스트** → **저장**
3. 키를 새로 저장하면 데모 모드가 자동으로 꺼지고, 이후 요청은 브라우저에서
   `https://api.openai.com/v1/chat/completions` 로 직접 나갑니다.

크레딧/결제는 <https://platform.openai.com/settings/organization/billing> 에서 확인합니다.
선불 크레딧 충전과 프로모션 크레딧이 같은 화면에 표시되며, 잔액이 0이면 API가 `429`로 거절됩니다
(앱은 이 경우 파이프라인을 즉시 멈추고 안내를 띄웁니다).

> **키 보관 주의** — 키는 그 브라우저의 `localStorage`에만 저장되고 이 저장소나 서버로 전송되지 않습니다.
> 공용 PC나 공개 배포에서는 키를 브라우저에 두지 말고, 아래 "확장 포인트"의 프록시를 두세요.

비용은 상단 **에이전트 현황** 탭에서 호출 수·입출력 토큰·**추정 비용**으로 볼 수 있습니다
(`js/config.js`의 `PRICING`은 공개 가격표 기반 추정치입니다).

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
   ├─ config.js          # ★ 에이전트 역할/프롬프트, 채널, 프리셋, 모델, 가격표
   ├─ store.js           # localStorage 스키마(awr.v2), 마이그레이션, 사용량/내보내기
   ├─ ui.js              # ★ 렌더러: 탭·채널·메시지·산출물·현황·메모·테마
   ├─ markdown.js        # 의존성 없는 마크다운 렌더러(표·코드·@멘션 하이라이트)
   ├─ openai.js          # Chat Completions 클라이언트(SSE 스트리밍, usage, 에러 매핑)
   ├─ engine.js          # ★ 오케스트레이터: 계획 → 배분 → 실행 → 종합
   └─ demo.js            # 데모 대본 엔진 (같은 이벤트를 흉내)
```

> `tests/`(Playwright 검증 스크립트)와 `screenshots/`는 개발용이라 이 저장소에는 넣지 않았습니다.
> 앱 실행에는 필요 없는 파일입니다.

**책임 경계**

| 모듈 | 책임 | 바꿔도 되는 것 |
|---|---|---|
| `config.js` | 팀 구성·성격·프리셋·가격표 | 거의 모든 제품 성격 |
| `engine.js` | 어떤 순서로 누구를 부를지 | 프롬프트 전략, 새 모델 백엔드 |
| `ui.js` | 화면과 입력 | 디자인·컴포넌트 |
| `store.js` | 저장 방식 | IndexedDB/Supabase 등으로 교체 |
| `app.js` | 위 셋의 배선 | 거의 손댈 일 없음 |

---

## 5. 동작 방식

### 5.1 채널 모드별 파이프라인

| 모드 | 흐름 | 결과물 |
|---|---|---|
| 🎯 `ops` 지휘실 | 캡틴 계획(JSON) → 배분 → 각자 산출 → 크리틱 검수 → 캡틴 종합 | 작업실 아티팩트 생성 |
| 🏛️ `board` 대회의실 | 캡틴 프레임 → 전원이 각자 아이디어(짧게) → 캡틴이 3개로 압축 | 아티팩트 생성 |
| ☕ `lounge` 라운지 | 캡틴(또는 지목된 에이전트)이 3~6줄로 즉답 | 없음 |
| `@all` | 전원이 한마디씩 → 캡틴이 짧게 정리 | 아티팩트 생성 |
| `@에이전트` | 그 에이전트가 먼저 답 → 캡틴이 이어서 계획·진행 | 모드에 따름 |

### 5.2 엔진 ↔ UI 이벤트 계약

`engine.js`와 `demo.js`는 **같은 이벤트**를 emit하고, `app.js`가 이를 상태에 반영합니다.
새 엔진(Anthropic, 로컬 Ollama, 사내 API)을 붙일 때도 이 계약만 지키면 UI는 그대로 동작합니다.

```js
{ type:'status',      text }
{ type:'stage',       id, status:'active'|'done' }        // STAGES 5단계
{ type:'plan',        steps:[{agentId, task}], note, artifactTitle }
{ type:'agent-start', agentId, kind:'plan'|'msg'|'final' }
{ type:'agent-delta', agentId, delta, full }              // 스트리밍 누적 텍스트
{ type:'agent-end',   agentId, kind }
{ type:'usage',       agentId, usage:{in, out} }           // 토큰 사용량
{ type:'error',       message, soft? }
{ type:'end',         reason:'done'|'aborted'|'error' }
```

### 5.3 프롬프트 설계 요점

- 모든 에이전트 프롬프트에 **`▶ 착수: …` 한 줄 → 본문** 규칙을 넣어 "알겠습니다"식 빈 응답을 막습니다.
- `@이름`으로 다음 담당을 호출하게 해 대화가 릴레이처럼 이어집니다.
- **공유 메모**(브리프/규칙)는 모든 시스템 프롬프트 뒤에 붙습니다. 비어 있으면 토큰을 쓰지 않습니다.
- 캡틴의 계획은 `response_format: json_object`로 받아 파싱하고, 실패하면 기본 순서로 폴백합니다.
- 401/403/404/429는 파이프라인을 즉시 중단합니다(같은 실패를 5번 반복하지 않음).

---

## 6. 확장 포인트 (Codex / Claude Code 로 이어가기)

1. **에이전트 추가** — UI의 `+ 추가`로 즉시. 코드로 고정하려면 `js/config.js`의 `DEFAULT_AGENTS`에 객체 추가
   (`stage`는 `STAGES`의 id 중 하나).
2. **새 모델 백엔드** — `js/engine.js`의 `runLive`를 복제해 `runAnthropic()` 등을 만들고
   `app.js`의 엔진 선택부(`useDemo() ? runDemo : runLive`)에 분기 추가. 5.2의 이벤트만 emit하면 됩니다.
3. **서버 프록시** — `js/openai.js`의 `chat()`에서 `baseUrl`만 사내 Worker/Express 주소로 바꾸고,
   키는 서버 환경변수로 옮기세요. 요청/응답 형태(SSE)는 OpenAI 호환을 유지하면 그대로 동작합니다.
4. **저장소 교체** — `js/store.js`의 `load()`/`save()`만 교체. `awr.v2` 스키마는 아래 참고.
5. **산출물 종류 확장** — `app.js`의 `addArtifact()`에서 `kind`를 늘리고(예: `sheet`),
   `ui.js`의 `renderArtifacts()` 카드 배지만 추가하면 됩니다.
6. **PWA 오프라인** — `sw.js`(cache-first)를 추가하고 `app.js`에서 등록. 네트워크가 없을 때
   데모 모드는 완전히 동작합니다.
7. **다국어/브랜딩** — UI 문자열은 `ui.js`/`index.html`에 모여 있습니다. 테마 색은 `styles.css` 상단 변수만 고치면 됩니다.

### localStorage 스키마 (`awr.v2`)

```jsonc
{
  "version": 2,
  "settings": { "apiKey": "", "model": "gpt-4o-mini", "baseUrl": "https://api.openai.com/v1",
                "demo": true, "temperature": 0.8, "speed": 1, "theme": "dark" },
  "agents":   [{ "id": "captain", "name": "캡틴", "emoji": "👑", "role": "Captain",
                 "roleKo": "대장 · 오케스트레이터", "color": "#f5b942", "stage": "plan",
                 "system": "…" }],
  "channels": [{ "id": "ch_ops", "name": "지휘실", "mode": "ops",
                 "messages": [], "plan": [], "stages": {},
                 "artifacts": [{ "id": "art_…", "title": "…", "kind": "doc|code",
                                 "agentId": "captain", "text": "…", "createdAt": 0 }],
                 "memo": { "brief": "", "rules": "" },
                 "usage": { "calls": 0, "in": 0, "out": 0, "byAgent": {} } }],
  "activeChannelId": "ch_ops"
}
```

> 이전 버전(`awr.v1`, 방=대화)은 첫 실행 시 지휘실 모드 채널로 자동 이관됩니다.

---

## 7. 알려진 한계 / 다음 후보

- 브라우저에서 `api.openai.com`으로 직접 호출하므로 **키가 브라우저에 남습니다.** 실서비스는 프록시 권장.
- 글자 크기가 16px보다 작은 입력창에서 iOS가 자동 확대되거나, 특정 네트워크에서 CORS로 막히면
  설정의 `baseUrl`을 프록시로 바꿔 우회합니다.
- 스트리밍 중 응답이 끊기면 그때까지 받은 텍스트만 남습니다(재시도 버튼은 아직 없음).
- 아티팩트는 채널당 최근 60개까지만 저장(용량 보호). 필요하면 `store.js`의 `save()` 상한 조정.
- 팀 대화가 길어지면 프롬프트가 잘립니다(최근 18~30개 메시지, 앞부분 절단). 요약 압축은 미구현.
- 파일 업로드·이미지 생성 연동, 음성 입력은 범위 밖입니다.
