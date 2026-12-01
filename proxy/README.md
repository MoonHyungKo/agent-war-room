# 보안 프록시 (선택)

브라우저에 실제 API 키를 두지 않고 쓰기 위한 Cloudflare Worker 입니다.
브라우저에는 **접근 토큰**만 저장되고, Worker 가 토큰을 확인한 뒤 서버에 보관한 실제 키로 바꿔 각사 API 로 전달합니다(스트리밍 그대로).

## 배포 (5분)

```bash
cd proxy
npx wrangler login
npx wrangler secret put ACCESS_TOKEN        # 아무도 추측 못 할 긴 문자열 (예: openssl rand -hex 24)
npx wrangler secret put OPENAI_API_KEY      # 쓰는 프로바이더만 넣으면 됩니다
npx wrangler secret put ANTHROPIC_API_KEY
npx wrangler secret put GEMINI_API_KEY
# wrangler.toml 의 ALLOWED_ORIGINS 에 앱 주소를 넣고(예: https://아이디.github.io)
npx wrangler deploy
```

배포가 끝나면 `https://agent-war-room-proxy.<계정>.workers.dev` 같은 주소가 나옵니다.

## 앱에 연결

설정 → 연결 → **보안 프록시로 한 번에 설정** 에 Worker 주소와 접근 토큰을 넣고 `적용` → `저장`.
세 프로바이더의 Base URL 이 `…/openai`, `…/anthropic`, `…/google` 로, 키 칸이 접근 토큰으로 채워집니다.
`키 보관 → 이 탭에서만` 을 함께 켜면 토큰도 탭을 닫을 때 지워집니다.

## 안전장치

- 허용된 출처(Origin)만, 허용된 API 경로만(채팅·모델 목록) 통과합니다.
- 토큰은 일정 시간 비교, 본문 2MB 제한, 쿼리의 `key=` 제거, 응답 캐시 금지.
- 토큰이 새면 `wrangler secret put ACCESS_TOKEN` 으로 바꾸기만 하면 됩니다(실제 키는 그대로).
