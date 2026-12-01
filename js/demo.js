/**
 * demo.js — API 키 없이 체험하는 시뮬레이션 엔진.
 *
 * engine.js 와 같은 이벤트를 내보내므로 UI는 둘을 구분하지 않습니다.
 * 채널 모드(ops / board / lounge / @all)에 맞는 대본을 고릅니다.
 * 에이전트별로 배정된 실제 모델 ID(agent.model)를 그대로 이벤트에 실어 보냅니다.
 *
 * 대장(LEAD)은 id 'claude' 인 에이전트입니다(옛 id 'captain' 호환).
 * 대본은 **id 로** 고르고 호칭은 **에이전트 이름으로** 찍기 때문에,
 * 사용자가 이름을 바꿔도 대화가 자연스럽게 이어집니다.
 * 대본을 바꾸고 싶으면 이 파일만 수정하세요.
 */

import { isLeadId, leadOf, josa } from './config.js';
import { reviewTargets } from './engine.js';

const sleep = (ms, signal) =>
  new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(abortError());
    const t = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => { clearTimeout(t); reject(abortError()); }, { once: true });
  });

const abortError = () => Object.assign(new Error('aborted'), { name: 'AbortError' });
const clip = (s, n) => (String(s).trim().length > n ? `${String(s).trim().slice(0, n)}…` : String(s).trim());

async function typeOut(text, { signal, speed = 1, onDelta }) {
  const step = Math.max(6, Math.round(22 / Math.max(0.4, speed)));
  const size = 3;
  for (let i = 0; i < text.length; i += size) {
    if (signal?.aborted) throw abortError();
    const chunk = text.slice(i, i + size);
    onDelta(chunk, text.slice(0, i + size));
    await sleep(step, signal);
  }
}

/** 데모에서 토큰 사용량을 흉내냅니다(상태 탭 확인용). */
function fakeUsage(promptText, outText) {
  return { in: Math.round((String(promptText).length + 640) / 3.6), out: Math.round(String(outText).length / 3.2) };
}

/** 에이전트에 배정된 모델 ID (없으면 기본 모델) */
const modelOf = (agents, settings, id) =>
  agents.find((a) => a.id === id)?.model || settings.model || 'gpt-6.2-sol';

/* ------------------------------------------------------------------ */
/* 대본: 지휘실 (ops)                                                  */
/* ------------------------------------------------------------------ */
const OPS_ORDER = ['chatgpt', 'gemini', 'luna', 'muse', 'keyring', 'beff', 'buoy'];

const OPS_TASKS = {
  chatgpt: '전략 프레임 — 무엇을 하고 무엇을 버릴지',
  gemini: '타깃·경쟁 구도·채널 트렌드 조사',
  luna: '근거 구조화 — 기획 뼈대와 성공 지표',
  muse: '비주얼 컨셉 3안 + 이미지 프롬프트',
  keyring: '채널별 카피 세트',
  beff: '실행 일정·담당·체크리스트',
  buoy: '논리·톤·실행 가능성 검수',
};

function opsBlocks({ agents }) {
  const name = (id) => agents.find((a) => a.id === id)?.name || id;
  const has = (id) => agents.some((a) => a.id === id);
  const nextOf = (id, fallback) => name(has(id) ? id : fallback);

  const blocks = {};

  blocks.chatgpt = [
    '▶ 착수: 예산 300만원·4주 조건에서 이기는 한 수만 고릅니다.',
    '',
    '- **버릴 것**: 전 채널 동시 오픈. 4주에 5채널은 품질이 먼저 무너집니다.',
    '- **잡을 것**: “촬영 없이 3일” 속도. 중소 브랜드가 실제로 돈을 내는 이유입니다.',
    '',
    '| 안 | 내용 | 이기면 | 지면 |',
    '|---|---|---|---|',
    '| A | 릴스 단독 12편 | 도달 최대 | 저장률 의존 |',
    '| B | 릴스 + 랜딩 전환 | 문의까지 연결 | 제작 부담 |',
    '',
    '**추천: B.** 도달만 남기면 다음 달 매출이 없습니다. 첫 2주는 릴스, 뒤 2주는 랜딩 전환에 씁니다.',
    '',
    `→ @${nextOf('gemini', 'luna')}, 이 가정이 맞는지 시장 근거부터 확인해 주세요.`,
  ].join('\n');

  blocks.gemini = [
    '▶ 착수: 타깃의 실제 구매 기준과 경쟁 가격대를 확인했습니다.',
    '',
    '- **구매 기준**: 중소 브랜드 마케터는 “AI라서 싸다”보다 **납기·수정 횟수·톤 일치**를 먼저 봅니다.',
    '- **경쟁 구도**: 상위 툴은 크레딧 과금이 복잡하고, 국내 대행사는 건당 30~80만원대. **월 20~40만원 구간이 비어 있습니다.** (추정: 공개 가격표 기준)',
    '- **채널**: 릴스가 유입 1위, 스레드는 실무자 반응, 블로그는 검색 자산.',
    '- **메시지**: “AI로 그렸다”보다 “브랜드 톤에 맞게 나왔다”가 전환에 유리합니다.',
    '',
    `→ @${nextOf('luna', 'chatgpt')}, 이 근거로 기획 뼈대와 지표를 세워주세요.`,
  ].join('\n');

  blocks.luna = [
    '▶ 착수: 근거를 하나의 기획 구조로 묶었습니다.',
    '',
    '- **문제**: 브랜드는 촬영 예산은 없지만 “싼 티”는 견디지 못합니다.',
    '- **가설**: 같은 컨셉을 3일 안에 3컷 먼저 보여주면, 계약 전환율이 견적서보다 높다.',
    '- **검증**: 릴스 3편 → 무료 3컷 신청 폼 → 7일 내 상담 전환.',
    '',
    '| 지표 | 목표(4주) | 측정 |',
    '|---|---|---|',
    '| 신청 | 40건 | 폼 제출 |',
    '| 상담 전환 | 25% | 10건 |',
    '| 저장률 | 3% 이상 | 릴스 인사이트 |',
    '',
    `→ @${nextOf('muse', 'keyring')}, “싼 티 안 나는” 기준을 비주얼로 고정해 주세요.`,
  ].join('\n');

  blocks.muse = [
    '▶ 착수: 담백한 톤 기준으로 컨셉 3안을 잡았습니다.',
    '',
    '1. **Quiet Studio** — 자연광, 필름 그레인, 넉넉한 여백. 신뢰 우선. 메인 권장.',
    '2. **Neon Craft** — 어두운 배경 + 단일 컬러 조명. 릴스 커버에서 시선을 잡습니다.',
    '3. **Paper Bloom** — 종이 질감·콜라주. 저예산 시즌 캠페인용.',
    '',
    '제작 난이도는 1안이 가장 낮습니다(컷당 20~30분, 12컷이면 반나절).',
    '',
    '```text',
    'editorial product photograph, single ceramic cup on warm concrete,',
    'soft window light from the left, 85mm lens, f/2.0, subtle film grain,',
    'muted beige palette, generous negative space on the right, no text',
    '```',
    '',
    `@${nextOf('keyring', 'buoy')}, 헤드라인은 이 담백한 톤에 맞춰주세요.`,
  ].join('\n');

  blocks.keyring = [
    '▶ 착수: 조사와 컨셉을 카피로 옮겼습니다.',
    '',
    '**헤드라인 3안**',
    '1. 브랜드 톤 그대로, 이미지는 3일 안에.',
    '2. AI가 아니라 아트디렉터가 만든 것처럼.',
    '3. 촬영 없이 완성하는 시즌 캠페인 12컷.',
    '',
    '**서브 카피**',
    '> 콘셉트만 주시면, 촬영 없이 시즌 캠페인을 완성합니다.',
    '',
    '**채널별 한 줄**',
    '- 릴스: “촬영 없이, 캠페인 12컷.”',
    '- 스레드: “AI 티 안 나는 이미지, 만드는 순서 정리했습니다.”',
    '- 랜딩 CTA: “3컷 무료로 테스트해보기”',
    '',
    `@${nextOf('beff', 'buoy')}, 이 카피를 4주 일정에 얹어주세요.`,
  ].join('\n');

  blocks.beff = [
    '▶ 착수: 4주 일정과 담당을 체크리스트로 고정했습니다.',
    '',
    '- [ ] **1주** — 12컷 제작(뮤즈) · 랜딩 히어로 교체(키링) · 신청 폼 연결',
    '- [ ] **2주** — 릴스 3편 업로드 · 저장률 측정 · 헤드라인 A/B',
    '- [ ] **3주** — 무료 3컷 발송(반나절 소요) · 상담 스크립트 준비',
    '- [ ] **4주** — 전환 10건 목표 점검 · 잘 된 컷만 남겨 다음 달 템플릿화',
    '',
    '필요한 것: 랜딩 폼 1개, 제작 크레딧 12컷분, 주 1회 30분 리뷰.',
    '리스크: 3주차 발송이 밀리면 전환 측정이 불가능합니다. 여기가 유일한 병목입니다.',
    '',
    `@${nextOf('buoy', 'claude')}, 이 일정으로 실제 돌아가는지 봐주세요.`,
  ].join('\n');

  blocks.buoy = [
    '▶ 착수: 카피·컨셉·일정을 리스크 기준으로 검수했습니다.',
    '',
    '**좋은 점**: 타깃의 실제 구매 기준(납기·수정)을 첫 줄에 세운 점.',
    '',
    '**문제**',
    '1. “대행사 견적의 1/3” 같은 비교는 근거 없이 쓰면 표시광고 리스크가 있습니다. → 비교표를 붙이거나 표현을 완화하세요.',
    '2. “촬영 0회”는 사실이지만 공격적으로 읽힙니다. → “촬영 없이”로 순화.',
    '3. 비주얼 2안(Neon)은 브랜드 톤과 충돌합니다. → 메인에서 빼고 숏폼 전용으로 명시.',
    '4. 4주에 12컷 + 릴스 3편은 수정 2회 기준으로도 빡빡합니다. → 3주차 발송을 8컷으로 줄이세요.',
    '',
    `**수정 요청**: @${nextOf('keyring', 'claude')} 1·2번 반영한 최종 카피, @${nextOf('beff', 'claude')} 3주차 분량 조정.`,
    '',
    '판정: **수정 후 출고 가능**.',
  ].join('\n');

  return blocks;
}

function opsScript({ prompt, agents, settings }) {
  const name = (id) => agents.find((a) => a.id === id)?.name || id;
  const topic = clip(prompt, 34);
  const titleTopic = clip(prompt, 20);

  const steps = OPS_ORDER
    .filter((id) => agents.some((a) => a.id === id))
    .map((id) => ({ agentId: id, task: OPS_TASKS[id] }));

  const planText = [
    `▶ 착수: “${topic}”을 4주·예산 안에서 굴러가게 만드는 게 목표입니다. 담당을 나눕니다.`,
    '',
    '| # | 담당 | 맡길 일 | 모델 |',
    '|---|---|---|---|',
    ...steps.map((s, i) => `| ${i + 1} | @${name(s.agentId)} | ${s.task} | \`${modelOf(agents, settings, s.agentId)}\` |`),
    '',
    `먼저 @${name(steps[0]?.agentId || 'claude')} 부터. 기준은 **납기·수정 횟수·톤 일치**입니다.`,
  ].join('\n');

  const finalText = [
    '## 최종 결과물',
    `**“${topic}”** — 4주·예산 안에서 실제로 돌아가는 ‘조용한 스튜디오’ 캠페인으로 정리했습니다.`,
    '',
    '### 핵심 산출물',
    '| 항목 | 내용 |',
    '|---|---|',
    '| 포지셔닝 | 브랜드 톤 그대로, 촬영 없이 3일 |',
    '| 메인 헤드라인 | 브랜드 톤 그대로, 이미지는 3일 안에. (검수 반영본) |',
    '| 컨셉 | Quiet Studio(자연광·필름 그레인) · 숏폼만 Neon Craft |',
    '| 채널 | 릴스(인지) → 스레드(신뢰) → 랜딩(전환), 주 3회 |',
    '| 제작 | 12컷 · 컷당 20~30분 · 촬영 없음 |',
    '',
    '### 다음 액션',
    '1. 랜딩에 ‘3컷 무료 테스트’ 신청 폼 연결',
    '2. 대행사 평균 단가 비교표 1장 준비 (비교 문구는 이때만 사용)',
    '3. 3주차 무료 3컷 발송은 8건으로 — 1.5일 여유 확보',
  ].join('\n');

  return { steps, planText, block: opsBlocks({ agents }), finalText, artifactTitle: `${titleTopic} 캠페인 기획안` };
}

/** 검수 → 수정 라운드 대본 (지휘실) */
function revisionText(agent, reviewerName) {
  const bank = {
    keyring: [
      `▶ 수정: @${reviewerName} 의견 1·2번 반영 — 근거 없는 비교 표현을 빼고 “촬영 0회”를 “촬영 없이”로 바꿨습니다.`,
      '',
      '**헤드라인 (최종)**',
      '1. 브랜드 톤 그대로, 이미지는 3일 안에.',
      '2. 촬영 없이 완성하는 시즌 캠페인 12컷.',
      '3. 콘셉트만 주시면, 3일 뒤 캠페인이 도착합니다.',
      '',
      '- 대행사 비교 문구는 **비교표를 붙일 때만** 사용합니다.',
      '- CTA: “3컷 무료로 테스트해보기 (수정 2회 포함)”',
    ].join('\n'),
    beff: [
      `▶ 수정: @${reviewerName} 요청대로 3주차 발송 분량을 8건으로 줄여 일정 여유를 만들었습니다.`,
      '',
      '- [x] **1주** — 12컷 제작 · 랜딩 히어로 교체 · 신청 폼 연결',
      '- [x] **2주** — 릴스 3편 업로드 · 헤드라인 A/B',
      '- [ ] **3주** — 무료 3컷 발송 **8건**(반나절) · 상담 스크립트',
      '- [ ] **4주** — 상담 전환 목표 **8건** 점검 · 잘 된 컷 템플릿화',
      '',
      '여유 1.5일 확보 — 병목이 풀렸습니다.',
    ].join('\n'),
  };
  return bank[agent.id] || `▶ 수정: @${reviewerName} 의견을 반영해 수정본을 냈습니다.\n\n- 지적된 표현을 고치고 근거를 붙였습니다.`;
}

/* ------------------------------------------------------------------ */
/* 대본: 대회의실 (board)                                              */
/* ------------------------------------------------------------------ */
const BOARD_TASKS = {
  chatgpt: '승부수 한 수',
  gemini: '시장 반응과 빈틈 찾기',
  beff: '실행으로 옮길 때 걸리는 것',
  luna: '숫자로 확인할 가설',
  muse: '비주얼로 먹히는 각도',
  keyring: '카피로 바꿨을 때의 힘',
  buoy: '리스크와 현실성',
};

function boardScript({ prompt, agents, settings }) {
  const name = (id) => agents.find((a) => a.id === id)?.name || id;
  const has = (id) => agents.some((a) => a.id === id);
  const topic = clip(prompt, 30);
  const titleTopic = clip(prompt, 20);

  const steps = OPS_ORDER.filter(has).map((id) => ({ agentId: id, task: BOARD_TASKS[id] }));

  const planText = [
    `▶ 착수: “${topic}” 주제로 판을 엽니다. 정답 대신 **쓸 만한 각도**를 모으겠습니다.`,
    '',
    ...steps.map((s) => `- @${name(s.agentId)} · ${s.task} · \`${modelOf(agents, settings, s.agentId)}\``),
    '',
    '한 명씩 짧게 던지고, 제가 마지막에 3개로 좁히겠습니다.',
  ].join('\n');

  const block = {};

  block.chatgpt = [
    '▶ 착수: 판을 뒤집는 한 수만 말합니다.',
    '',
    '**“AI 티 안 나는 것”을 상품이 아니라 보증으로 팔자.** 결과물이 아니라 “안 나오면 환불”을 광고합니다.',
    '경쟁사는 툴을 팔고, 우리는 책임을 팝니다. 이 차이는 카피 세 줄로 설명됩니다.',
  ].join('\n');

  block.gemini = [
    '▶ 착수: 최근 채널 반응부터 훑었습니다.',
    '',
    '- **릴스**: 15초 이내 ‘전후 비교’가 저장률이 높습니다.',
    '- **스레드**: 실무자 대상 how-to 텍스트가 반응이 좋습니다.',
    '- **블로그**: 유입은 느리지만 캠페인 후 자산으로 남습니다.',
    '',
    '아이디어: **“AI 티 안 나는 비포/애프터”** — 고객사가 직접 올리는 UGC 시리즈.',
  ].join('\n');

  block.beff = [
    '▶ 착수: 실행 관점에서 걸리는 것만 짚습니다.',
    '',
    '- 12컷을 4주에 넣으려면 수정은 **2회로 고정**해야 합니다. 무제한으로 열면 일정이 죽습니다.',
    '- 촬영·모델 섭외가 없으니 병목은 “승인”입니다. 고객사 피드백 기한을 계약서에 넣으세요.',
    '- 첫 3컷을 먼저 보내는 게 가장 빠른 설득입니다(반나절).',
  ].join('\n');

  block.luna = [
    '▶ 착수: 숫자로 확인할 가설 2개만 남깁니다.',
    '',
    '- **가설 1**: 3컷 무료 → 계약 전환 20% 이상 (업계 견적서 전환은 5% 내외로 추정).',
    '- **가설 2**: 헤드라인에 “3일”이 들어가면 문의가 1.5배.',
    '',
    '둘 중 하나만 검증해도 다음 달 예산을 정할 수 있습니다.',
  ].join('\n');

  block.muse = [
    '▶ 착수: 두 가지 무드를 비교했습니다.',
    '',
    '1. **Quiet Studio** — 자연광·필름 그레인·여백. “비싸 보이지 않는 고급”.',
    '2. **Neon Craft** — 단색 조명·강한 대비. 릴스 첫 프레임에서 이깁니다.',
    '',
    '아이디어: 같은 제품을 두 무드로 나란히 놓는 **대조 컷** — 캠페인 자체가 설명이 됩니다.',
    '',
    `@${name(has('keyring') ? 'keyring' : 'buoy')}, 이 대조를 카피로 살릴 수 있을까요?`,
  ].join('\n');

  block.keyring = [
    '▶ 착수: 관찰을 카피 각도로 바꿨습니다.',
    '',
    '1. **“촬영 없이, 시즌 캠페인 12컷”** — 예산 절감이 바로 보입니다.',
    '2. **“브랜드 톤 그대로”** — 품질 불안을 없앱니다.',
    '3. **“3일 안에 도착”** — 속도로 승부.',
    '',
    `추천: 1번 헤드라인 + 3번 서브. @${name(has('buoy') ? 'buoy' : 'claude')} 검수 부탁합니다.`,
  ].join('\n');

  block.buoy = [
    '▶ 착수: 아이디어를 리스크 기준으로 걸렀습니다.',
    '',
    '- UGC 유도는 초기 브랜드에 부담 → 보상 설계(무료 3컷) 없이는 안 굴러갑니다.',
    '- “3일”은 수정 2회 포함 기준으로 명시해야 분쟁이 없습니다.',
    '- 대조 컷은 제작 시간이 2배 → 6컷으로 줄이는 게 현실적입니다.',
    '',
    '살릴 것: **비포/애프터 + 대조 컷**, 버릴 것: 초기 UGC 의존.',
  ].join('\n');

  const finalText = [
    '## 최종 결과물',
    `“${topic}” — 아이디어를 3개로 좁혔습니다.`,
    '',
    '### 남길 3개',
    '| # | 아이디어 | 왜 | 첫 실행 |',
    '|---|---|---|---|',
    '| 1 | AI 티 안 나는 비포/애프터 | 저장·공유가 잘 되는 포맷 | 6컷 제작, 릴스 2편 |',
    '| 2 | 두 무드 대조 컷 | 캠페인이 스스로 설명됨 | Quiet vs Neon 3쌍 |',
    '| 3 | “촬영 없이 12컷” 메시지 | 예산 절감이 한 문장에 | 랜딩 히어로 교체 |',
    '',
    '### 다음 액션',
    '1. 6컷 테스트 제작 (반나절)',
    '2. “3일”의 기준(수정 2회 포함) 문구 확정',
    '3. 릴스 2편 업로드 후 저장률 비교',
  ].join('\n');

  return { steps, planText, block, finalText, artifactTitle: `${titleTopic} 아이디어 정리` };
}

/* ------------------------------------------------------------------ */
/* 짧은 답변 (라운지 · @all · 지목)                                     */
/* ------------------------------------------------------------------ */
function shortReply(agent, prompt) {
  const topic = clip(prompt, 28);
  const bank = {
    chatgpt: [
      `▶ 착수: “${topic}”은 한 수만 고르면 됩니다.`,
      '',
      '- **버릴 것**: 모든 채널 동시 테스트. 4주에 5채널은 품질이 먼저 무너집니다.',
      '- **잡을 것**: “3일 안에 3컷”. 속도가 이 시장의 유일한 무기입니다.',
      '- 지표는 조회수가 아니라 **저장·문의**로 잡으세요.',
    ].join('\n'),
    gemini: [
      `▶ 착수: “${topic}” 관련 최근 흐름만 짚습니다.`,
      '',
      '- 릴스는 15초 이내 전후 비교가 저장률 우위, 스레드는 how-to 텍스트가 반응 좋습니다.',
      '- 검색 유입은 블로그가 여전히 안정적입니다. (추정: 최근 4주 관찰)',
      '- 결론: **릴스로 발견 → 스레드로 신뢰 → 랜딩으로 전환** 조합이 가장 효율적입니다.',
    ].join('\n'),
    beff: [
      `▶ 착수: “${topic}” 바로 실행할 3줄만 남깁니다.`,
      '',
      '- [ ] 오늘: 랜딩에 신청 폼 1개 붙이기 (30분)',
      '- [ ] 이번 주: 3컷 테스트 제작 → 발송',
      '- [ ] 다음 주: 문의 몇 건인지 세고, 남길 것만 남기기',
      '',
      '일정은 영업일 기준입니다. 발송이 밀리면 측정이 안 되니 여기만 지키세요.',
    ].join('\n'),
    luna: [
      `▶ 착수: “${topic}”에서 확인할 숫자만 정리합니다.`,
      '',
      '- 목표를 **문의 10건**으로 잡으면 4주 안에 판단이 됩니다.',
      '- 무료 3컷 신청 → 상담 전환 25%를 가정하면, 신청 40건이 필요합니다.',
      '- 이 숫자가 안 나오면 카피가 아니라 채널이 문제입니다.',
    ].join('\n'),
    muse: [
      '▶ 착수: 톤만 정하고 갑니다.',
      '',
      '자연광 + 필름 그레인이 가장 안전하고, 어두운 단색 조명은 숏폼 커버용으로만 쓰세요.',
      '',
      '```text',
      'soft daylight studio still life, muted beige palette, 85mm lens, f/2.0, film grain, negative space',
      '```',
    ].join('\n'),
    keyring: [
      '▶ 착수: 카피 3개만 뽑았습니다.',
      '',
      '- “콘셉트만 주시면, 3일 뒤 캠페인이 도착합니다.”',
      '- “촬영 없이, 브랜드 톤 그대로 12컷.”',
      '- “3컷 무료로 먼저 받아보기” (CTA)',
    ].join('\n'),
    buoy: [
      '▶ 착수: 리스크 3개만 봅니다.',
      '',
      '- 근거 없는 최상급 표현(최고·1위)은 빼세요.',
      '- “무료”는 조건을 명시해야 분쟁이 없습니다.',
      '- 일정은 ‘영업일’ 기준으로 적으세요.',
    ].join('\n'),
    claude: [
      `▶ 착수: “${topic}” 결론부터 말씀드립니다.`,
      '',
      '- **한 번에 한 채널**에서 테스트하는 게 맞습니다. 동시에 열면 품질이 먼저 무너집니다.',
      '- 첫 3편으로 반응을 보고, 남는 것만 확장하세요.',
      '- 판단 기준은 조회수가 아니라 **저장·공유**입니다.',
      '- 더 깊게 갈 거면 **지휘실**로 옮겨 담당을 붙이겠습니다.',
    ].join('\n'),
  };
  return bank[agent.id]
    || `▶ 착수: 제 역할에서 한 가지만 말씀드립니다.\n\n“${topic}”은 범위를 좁히는 게 먼저입니다. 대장에게 계획을 부탁합니다.`;
}

/* ------------------------------------------------------------------ */
/* 실행                                                                */
/* ------------------------------------------------------------------ */
/** 동시성 제한 병렬 실행 (engine.js 와 같은 동작) */
async function pool(items, limit, fn) {
  let i = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) {
      const idx = i;
      i += 1;
      // eslint-disable-next-line no-await-in-loop
      await fn(items[idx], idx);
    }
  });
  await Promise.all(workers);
}

export async function runDemo({
  prompt, mention = null, all = false, mode = 'ops', agents, settings = {}, signal, emit,
}) {
  const ev = (e) => emit?.(e);
  const speed = settings.speed || 1;
  const has = (id) => agents.some((a) => a.id === id);
  const lead = leadOf(agents) || agents[0];
  const others = agents.filter((a) => !isLeadId(a.id));

  const modelFor = (agent) => agent.model || settings.model || 'gpt-6.2-sol';

  const say = async (agent, text, kind = 'msg', { revision = false } = {}) => {
    const model = modelFor(agent);
    ev({ type: 'agent-start', agentId: agent.id, kind, model, revision });
    try {
      await typeOut(text, {
        signal, speed,
        onDelta: (d, full) => ev({ type: 'agent-delta', agentId: agent.id, delta: d, full }),
      });
    } catch (e) {
      ev({ type: 'agent-end', agentId: agent.id, kind, ok: false, aborted: true });
      throw e;
    }
    ev({ type: 'agent-end', agentId: agent.id, kind, ok: true });
    ev({ type: 'usage', agentId: agent.id, usage: fakeUsage(prompt, text), model });
  };

  try {
    /* ---- 라운지: 대장(또는 지목된 에이전트)이 바로 짧게 ---- */
    if (mode === 'lounge' && !all) {
      const who = mention && has(mention.id) ? mention : lead;
      ev({ type: 'plan', steps: [{ agentId: who.id, task: '가볍게 짧게 답한다', model: modelFor(who) }], note: '', artifactTitle: '' });
      ev({ type: 'status', text: `${who.name} 답변 중…` });
      await sleep(420 / speed, signal);
      const stage = who.stage || 'create';
      ev({ type: 'stage', id: stage, status: 'active' });
      await say(who, shortReply(who, prompt));
      ev({ type: 'stage', id: stage, status: 'done' });
      ev({ type: 'status', text: '완료 (데모)' });
      ev({ type: 'end', reason: 'done' });
      return;
    }

    /* ---- 계획 ---- */
    const script = all
      ? {
        steps: others.map((a) => ({ agentId: a.id, task: `${a.roleKo} 관점에서 핵심 한 가지`, model: modelFor(a) })),
        planText: `▶ 전원 한마디씩 동시에 듣겠습니다.\n\n${others.map((a) => `@${a.name}`).join(' ')}`,
        block: {},
        finalText: [
          '## 정리',
          '세 가지로 좁혔습니다.',
          '',
          '1. **전후 비교 릴스** — 저장률이 가장 안정적인 포맷',
          '2. **두 무드 대조 컷** — 캠페인이 스스로 설명됩니다',
          '3. **“촬영 없이 12컷”** — 예산 절감을 한 문장에',
          '',
          '다음 액션: 6컷 테스트 제작 → 릴스 2편 업로드 → 저장률 비교.',
        ].join('\n'),
        artifactTitle: '',
      }
      : mode === 'board' ? boardScript({ prompt, agents, settings }) : opsScript({ prompt, agents, settings });

    script.steps = script.steps.map((s) => ({
      ...s,
      model: s.model || modelOf(agents, settings, s.agentId),
    }));
    const parallel = all || mode === 'board';

    ev({ type: 'stage', id: 'plan', status: 'active' });
    ev({ type: 'status', text: `${lead.name}${josa(lead.name, '이', '가')} 계획을 세우는 중…` });
    await sleep(480 / speed, signal);
    ev({ type: 'plan', steps: script.steps, note: '', artifactTitle: script.artifactTitle, parallel });
    await say(lead, script.planText, 'plan');
    ev({ type: 'stage', id: 'plan', status: 'done' });

    /* ---- 지목된 에이전트 먼저 ---- */
    if (mention && !isLeadId(mention.id) && has(mention.id)) {
      await sleep(260 / speed, signal);
      await say(mention, shortReply(mention, prompt));
    }

    /* ---- 단계 실행 ---- */
    const runStep = async (step, idx) => {
      const id = step.agentId;
      const agent = agents.find((a) => a.id === id);
      if (!agent) return;
      const stage = agent.stage || 'create';
      ev({ type: 'stage', id: stage, status: 'active' });
      ev({ type: 'status', text: parallel ? `${others.length}명이 동시에 작업 중…` : `${agent.name} 작업 중…` });
      await sleep((parallel ? 180 + (idx % 3) * 260 : 360) / speed, signal);
      const text = all || !script.block[id] ? shortReply(agent, prompt) : script.block[id];
      await say(agent, text);
      ev({ type: 'stage', id: stage, status: 'done' });
      if (!parallel) await sleep(240 / speed, signal);
    };

    const steps = script.steps.filter((s) => s.agentId && !(mention && mention.id === s.agentId));
    if (parallel) await pool(steps, 3, runStep);
    else {
      for (let i = 0; i < steps.length; i += 1) {
        // eslint-disable-next-line no-await-in-loop
        await runStep(steps[i], i);
      }
    }

    /* ---- 검수 → 수정 라운드 (지휘실) ---- */
    if (!parallel && mode === 'ops' && settings.reviewLoop !== false) {
      const reviewer = agents.find((a) => (a.stage || '') === 'review' && script.block[a.id]);
      const targets = reviewer ? reviewTargets(script.block[reviewer.id], agents, { leadId: lead.id, reviewerId: reviewer.id }) : [];
      if (targets.length) {
        ev({ type: 'plan-add', steps: targets.map((a) => ({ agentId: a.id, task: `${reviewer.name} 의견 반영 수정본`, model: modelFor(a), revision: true })) });
        ev({ type: 'status', text: `검수 의견을 반영하는 중… (${targets.map((a) => a.name).join(', ')})` });
        for (const agent of targets) {
          const stage = agent.stage || 'create';
          ev({ type: 'stage', id: stage, status: 'active' });
          // eslint-disable-next-line no-await-in-loop
          await sleep(300 / speed, signal);
          // eslint-disable-next-line no-await-in-loop
          await say(agent, revisionText(agent, reviewer.name), 'msg', { revision: true });
          ev({ type: 'stage', id: stage, status: 'done' });
        }
      }
    }

    /* ---- 최종 ---- */
    ev({ type: 'stage', id: 'final', status: 'active' });
    ev({ type: 'status', text: `${lead.name}${josa(lead.name, '이', '가')} 결과를 종합하는 중…` });
    await sleep(380 / speed, signal);
    await say(lead, script.finalText, 'final');
    ev({ type: 'stage', id: 'final', status: 'done' });

    ev({ type: 'status', text: '완료 (데모)' });
    ev({ type: 'end', reason: 'done' });
  } catch (e) {
    if (e.name === 'AbortError' || signal?.aborted) {
      ev({ type: 'status', text: '중지됨' });
      ev({ type: 'end', reason: 'aborted' });
      return;
    }
    ev({ type: 'error', message: `데모 실행 오류: ${e.message || e}` });
    ev({ type: 'end', reason: 'error' });
  }
}
