/**
 * tests/verify.cjs — Agent War Room v5 검증 스크립트 (Playwright, 개발용)
 *
 *   python3 -m http.server 8822 &          # 프로젝트 루트에서
 *   node tests/verify.cjs http://localhost:8822/
 *
 * 검증 항목
 *   1. 데모 · 지휘실 파이프라인 완주(계획 → 7명 → 최종), 결과물 카드 통계, 산출물 자동 저장
 *   2. 데모 · 대회의실 병렬 실행(동시에 2개 이상 스트리밍)
 *   3. 실연동(모의 3사) — 요청 형식·헤더, 팀원 간 결과 전달, 최종 종합이 팀원 결과를 실제로 받는지
 *   4. Gemini 사용량 중복 집계 없음 · Anthropic max_tokens
 *   5. 일시 오류(503) 자동 재시도
 *   6. 401 → 즉시 중단 + 오류 알림 + '다시 시도'
 *   7. 라운지 @지목 → 계획 호출 없이 바로 답변
 *   8. 중지 → 중지 표시 · 다시 실행 버튼
 *   9. 3.0 데이터 → 8인 팀 자동 이관(키 보존)
 *  10. 설정에서 이름 변경 → 새로고침 후 유지 / 중복 이름 거부
 *  11. 모바일 레이아웃 가로 넘침 없음 · 설정 모달(390px) 잘림 없음(X·연결 테스트·저장) · 콘솔 오류 0건
 *  12. @ 자동완성
 *  13. 검수 → 수정 라운드(실연동)        14. 대화 기억(요약)       15. 텍스트 첨부
 *  16. 키 '이 탭에서만' 보관              17. 모델 목록 점검        18. 보안 프록시 적용
 *  19. CSP 가 인라인 스크립트 차단        20. 접근성(axe-core) 위반 0건
 */
const { chromium } = require('playwright');

const BASE = process.argv[2] || 'http://localhost:8822/';
let failures = 0;
const ok = (cond, msg) => {
  console.log(`${cond ? '  ✓' : '  ✗'} ${msg}`);
  if (!cond) failures += 1;
};

async function newPage(browser, { viewport = { width: 1440, height: 900 }, init = null, mobile = false } = {}) {
  const ctx = await browser.newContext(mobile ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : { viewport });
  // 폰트 CDN 은 테스트와 무관하므로 차단(오프라인 환경 대비)
  await ctx.route('https://cdn.jsdelivr.net/**', (r) => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  if (init) await ctx.addInitScript(init.fn, init.arg);
  const page = await ctx.newPage();
  page._errors = [];
  page.on('pageerror', (e) => page._errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') page._errors.push(m.text()); });
  return page;
}

async function waitIdle(page, max = 120) {
  for (let i = 0; i < max; i += 1) {
    if (await page.$eval('#stopBtn', (e) => e.hidden)) return true;
    await page.waitForTimeout(250);
  }
  return false;
}

const state = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('awr.v2')));

/* ------------------------------------------------------------------ */
/* 모의 프로바이더                                                      */
/* ------------------------------------------------------------------ */
function sse(lines) { return lines.map((l) => `data: ${typeof l === 'string' ? l : JSON.stringify(l)}\n\n`).join(''); }

async function mockProviders(page, opts = {}) {
  const log = [];
  const count = { openai: 0, anthropic: 0, google: 0 };
  const plan = opts.plan || {
    steps: [
      { agent: 'chatgpt', task: '전략을 세운다' },
      { agent: 'gemini', task: '근거를 조사한다' },
      { agent: 'keyring', task: '카피를 쓴다' },
      { agent: 'buoy', task: '검수한다' },
    ],
    note: '네 단계로 진행합니다',
    artifact: '모의 테스트 결과물',
  };

  await page.route('https://api.openai.com/**', async (route) => {
    const req = route.request();
    if (req.method() === 'GET') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: (opts.openaiModels || ['gpt-6.2-sol']).map((id) => ({ id })) }) });
    }
    const body = JSON.parse(req.postData() || '{}');
    count.openai += 1;
    log.push({ provider: 'openai', url: req.url(), headers: req.headers(), body });
    if (opts.openaiStatus && count.openai <= (opts.openaiFailTimes || 1)) {
      return route.fulfill({ status: opts.openaiStatus, contentType: 'application/json', body: JSON.stringify({ error: { message: 'mock failure' } }) });
    }
    const marker = `[[openai#${count.openai}]]`;
    const isReviewer = JSON.stringify(body.messages || []).includes("품질관리자 '부이'");
    const extra = opts.reviewFix && isReviewer ? '\n\n**수정 요청**: @키링 헤드라인의 비교 표현을 고쳐 주세요.\n\n판정: 수정 후 출고 가능' : '';
    return route.fulfill({
      status: 200, contentType: 'text/event-stream',
      body: sse([
        { choices: [{ delta: { content: `▶ 착수: 테스트 ${marker}${extra}\n\n` } }] },
        { choices: [{ delta: { content: '본문입니다.' }, finish_reason: 'stop' }] },
        { choices: [], usage: { prompt_tokens: 100, completion_tokens: 40 } },
        '[DONE]',
      ]),
    });
  });

  await page.route('https://api.anthropic.com/**', async (route) => {
    const req = route.request();
    const body = JSON.parse(req.postData() || '{}');
    count.anthropic += 1;
    log.push({ provider: 'anthropic', url: req.url(), headers: req.headers(), body });
    if (!body.stream && String(body.system || '').includes('기록 담당')) {
      return route.fulfill({
        status: 200, contentType: 'application/json',
        body: JSON.stringify({ content: [{ type: 'text', text: '- 요약 [[memory]]: 예산 300만원, 타깃 중소 브랜드' }], usage: { input_tokens: 900, output_tokens: 40 }, stop_reason: 'end_turn' }),
      });
    }
    if (!body.stream) {
      return route.fulfill({
        status: 200, contentType: 'application/json',
        body: JSON.stringify({ content: [{ type: 'text', text: JSON.stringify(plan) }], usage: { input_tokens: 50, output_tokens: 30 }, stop_reason: 'end_turn' }),
      });
    }
    const marker = `[[anthropic#${count.anthropic}]]`;
    return route.fulfill({
      status: 200, contentType: 'text/event-stream',
      body: [
        'event: message_start', `data: ${JSON.stringify({ type: 'message_start', message: { usage: { input_tokens: 120, output_tokens: 1 } } })}`, '',
        'event: content_block_start', `data: ${JSON.stringify({ type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '' } })}`, '',
        'event: content_block_delta', `data: ${JSON.stringify({ type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: '' } })}`, '',
        'event: content_block_delta', `data: ${JSON.stringify({ type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: `## 결과 ${marker}\n\n` } })}`, '',
        'event: content_block_delta', `data: ${JSON.stringify({ type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: '내용입니다.' } })}`, '',
        'event: message_delta', `data: ${JSON.stringify({ type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 60 } })}`, '',
        'event: message_stop', `data: ${JSON.stringify({ type: 'message_stop' })}`, '', '',
      ].join('\n'),
    });
  });

  await page.route('https://generativelanguage.googleapis.com/**', async (route) => {
    const req = route.request();
    const body = JSON.parse(req.postData() || '{}');
    count.google += 1;
    log.push({ provider: 'google', url: req.url(), headers: req.headers(), body });
    const marker = `[[google#${count.google}]]`;
    // usageMetadata 는 청크마다 누적값으로 옵니다 — 앱은 마지막 값만 써야 합니다.
    return route.fulfill({
      status: 200, contentType: 'text/event-stream',
      body: sse([
        { candidates: [{ content: { parts: [{ text: `▶ 착수: 조사 ${marker}\n\n` }] } }], usageMetadata: { promptTokenCount: 200, candidatesTokenCount: 10 } },
        { candidates: [{ content: { parts: [{ text: '숨은 생각', thought: true }] } }], usageMetadata: { promptTokenCount: 200, candidatesTokenCount: 20, thoughtsTokenCount: 5 } },
        { candidates: [{ content: { parts: [{ text: '근거입니다.' }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 200, candidatesTokenCount: 30, thoughtsTokenCount: 5 } },
      ]),
    });
  });
  return { log, count };
}

const LIVE_SETTINGS = (theme = 'dark') => ({
  fn: ({ t }) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('awr.v2', JSON.stringify({
      version: 2, team: 3,
      settings: {
        providers: {
          openai: { apiKey: 'sk-test-openai', baseUrl: 'https://api.openai.com/v1' },
          anthropic: { apiKey: 'sk-ant-test', baseUrl: 'https://api.anthropic.com/v1' },
          google: { apiKey: 'AIza-test', baseUrl: 'https://generativelanguage.googleapis.com/v1beta' },
        },
        model: 'gpt-6.2-sol', demo: false, temperature: 0.8, speed: 3, theme: t,
      },
    }));
  },
  arg: { t: theme },
});

const userText = (entry) => {
  if (entry.provider === 'google') return JSON.stringify(entry.body.contents);
  if (entry.provider === 'anthropic') return JSON.stringify(entry.body.messages);
  return JSON.stringify(entry.body.messages);
};

/* ------------------------------------------------------------------ */
(async () => {
  const browser = await chromium.launch();

  /* 1. 데모 · 지휘실 */
  console.log('\n[1] 데모 · 지휘실 파이프라인');
  {
    const page = await newPage(browser, { init: { fn: () => { if (!sessionStorage.getItem('s')) { sessionStorage.setItem('s', '1'); localStorage.setItem('awr.v2', JSON.stringify({ version: 2, team: 3, settings: { demo: true, speed: 3 } })); } }, arg: null } });
    await page.goto(BASE);
    await page.fill('#promptInput', '신제품 런칭 캠페인 기획해줘');
    await page.keyboard.press('Enter');
    ok(await waitIdle(page), '실행이 끝남');
    const agentMsgs = await page.$$eval('.msg.agent', (n) => n.length);
    ok(agentMsgs === 11, `에이전트 말풍선 11개(계획+7명+수정 2+최종) — 실제 ${agentMsgs}`);
    ok((await page.$$eval('.msg.revision', (n) => n.length)) === 2, '검수 후 수정본 2개(키링·베프)');
    ok(await page.$('.result .result-stats') !== null, '최종 결과물 카드에 실행 통계 표시');
    const s = await state(page);
    const ch = s.channels.find((c) => c.id === 'ch_ops');
    ok(ch.artifacts.length === 1, '산출물 1개 자동 저장');
    ok(ch.lastRun?.status === 'done' && ch.lastRun.calls === 11, `lastRun 기록(done, 호출 11) — ${ch.lastRun?.status}/${ch.lastRun?.calls}`);
    ok((await page.$$eval('.pi.done', (n) => n.length)) === 9, '실행 현황 배분 9개(수정 2 포함) 모두 완료');
    ok(page._errors.length === 0, `콘솔 오류 0건 ${page._errors.join(' | ')}`);
    await page.context().close();
  }

  /* 2. 데모 · 대회의실 병렬 */
  console.log('\n[2] 데모 · 대회의실 병렬 실행');
  {
    const page = await newPage(browser);
    await page.goto(BASE);
    await page.click('[data-ch="ch_board"]');
    await page.fill('#promptInput', '연말 캠페인 아이디어');
    await page.keyboard.press('Enter');
    let maxConcurrent = 0;
    for (let i = 0; i < 40; i += 1) {
      maxConcurrent = Math.max(maxConcurrent, await page.$$eval('.msg.agent.streaming', (n) => n.length));
      await page.waitForTimeout(150);
    }
    ok(maxConcurrent >= 2, `동시에 스트리밍된 말풍선 최대 ${maxConcurrent}개`);
    ok(await waitIdle(page), '실행이 끝남');
    ok(page._errors.length === 0, '콘솔 오류 0건');
    await page.context().close();
  }

  /* 3·4. 실연동(모의) */
  console.log('\n[3] 실연동(모의 3사) · 팀원 간 결과 전달 · 최종 종합');
  {
    const page = await newPage(browser, { init: LIVE_SETTINGS() });
    const { log } = await mockProviders(page);
    await page.goto(BASE);
    await page.fill('#promptInput', '랜딩 카피 만들어줘');
    await page.keyboard.press('Enter');
    ok(await waitIdle(page), '실행이 끝남');

    const plan = log.find((l) => l.provider === 'anthropic' && !l.body.stream);
    ok(!!plan && plan.body.model === 'claude-opus-5-5', '대장 계획은 claude-opus-5-5 비스트리밍 JSON 호출');
    ok(plan.headers['anthropic-dangerous-direct-browser-access'] === 'true' && plan.headers['x-api-key'] === 'sk-ant-test', 'Anthropic 브라우저 직접 호출 헤더');
    ok(!('temperature' in plan.body), 'Claude 5 계열에 temperature 미전송');

    const chatgpt = log.find((l) => l.provider === 'openai');
    ok(chatgpt.headers.authorization === 'Bearer sk-test-openai' && chatgpt.body.stream_options?.include_usage, 'OpenAI Bearer + include_usage');

    const gem = log.find((l) => l.provider === 'google');
    ok(gem.headers['x-goog-api-key'] === 'AIza-test' && !/key=/.test(gem.url), 'Gemini 키는 헤더로(URL 에 키 없음)');
    ok(userText(gem).includes('[[openai#1]]'), '두 번째 팀원(제미나이)이 첫 팀원(챗지피티) 결과를 받음');

    const streams = log.filter((l) => l.provider === 'anthropic' && l.body.stream);
    const keyring = streams[0];
    ok(keyring.body.model === 'claude-sonnet-5-5' && keyring.body.max_tokens === 16000, `키링 claude-sonnet-5-5 · max_tokens 16000 — ${keyring.body.max_tokens}`);
    ok(userText(keyring).includes('[[openai#1]]') && userText(keyring).includes('[[google#1]]'), '세 번째 팀원이 앞의 두 결과를 모두 받음');

    const final = streams[streams.length - 1];
    const ft = userText(final);
    ok(final.body.model === 'claude-opus-5-5', '최종 종합은 대장 모델로');
    ok(['[[openai#1]]', '[[google#1]]', '[[anthropic#2]]', '[[openai#2]]'].every((m) => ft.includes(m)),
      '★ 최종 종합 요청에 이번 작업의 팀원 결과 4개가 모두 포함됨');
    ok(!ft.includes('숨은 생각'), 'Gemini thought 파트는 제외');

    const s = await state(page);
    const ch = s.channels.find((c) => c.id === 'ch_ops');
    const g = ch.usage.byAgent.gemini;
    ok(g && g.calls === 1 && g.in === 200 && g.out === 35, `Gemini 사용량 1회·누적 중복 없음(in 200 / out 30+5) — ${JSON.stringify(g)}`);
    const fin = ch.messages.find((m) => m.kind === 'final');
    ok(fin && fin.text.includes('[[anthropic#') && !fin.text.includes('thinking'), '최종 말풍선에 text_delta 만 반영');
    ok(ch.artifacts[0]?.title === '모의 테스트 결과물', '계획의 artifact 제목으로 산출물 저장');
    ok(page._errors.length === 0, `콘솔 오류 0건 ${page._errors.join(' | ')}`);
    await page.context().close();
  }

  /* 5. 재시도 */
  console.log('\n[5] 일시 오류(503) 자동 재시도');
  {
    const page = await newPage(browser, { init: LIVE_SETTINGS() });
    const { count } = await mockProviders(page, { openaiStatus: 503, openaiFailTimes: 1 });
    await page.goto(BASE);
    await page.fill('#promptInput', '테스트');
    await page.keyboard.press('Enter');
    ok(await waitIdle(page), '실행이 끝남');
    const s = await state(page);
    const ch = s.channels.find((c) => c.id === 'ch_ops');
    ok(ch.lastRun.status === 'done', `503 후 재시도로 완주 — ${ch.lastRun.status}`);
    ok(count.openai === 3, `OpenAI 요청 3회(실패 1 + 성공 2) — ${count.openai}`);
    await page.context().close();
  }

  /* 6. 401 */
  console.log('\n[6] 401 → 즉시 중단');
  {
    const page = await newPage(browser, { init: LIVE_SETTINGS() });
    const { count } = await mockProviders(page, { openaiStatus: 401, openaiFailTimes: 99 });
    await page.goto(BASE);
    await page.fill('#promptInput', '테스트');
    await page.keyboard.press('Enter');
    ok(await waitIdle(page), '실행이 끝남');
    const s = await state(page);
    const ch = s.channels.find((c) => c.id === 'ch_ops');
    ok(ch.lastRun.status === 'error', '실행 상태 error');
    ok(count.openai === 1, `401 은 재시도하지 않고 파이프라인 중단 — OpenAI ${count.openai}회`);
    ok(count.google === 0, '다음 팀원 호출 없음');
    ok(await page.$('.notice.warn [data-act="settings"], .notice.error [data-act="settings"]') !== null, "오류 알림에 '설정 열기' 버튼");
    ok(await page.$('.notice [data-act="rerun"]') !== null, "오류 알림에 '다시 시도' 버튼");
    await page.context().close();
  }

  /* 7. 라운지 @지목 */
  console.log('\n[7] 라운지 @지목 → 계획 호출 없이 바로 답변');
  {
    const page = await newPage(browser, { init: LIVE_SETTINGS() });
    const { log } = await mockProviders(page);
    await page.goto(BASE);
    await page.click('[data-ch="ch_lounge"]');
    await page.fill('#promptInput', '@제미나이 요즘 숏폼 트렌드?');
    await page.keyboard.press('Enter');
    ok(await waitIdle(page), '실행이 끝남');
    ok(log.length === 1 && log[0].provider === 'google', `호출 1회(제미나이만) — ${log.map((l) => l.provider).join(',')}`);
    await page.context().close();
  }

  /* 8. 중지 */
  console.log('\n[8] 중지');
  {
    const page = await newPage(browser);
    await page.goto(BASE);
    await page.fill('#promptInput', '긴 작업');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(2500);
    await page.click('#stopBtn');
    ok(await waitIdle(page, 20), '중지 후 대기 상태');
    const s = await state(page);
    const ch = s.channels.find((c) => c.id === 'ch_ops');
    ok(ch.lastRun.status === 'aborted', 'lastRun aborted');
    ok(ch.messages.some((m) => m.interrupted), '말하던 말풍선에 중지 표시');
    ok(await page.$('.notice [data-act="rerun"]') !== null, '다시 실행 버튼');
    await page.context().close();
  }

  /* 9. 3.0 데이터 이관 */
  console.log('\n[9] 3.0 데이터 → 8인 팀 이관');
  {
    const legacy = {
      version: 2,
      settings: { apiKey: 'sk-legacy', demo: true },
      agents: [
        { id: 'captain', name: '캡틴', roleKo: '대장 · 오케스트레이터', model: 'gpt-6.2-sol' },
        { id: 'scout', name: '스카우트', roleKo: '리서치 · 전략', model: 'gemini-4-hydrogen' },
        { id: 'writer', name: '라이터', roleKo: '카피 · 문서', model: 'claude-sonnet-5-5' },
      ],
      channels: [{ id: 'ch_ops', name: '지휘실', mode: 'ops', messages: [{ id: 'm1', role: 'agent', agentId: 'captain', text: '@라이터 부탁해요' }] }],
      activeChannelId: 'ch_ops',
    };
    const page = await newPage(browser, { init: { fn: (d) => { if (!sessionStorage.getItem('s')) { sessionStorage.setItem('s', '1'); localStorage.setItem('awr.v2', JSON.stringify(d)); } }, arg: legacy } });
    await page.goto(BASE);
    await page.waitForTimeout(300);
    const names = await page.$$eval('.tm-name > span:first-child', (n) => n.map((x) => x.textContent));
    ok(names.length === 8 && names[0] === '클로드', `8인 팀으로 이관 — ${names.join(',')}`);
    await page.evaluate(() => document.querySelector('#settingsBtn').click());
    ok((await page.inputValue('#key_openai')) === 'sk-legacy', '2.x 키 → OpenAI 키 이관');
    await page.keyboard.press('Escape');
    const txt = await page.$eval('.thread', (n) => n.textContent);
    ok(txt.includes('@키링'), "대화 속 '@라이터' → '@키링'");
    await page.context().close();
  }

  /* 10. 설정 편집 유지 */
  console.log('\n[10] 설정 편집 유지 · 중복 이름 거부');
  {
    const page = await newPage(browser);
    await page.goto(BASE);
    await page.click('#settingsBtn');
    await page.click('[data-stab="team"]');
    await page.fill('[data-agent-row="buoy"] [data-field="name"]', '키링');
    await page.click('#saveSettingsBtn');
    ok(!(await page.$eval('#settingsModal', (m) => m.hidden)), '중복 이름이면 저장되지 않음');
    await page.fill('[data-agent-row="buoy"] [data-field="name"]', '가디언');
    await page.click('[data-agent-row="buoy"] .sa-mission summary');
    await page.fill('[data-agent-row="buoy"] [data-field="system"]', '새 임무 테스트');
    await page.click('#saveSettingsBtn');
    await page.reload();
    await page.waitForTimeout(300);
    const s = await state(page);
    const b = s.agents.find((a) => a.id === 'buoy');
    ok(b.name === '가디언' && b.system === '새 임무 테스트', '이름·임무가 새로고침 후 유지');
    await page.context().close();
  }

  /* 12. @ 자동완성 (지연 blur 타이머 회귀 방지) */
  console.log('\n[12] @ 자동완성');
  {
    const page = await newPage(browser);
    await page.goto(BASE);
    await page.click('#themeBtn');
    await page.click('#promptInput');
    await page.keyboard.type('@');
    await page.waitForTimeout(300);
    ok(!(await page.$eval('#mentionMenu', (m) => m.hidden)), '다른 버튼을 누른 직후에도 @ 메뉴가 유지됨');
    await page.keyboard.type('키');
    await page.keyboard.press('Enter');
    ok((await page.inputValue('#promptInput')) === '@키링 ', 'Enter 로 @키링 삽입');
    await page.context().close();
  }

  /* 13. 검수 → 수정 라운드(실연동) */
  console.log('\n[13] 검수 → 수정 라운드(실연동)');
  {
    const page = await newPage(browser, { init: LIVE_SETTINGS() });
    const { log } = await mockProviders(page, { reviewFix: true });
    await page.goto(BASE);
    await page.fill('#promptInput', '랜딩 카피 만들어줘');
    await page.keyboard.press('Enter');
    ok(await waitIdle(page), '실행이 끝남');
    const keyringCalls = log.filter((l) => l.provider === 'anthropic' && l.body.stream && l.body.model === 'claude-sonnet-5-5');
    ok(keyringCalls.length === 2, `키링이 수정본을 위해 한 번 더 호출됨 — ${keyringCalls.length}회`);
    ok(userText(keyringCalls[1]).includes('수정 요청'), '수정 요청(검수 결과)이 수정 호출에 전달됨');
    const streams = log.filter((l) => l.provider === 'anthropic' && l.body.stream);
    ok(userText(streams[streams.length - 1]).includes('(수정본)'), '최종 종합이 수정본을 받음');
    ok((await page.$$eval('.msg.revision', (n) => n.length)) === 1, '수정본 말풍선 1개');
    ok((await page.$$eval('.pi.rev', (n) => n.length)) === 1, '실행 현황에 수정 항목');
    await page.context().close();
  }

  /* 14. 대화 기억 */
  console.log('\n[14] 대화 기억(요약)');
  {
    const longHistory = Array.from({ length: 20 }, (_, i) => ({ id: `h${i}`, role: i % 2 ? 'agent' : 'user', agentId: 'gemini', text: `과거 대화 ${i} `.repeat(120), ts: 1 }));
    const init = {
      fn: (msgs) => {
        if (sessionStorage.getItem('seeded')) return;
        sessionStorage.setItem('seeded', '1');
        localStorage.setItem('awr.v2', JSON.stringify({
          version: 2, team: 3, activeChannelId: 'ch_lounge',
          settings: { providers: { anthropic: { apiKey: 'sk-ant-test' } }, model: 'claude-sonnet-5-5', demo: false, speed: 3 },
          channels: [{ id: 'ch_lounge', name: '라운지', mode: 'lounge', messages: msgs }],
        }));
      },
      arg: longHistory,
    };
    const page = await newPage(browser, { init });
    const { log } = await mockProviders(page);
    await page.goto(BASE);
    await page.fill('#promptInput', '지금까지 정리해줘');
    await page.keyboard.press('Enter');
    ok(await waitIdle(page), '실행이 끝남');
    const summary = log.filter((l) => l.provider === 'anthropic' && String(l.body.system || '').includes('기록 담당'));
    ok(summary.length === 1, `요약 호출 1회 — ${summary.length}`);
    ok(!!summary[0] && userText(summary[0]).includes("과거 대화 0"), '오래된 대화가 요약 입력에 들어감');
    const answer = log.filter((l) => l.provider === 'anthropic' && l.body.stream).pop();
    ok(userText(answer).includes('[[memory]]'), '이후 답변 맥락에 팀 기억 포함');
    const s = await state(page);
    const ch = s.channels.find((c) => c.id === 'ch_lounge');
    ok(ch.memory?.text?.includes('[[memory]]') && ch.memory.uptoId === 'h7', `기억 저장(uptoId h7) — ${ch.memory?.uptoId}`);
    await page.click('[data-tab="memo"]');
    ok((await page.textContent('#memoryBody')).includes('[[memory]]'), '브리프 보기에 팀 기억 표시');
    await page.context().close();
  }

  /* 15. 첨부 */
  console.log('\n[15] 텍스트 첨부');
  {
    const page = await newPage(browser, { init: LIVE_SETTINGS() });
    const { log } = await mockProviders(page);
    await page.goto(BASE);
    await page.setInputFiles('#attachFile', { name: 'brief.md', mimeType: 'text/markdown', buffer: Buffer.from('ATTACH_MARKER_42 예산 300만원') });
    // 파일 읽기는 비동기이므로 칩이 그려질 때까지 기다립니다.
    ok(await page.waitForSelector('#attachRow .file-chip', { timeout: 3000 }).then(() => true).catch(() => false), '첨부 칩 표시');
    await page.setInputFiles('#attachFile', { name: 'logo.png', mimeType: 'image/png', buffer: Buffer.from([1, 2, 3]) });
    await page.waitForSelector('.toast.err', { timeout: 3000 }).catch(() => {});
    ok((await page.$$eval('#attachRow .file-chip', (n) => n.length)) === 1, '텍스트가 아닌 파일은 거부');
    await page.fill('#promptInput', '첨부 브리프로 기획해줘');
    await page.keyboard.press('Enter');
    ok(await waitIdle(page), '실행이 끝남');
    const first = log.find((l) => l.provider === 'openai');
    ok(userText(first).includes('ATTACH_MARKER_42'), '첨부 내용이 팀원 요청에 전달됨');
    ok(!(await page.evaluate(() => localStorage.getItem('awr.v2'))).includes('ATTACH_MARKER_42'), '첨부 원문은 저장소에 남지 않음');
    ok(await page.isVisible('.msg.user .file-chip'), '내 메시지에 첨부 칩');
    await page.context().close();
  }

  /* 16. 세션 키 보관 */
  console.log("\n[16] 키 '이 탭에서만' 보관");
  {
    const page = await newPage(browser);
    await page.goto(BASE);
    await page.click('#settingsBtn');
    await page.fill('#key_anthropic', 'sk-ant-SESSION-ONLY');
    await page.click('[data-keystore="session"]');
    await page.click('#saveSettingsBtn');
    const raw = await page.evaluate(() => localStorage.getItem('awr.v2'));
    ok(!raw.includes('sk-ant-SESSION-ONLY'), 'localStorage 에 키 없음');
    ok((await page.evaluate(() => sessionStorage.getItem('awr.keys'))).includes('sk-ant-SESSION-ONLY'), 'sessionStorage 에만 보관');
    await page.reload();
    await page.click('#settingsBtn');
    ok((await page.inputValue('#key_anthropic')) === 'sk-ant-SESSION-ONLY', '같은 탭 새로고침 후 키 유지');
    await page.context().close();
  }

  /* 17. 모델 목록 점검 */
  console.log('\n[17] 모델 목록 점검');
  {
    const page = await newPage(browser, { init: LIVE_SETTINGS() });
    await mockProviders(page, { openaiModels: ['gpt-6.2-sol', 'gpt-6-luna'] });
    await page.goto(BASE);
    await page.click('#settingsBtn');
    await page.click('[data-test="openai"]');
    await page.waitForFunction(() => /연결 성공/.test(document.getElementById('test_openai').textContent));
    ok(/gpt-6\.2-astra/.test(await page.textContent('#test_openai')), '배정된 gpt-6.2-astra 가 목록에 없다고 표시');
    await page.click('[data-close="settingsModal"]');
    await page.fill('#promptInput', '테스트');
    await page.keyboard.press('Enter');
    await waitIdle(page);
    ok((await page.textContent('.thread')).includes('연결 테스트 목록에 없는 모델'), '실행 전 경고 알림');
    await page.context().close();
  }

  /* 18. 프록시 */
  console.log('\n[18] 보안 프록시 적용');
  {
    const page = await newPage(browser);
    await page.goto(BASE);
    await page.click('#settingsBtn');
    await page.click('.proxy-card summary');
    await page.fill('#proxyUrl', 'https://my-proxy.workers.dev/');
    await page.fill('#proxyToken', 'tok-xyz');
    await page.click('#proxyApply');
    ok((await page.inputValue('#base_anthropic')) === 'https://my-proxy.workers.dev/anthropic' && (await page.inputValue('#key_google')) === 'tok-xyz', 'Base URL·토큰이 3사에 채워짐');
    await page.context().close();
  }

  /* 19. CSP */
  console.log('\n[19] CSP');
  {
    const page = await newPage(browser);
    await page.goto(BASE);
    const blocked = await page.evaluate(() => new Promise((resolve) => {
      window.__pwned = false;
      document.addEventListener('securitypolicyviolation', () => resolve(true), { once: true });
      const sc = document.createElement('script');
      sc.textContent = 'window.__pwned = true';
      document.body.appendChild(sc);
      setTimeout(() => resolve(window.__pwned === false), 300);
    }));
    ok(blocked && !(await page.evaluate(() => window.__pwned)), '주입된 인라인 스크립트가 실행되지 않음');
    await page.context().close();
  }

  /* 20. 접근성 */
  console.log('\n[20] 접근성 (axe-core)');
  {
    let axePath = null;
    try { axePath = require.resolve('axe-core/axe.min.js'); } catch { /* 선택 의존성 */ }
    if (!axePath) {
      console.log('  - axe-core 가 없어 건너뜁니다 (npm i -D axe-core)');
    } else {
      for (const theme of ['dark', 'light']) {
        const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, bypassCSP: true });
        await ctx.route('https://cdn.jsdelivr.net/**', (r) => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
        await ctx.addInitScript((t) => { if (!sessionStorage.getItem('s')) { sessionStorage.setItem('s', '1'); localStorage.setItem('awr.v2', JSON.stringify({ version: 2, team: 3, settings: { demo: true, speed: 3, theme: t } })); } }, theme);
        const page = await ctx.newPage();
        await page.goto(BASE);
        await page.fill('#promptInput', '런칭 캠페인');
        await page.keyboard.press('Enter');
        await waitIdle(page);
        const states = [['대화', null], ['산출물', 'workroom'], ['팀 현황', 'agents'], ['브리프', 'memo']];
        for (const [label, tab] of states) {
          if (tab) await page.click(`[data-tab="${tab}"]`);
          // 사라지는 중인 토스트(반투명)는 순간적으로 대비가 낮게 측정되므로 끝날 때까지 기다립니다.
          await page.waitForFunction(() => !document.querySelector('.toast'), null, { timeout: 5000 }).catch(() => {});
          await page.addScriptTag({ path: axePath });
          const v = await page.evaluate(async () => (await window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa', 'best-practice'] }))
            .violations.map((x) => `${x.id}@${x.nodes.slice(0, 2).map((n) => n.target.join(' ')).join('|')}`));
          ok(v.length === 0, `${theme} · ${label} 위반 0건 ${v.join(',')}`);
        }
        await ctx.close();
      }
    }
  }

  /* 11. 모바일 */
  console.log('\n[11] 모바일 레이아웃');
  {
    const page = await newPage(browser, { mobile: true });
    await page.goto(BASE);
    await page.fill('#promptInput', '랜딩 카피');
    await page.click('#sendBtn');
    await waitIdle(page);
    for (const tab of ['chat', 'workroom', 'agents', 'memo']) {
      await page.click(`[data-tab="${tab}"]`);
      await page.waitForTimeout(150);
      const over = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
      ok(!over, `${tab} 가로 넘침 없음`);
    }

    // v5.0 회귀: 390px 에서 설정 모달이 오른쪽으로 잘리면 닫기 X · 연결 테스트 · 저장을 누를 수 없다.
    await page.click('#menuBtn');
    await page.waitForTimeout(200);
    await page.click('#settingsBtn');
    await page.waitForTimeout(400);
    const box = await page.evaluate(() => {
      const vw = window.innerWidth;
      const rect = (el) => { const b = el.getBoundingClientRect(); return { left: b.left, right: b.right, width: b.width, top: b.top, bottom: b.bottom, height: b.height }; };
      const modal = document.querySelector('#settingsModal');
      const card = modal.querySelector('.modal-card');
      const tabs = modal.querySelector('.modal-tabs');
      const body = modal.querySelector('.modal-body');
      const close = modal.querySelector('.modal-head .icon-btn');
      const save = document.querySelector('#saveSettingsBtn');
      const tests = [...modal.querySelectorAll('.prov-row button[data-test]')];
      const outside = (r) => r.left < -0.5 || r.right > vw + 0.5 || r.width === 0;
      return {
        vw,
        card: rect(card),
        tabs: rect(tabs),
        bodyTop: body.getBoundingClientRect().top,
        modalOpen: !modal.hidden,
        close: rect(close),
        save: rect(save),
        testCount: tests.length,
        testRects: tests.map(rect),
        testLabels: tests.map((b) => b.textContent.trim()),
        outside: outside(rect(close)) || outside(rect(save)) || tests.some((b) => outside(rect(b))),
        cardOver: card.getBoundingClientRect().right > vw + 0.5,
        docOver: document.documentElement.scrollWidth > vw + 1,
      };
    });
    ok(box.modalOpen, '설정 모달 열림');
    ok(box.vw === 390, `모바일 뷰포트 390px (${box.vw})`);
    ok(!box.cardOver, `설정 모달 카드가 화면 안 (card ${Math.round(box.card.left)}~${Math.round(box.card.right)} / vw ${box.vw})`);
    ok(box.close.right <= box.vw + 0.5 && box.close.left >= -0.5, `닫기 X 화면 안 (${Math.round(box.close.left)}~${Math.round(box.close.right)})`);
    ok(box.save.right <= box.vw + 0.5 && box.save.left >= -0.5, `저장 버튼 화면 안 (${Math.round(box.save.left)}~${Math.round(box.save.right)})`);
    ok(box.testCount >= 3, `연결 테스트 버튼 ${box.testCount}개`);
    ok(box.testRects.every((r) => r.right <= box.vw + 0.5 && r.left >= -0.5), `연결 테스트 버튼 모두 화면 안 (${box.testRects.map((r) => `${Math.round(r.left)}~${Math.round(r.right)}`).join(', ')})`);
    ok(!box.outside, '설정 모달 컨트롤 잘림 없음');
    ok(!box.docOver, '설정 모달 가로 넘침 없음');
    // 탭 바가 세로로 밀려 본문과 겹치지 않는지(높이 40px 유지 · 본문은 탭 아래에서 시작)
    ok(box.tabs.height >= 38, `설정 탭 바 높이 유지 (${Math.round(box.tabs.height)}px)`);
    ok(box.bodyTop >= box.tabs.bottom - 0.5, `본문이 탭 아래에서 시작 (body ${Math.round(box.bodyTop)} / tab ${Math.round(box.tabs.bottom)})`);
    await page.click('#settingsModal .modal-head .icon-btn');
    await page.waitForTimeout(250);

    ok(page._errors.length === 0, '콘솔 오류 0건');
    await page.context().close();
  }

  await browser.close();
  console.log(failures ? `\n✗ 실패 ${failures}건` : '\n✓ 전체 통과');
  process.exit(failures ? 1 : 0);
})();
