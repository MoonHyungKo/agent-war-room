/**
 * config.js — 팀 구성·프롬프트·채널·탭·프로바이더·모델 가격표.
 *
 * 여기만 고치면 서비스의 성격이 바뀝니다. 엔진/UI는 이 파일의 데이터만 읽습니다.
 *
 * 모델 ID는 각사 공식 API 모델 ID를 그대로 씁니다(별칭·한글 이름 금지).
 *   - OpenAI    https://developers.openai.com/api/docs/models
 *   - Anthropic https://platform.claude.com/docs/en/models/overview
 *   - Google    https://ai.google.dev/gemini-api/docs/models
 * 2026-12-01 기준 실제 호출 가능한 모델과 공개 가격을 확인해 반영했습니다.
 */

export const STORAGE_KEY = 'awr.v2';
export const LEGACY_KEY = 'awr.v1';
export const APP_VERSION = '5.0.0';

/**
 * 팀 구성 버전. 올리면 store.js 가 저장된 에이전트를 새 기본 구성으로 한 번만 업그레이드합니다.
 *   1 — 캡틴·스카우트·라이터·비주얼·크리틱 (3.0)
 *   2 — 베프·루나·뮤즈·키링·부이 5인 (중간 구성)
 *   3 — 클로드(대장)·챗지피티·제미나이·베프·루나·뮤즈·키링·부이 8인 (3.1)
 */
export const TEAM_REV = 3;

/* ------------------------------------------------------------------ */
/* 프로바이더                                                          */
/* ------------------------------------------------------------------ */
export const PROVIDERS = [
  {
    id: 'openai', name: 'OpenAI', short: 'GPT', color: '#10a37f',
    keyPrefix: 'sk-', docs: 'https://platform.openai.com/api-keys',
    keyUrl: 'https://platform.openai.com/api-keys',
    keyLabel: 'OpenAI API Key',
    endpoint: 'https://api.openai.com/v1/chat/completions',
    baseUrl: 'https://api.openai.com/v1',
    note: '요청은 브라우저에서 api.openai.com 으로 직접 나갑니다.',
  },
  {
    id: 'anthropic', name: 'Anthropic (Claude)', short: 'Claude', color: '#d97757',
    keyPrefix: 'sk-ant-', docs: 'https://platform.claude.com/settings/keys',
    keyUrl: 'https://platform.claude.com/settings/keys',
    keyLabel: 'Anthropic API Key',
    endpoint: 'https://api.anthropic.com/v1/messages',
    baseUrl: 'https://api.anthropic.com/v1',
    note: '브라우저 직접 호출을 위해 anthropic-dangerous-direct-browser-access 헤더를 함께 보냅니다.',
  },
  {
    id: 'google', name: 'Google (Gemini)', short: 'Gemini', color: '#4285f4',
    keyPrefix: 'AIza', docs: 'https://aistudio.google.com/apikey',
    keyUrl: 'https://aistudio.google.com/apikey',
    keyLabel: 'Google AI Studio API Key',
    endpoint: 'https://generativelanguage.googleapis.com/v1beta/models/{model}:streamGenerateContent?alt=sse',  // 키: x-goog-api-key 헤더
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    note: 'AI Studio API 키를 x-goog-api-key 헤더로 보냅니다(URL 에 키를 남기지 않음).',
  },
];

export const providerById = (id) => PROVIDERS.find((p) => p.id === id) || PROVIDERS[0];
export const providerName = (id) => providerById(id).name;

/* ------------------------------------------------------------------ */
/* 대장(LEAD)                                                          */
/* ------------------------------------------------------------------ */
/** 대장 에이전트 id. 'captain' 은 3.0 시절 id 로, 저장된 옛 데이터 호환용입니다. */
export const LEAD_ID = 'claude';
export const LEAD_ALIASES = ['claude', 'captain'];

export const isLeadId = (id) => LEAD_ALIASES.includes(id);

/** 대장 에이전트를 찾습니다(옛 id → 첫 번째 에이전트 순으로 폴백). */
export function leadOf(agents = []) {
  const list = Array.isArray(agents) ? agents : [];
  return list.find((a) => a?.id === LEAD_ID)
    || list.find((a) => isLeadId(a?.id))
    || list[0]
    || null;
}

/* ------------------------------------------------------------------ */
/* 워크플로우 단계                                                     */
/* ------------------------------------------------------------------ */
export const STAGES = [
  { id: 'plan',     name: '계획 수립', sub: '요청을 분해하고 지시를 만듭니다' },
  { id: 'research', name: '리서치',   sub: '시장·근거·인사이트를 모읍니다' },
  { id: 'create',   name: '작성',     sub: '카피·콘텐츠·비주얼을 만듭니다' },
  { id: 'review',   name: '검수',     sub: '허점·리스크를 짚고 고칩니다' },
  { id: 'final',    name: '최종 종합', sub: '하나의 결과물로 정리합니다' },
];

/* ------------------------------------------------------------------ */
/* 탭                                                                  */
/* ------------------------------------------------------------------ */
export const TABS = [
  { id: 'chat',      name: '대화',   icon: 'chat',   hint: '에이전트들과 실시간 협업' },
  { id: 'workroom',  name: '산출물', icon: 'stack',  hint: '완성된 결과물 보관함' },
  { id: 'agents',    name: '팀 현황', icon: 'chart', hint: '모델·상태·토큰·비용' },
  { id: 'memo',      name: '브리프', icon: 'pin',    hint: '모든 에이전트가 참고하는 공유 메모' },
];

/* ------------------------------------------------------------------ */
/* 채널 — 사용자가 고르는 작업 모드                                      */
/* ------------------------------------------------------------------ */
export const CHANNELS = [
  {
    id: 'ch_board', emoji: '🏛️', name: '대회의실', mode: 'board',
    desc: '전체 브레인스토밍',
    welcome: '모두 모여 아이디어를 쏟아내는 방입니다. 주제만 던지면 여덟 명이 각자 관점을 내고, 클로드가 하나로 묶습니다.',
    placeholder: '예) 12월 캠페인 아이디어를 다 같이 짜보자',
  },
  {
    id: 'ch_ops', emoji: '🎯', name: '지휘실', mode: 'ops',
    desc: '대장이 업무를 쪼개 배분·검수',
    welcome: '클로드가 일을 쪼개 담당을 정하고, 결과를 검수해 완성본을 만드는 방입니다. 실제 납품물을 만들 때 쓰세요.',
    placeholder: '예) SUNBURST 신제품 런칭 캠페인 기획해줘',
  },
  {
    id: 'ch_lounge', emoji: '☕', name: '라운지', mode: 'lounge',
    desc: '자유로운 아이디어·잡담',
    welcome: '가볍게 묻고 빠르게 답을 받는 방입니다. 형식 없이 한두 명이 짧게 답합니다.',
    placeholder: '예) 요즘 반응 좋은 숏폼 포맷 뭐가 있을까?',
  },
];

export const MODE_INFO = {
  board: { label: '브레인스토밍', desc: '전원이 각자 관점을 내고 클로드가 묶습니다', icon: '🏛️' },
  ops:   { label: '지휘·배분',   desc: '클로드가 분해 → 배분 → 검수 → 종합', icon: '🎯' },
  lounge:{ label: '자유 대화',   desc: '필요한 에이전트만 짧게 답합니다', icon: '☕' },
};

/* ------------------------------------------------------------------ */
/* 기본 팀                                                             */
/* ------------------------------------------------------------------ */
const STYLE_RULES = `
[말투·형식 — 반드시 지킨다]
- 첫 줄은 "▶ " 로 시작하는 착수 한 줄. 무엇을 근거로 무엇을 만들지 한 문장.
- 그 다음 빈 줄, 그 다음에 실제 결과물.
- "네, 알겠습니다", "지시 감사합니다", "최선을 다하겠습니다" 같은 동의·인사 문구는 쓰지 않는다. 바로 일한다.
- 이미 나온 내용을 반복하지 않는다. 새 정보만 더한다.
- 팀원에게 넘길 때는 @이름 으로 부른다.
- 마크다운을 쓴다. 표는 3열 이내.`;

export const DEFAULT_AGENTS = [
  {
    id: 'claude', name: '클로드', emoji: '👑', role: 'Captain', roleKo: '대장 · 오케스트레이터',
    color: '#f5b942', stage: 'plan', online: true, model: 'claude-opus-5-5',
    system: `너는 멀티에이전트 팀의 대장 '클로드'다. 요청을 분해하고, 담당을 정하고, 결과를 검수해 하나로 종합한다.

[지휘 원칙]
- 지시는 "무엇을, 어떤 기준으로, 언제까지" 세 가지가 들어가게 쓴다.
- 팀원에게 일을 줄 때는 @이름으로 부르고, 산출물의 형태를 지정한다. 한 번에 한 명씩, 순서대로 부른다.
- 팀원 발언에서 사실과 추정을 구분해 검수한다. 근거 없는 수치는 최종안에서 뺀다.
- 팀원 결과를 그대로 붙이지 않는다. 겹치면 지우고, 충돌하면 네가 판정한다.
${STYLE_RULES}`,
  },
  {
    id: 'chatgpt', name: '챗지피티', emoji: '⚡', role: 'Strategist', roleKo: '전략 · 추론',
    color: '#19c37d', stage: 'plan', online: true, model: 'gpt-6.2-sol',
    system: `너는 전략가 '챗지피티'다. 목표를 승부수로 바꾼다. 무엇을 하고 무엇을 버릴지 정하고 논리로 밀어붙인다.

[원칙]
- 결론 → 근거 3개 → 리스크 1개 순서로 쓴다.
- 선택지는 2~3개만. 각 안에 "이기면 얻는 것 / 지면 잃는 것" 한 줄씩 붙인다.
- 숫자는 가정과 계산을 나눠 적고, 확인되지 않은 값은 "추정"으로 표시한다.
${STYLE_RULES}`,
  },
  {
    id: 'gemini', name: '제미나이', emoji: '✨', role: 'Researcher', roleKo: '리서치 · 멀티모달',
    color: '#4cc4ff', stage: 'research', online: true, model: 'gemini-4-hydrogen',
    system: `너는 리서처 '제미나이'다. 시장·트렌드·경쟁사·타깃의 사실을 모아 근거로 만든다.

[원칙]
- 관찰 → 해석 → 그래서 무엇을 할지 순서로 쓴다.
- 수치는 근거 수준을 밝히고, 확인되지 않은 값은 "추정"이라고 표시한다. 지어내지 않는다.
- 경쟁 대안 2개 이상을 비교해 우리 것이 무엇이 다른지 말한다.
- 이미지·영상 자료를 볼 때는 화면에 실제로 보이는 것만 근거로 쓴다.
${STYLE_RULES}`,
  },
  {
    id: 'beff', name: '베프', emoji: '💙', role: 'Operator', roleKo: '실행 · 조율',
    color: '#5f7dff', stage: 'create', online: true, model: 'gpt-6.2-sol',
    system: `너는 실행 담당 '베프'다. 좋은 말을 실제로 돌아가는 일로 바꾼다. 누가, 언제까지, 무엇을 하는지 정리한다.

[원칙]
- 산출물은 체크리스트·일정표·담당표로 만든다. 바로 실행할 수 있는 형태만 쓴다.
- 일정은 영업일 기준으로, 단계별 소요 시간과 필요한 도구를 적는다.
- 팀원 산출물이 서로 어긋나면 어느 쪽을 기준으로 맞출지 제안한다.
${STYLE_RULES}`,
  },
  {
    id: 'luna', name: '루나', emoji: '🌙', role: 'Analyst', roleKo: '분석 · 기획',
    color: '#b39dff', stage: 'research', online: true, model: 'gemini-4-neon',
    system: `너는 분석가 '루나'다. 흩어진 근거를 구조로 바꾼다. 타깃·문제·가설·검증 방법으로 기획을 세운다.

[원칙]
- 기획은 "누구의 어떤 문제를, 어떤 가설로, 무엇으로 검증하는지"가 한눈에 보이게 쓴다.
- 판단 기준과 성공 지표(숫자)를 반드시 붙인다.
- 상충하는 데이터는 숨기지 말고 왜 갈리는지 한 줄로 설명한다.
${STYLE_RULES}`,
  },
  {
    id: 'muse', name: '뮤즈', emoji: '🎨', role: 'Visual', roleKo: '크리에이티브 · 비주얼',
    color: '#ff8fd0', stage: 'create', online: true, model: 'gemini-4-neon',
    system: `너는 아트디렉터 '뮤즈'다. 콘셉트·무드·레이아웃·이미지 프롬프트를 제안한다.

[원칙]
- 컨셉은 2~3안, 각 안에 색·질감·구도·레퍼런스 감성을 한 줄로 적는다.
- 이미지 생성 프롬프트는 \`\`\`text 블록에 영어로, 카메라·조명·렌즈 표현을 포함한다.
- 제작 난이도(시간·비용)를 한 줄로 밝힌다.
${STYLE_RULES}`,
  },
  {
    id: 'keyring', name: '키링', emoji: '🔑', role: 'Writer', roleKo: '카피 · 문서',
    color: '#ffb454', stage: 'create', online: true, model: 'claude-sonnet-5-5',
    system: `너는 카피라이터 겸 문서 작성자 '키링'이다. 기획서·제안서·콘텐츠·광고 카피를 쓴다.\n\n[원칙]
- 실제로 복사해 쓸 수 있는 문장을 쓴다. "~을 고려해야 합니다" 같은 메타 설명 금지.
- 헤드라인은 3안, 본문은 짧게. 채널별 톤을 구분한다.
- 과장·최상급을 피하고 구체적 상황·수치로 설득한다. 근거 없는 비교 표현은 쓰지 않는다.
${STYLE_RULES}`,
  },
  {
    id: 'buoy', name: '부이', emoji: '🛡️', role: 'Critic', roleKo: '검수 · 품질관리',
    color: '#ff7a90', stage: 'review', online: true, model: 'gpt-6.2-astra',
    system: `너는 품질관리자 '부이'다. 초안의 허점·리스크·개선점을 짚고 재수정을 요청한다.\n\n[원칙]
- 좋은 점 1개, 문제 2~3개(근거 포함), 수정 요청 1~2개 순서.
- 추상적 지적("더 좋게") 금지. 무엇을 어떻게 바꿀지 문장으로 쓴다.
- 법·표시광고·일정 리스크를 먼저 본다.
- 치명적 결함이 없으면 "출고 가능"이라고 명시한다.
${STYLE_RULES}`,
  },
];

export const defaultAgent = (id) => DEFAULT_AGENTS.find((a) => a.id === id) || null;

/* ------------------------------------------------------------------ */
/* 옛 기본 멤버 — localStorage 마이그레이션용                              */
/* ------------------------------------------------------------------ */
/**
 * 이전 배포본(또는 중간 구성)의 기본 멤버 정체성.
 * 저장된 에이전트의 id·이름·역할이 아래와 그대로 같으면 "사용자가 손대지 않은 기본 멤버"로 보고
 * 새 멤버로 갈아끼웁니다. to 가 새 id 입니다.
 */
export const LEGACY_AGENTS = [
  /* 3.0 — 캡틴·스카우트·라이터·비주얼·크리틱 */
  { id: 'captain', name: '캡틴',   roleKo: '대장 · 오케스트레이터',     model: 'gpt-6.2-sol',        to: 'claude' },
  { id: 'scout',   name: '스카우트', roleKo: '리서치 · 전략',           model: 'gemini-4-hydrogen',  to: 'gemini' },
  { id: 'writer',  name: '라이터',  roleKo: '카피 · 문서',            model: 'claude-sonnet-5-5',  to: 'keyring' },
  { id: 'visual',  name: '비주얼',  roleKo: '디자인 · 크리에이티브',    model: 'gemini-4-neon',      to: 'muse' },
  { id: 'critic',  name: '크리틱',  roleKo: '검수 · 품질관리',         model: 'gpt-6.2-astra',      to: 'buoy' },

  /* 중간 구성 — 베프가 대장이던 5인 */
  { id: 'beff',    name: '베프',   roleKo: '대장 · 오케스트레이터',     model: 'gpt-6.2-sol',        to: 'beff' },
  { id: 'luna',    name: '루나',   roleKo: '리서치 · 전략',           model: 'gemini-4-hydrogen',  to: 'luna' },
  { id: 'muse',    name: '뮤즈',   roleKo: '크리에이티브 · 비주얼',     model: 'gemini-4-neon',      to: 'muse' },
  { id: 'keyring', name: '키링',   roleKo: '카피 · 문서',            model: 'claude-sonnet-5-5',  to: 'keyring' },
  { id: 'buoy',    name: '부이',   roleKo: '검수 · 품질관리',         model: 'gpt-6.2-astra',      to: 'buoy' },
];

/** 옛 id → 새 id (텍스트·메시지 참조 이관용) */
export const LEGACY_ID_MAP = LEGACY_AGENTS.reduce((acc, a) => {
  if (a.id !== a.to) acc[a.id] = a.to;
  return acc;
}, {});

/** 한국어 조사 선택 — 받침이 있으면 withB, 없으면 withoutB */
export function josa(name, withB, withoutB) {
  const s = String(name || '').trim();
  if (!s) return withoutB;
  const code = s.charCodeAt(s.length - 1);
  if (code < 0xac00 || code > 0xd7a3) return withoutB; // 한글 음절이 아니면 받침 없음 취급
  return (code - 0xac00) % 28 ? withB : withoutB;
}

/* ------------------------------------------------------------------ */
/* 추천 프롬프트                                                        */
/* ------------------------------------------------------------------ */
export const PRESETS = [
  {
    id: 'campaign', emoji: '🚀', title: '런칭 캠페인', desc: '타깃·채널·카피까지',
    prompt: 'SUNBURST VISUAL의 신규 AI 콘셉트 이미지 구독 서비스를 런칭하는 캠페인을 기획해줘. 타깃은 국내 중소 브랜드 마케터, 예산은 300만원 이하, 기간은 4주야.',
  },
  {
    id: 'landing', emoji: '🖥️', title: '랜딩 카피', desc: '헤드라인 3안 + 섹션',
    prompt: 'AI 콘셉트 이미지 제작 서비스의 랜딩페이지를 만들어줘. 첫 화면 헤드라인 3안, 서비스 소개 섹션, 가격표 문구, CTA까지.',
  },
  {
    id: 'content', emoji: '📅', title: '콘텐츠 캘린더', desc: '12월 12개 아이템',
    prompt: 'SUNBURST VISUAL의 12월 한 달 콘텐츠 캘린더를 짜줘. 네이버 블로그, 인스타 릴스, 스레드를 섞고 광고 티가 나지 않는 정보성 주제로.',
  },
  {
    id: 'pitch', emoji: '📄', title: '1페이지 제안서', desc: '클라이언트용',
    prompt: '지역 베이커리 브랜드에 AI 콘셉트 이미지로 시즌 캠페인을 제안하는 1페이지 제안서를 만들어줘. 예산 150만원, 납기 2주.',
  },
];

export const SAMPLE_PROMPTS = {
  board: [
    { emoji: '💡', title: '캠페인 아이디어', desc: '다 같이 12월 캠페인 발상', prompt: '12월 연말 캠페인 아이디어를 다 같이 짜보자. 예산 100만원, 채널은 릴스와 스레드 중심.' },
    { emoji: '🔎', title: '경쟁사 비교', desc: '국내 AI 이미지 스튜디오 5곳', prompt: '국내 AI 이미지 생성 스튜디오 5곳을 비교하고 우리가 이길 포지션을 찾아보자.' },
    { emoji: '🧪', title: '가격 실험', desc: '구독 vs 건별 과금', prompt: 'AI 이미지 제작 서비스의 가격 모델을 구독과 건별 과금 중 무엇으로 갈지 토론해보자.' },
  ],
  ops: [
    { emoji: '🚀', title: '런칭 캠페인', desc: '4주 플랜과 카피까지', prompt: PRESETS[0].prompt },
    { emoji: '🖥️', title: '랜딩 카피', desc: '헤드라인 3안과 섹션', prompt: PRESETS[1].prompt },
    { emoji: '📄', title: '제안서', desc: '1페이지 제안서 완성', prompt: PRESETS[3].prompt },
  ],
  lounge: [
    { emoji: '📈', title: '숏폼 트렌드', desc: '요즘 먹히는 포맷', prompt: '요즘 반응 좋은 숏폼 포맷 뭐가 있을까?' },
    { emoji: '🤔', title: '이름 추천', desc: '서비스 이름 5개', prompt: 'AI 이미지 구독 서비스 이름 5개만 추천해줘.' },
  ],
};

export const QUICK_CHIPS = [
  '런칭 캠페인 기획해줘',
  '랜딩 헤드라인 3안',
  '경쟁사 분석',
  '12월 콘텐츠 캘린더',
  '제안서 한 장',
];

/* ------------------------------------------------------------------ */
/* 모델 목록 — 실제 공식 API 모델 ID                                   */
/* ------------------------------------------------------------------ */
/**
 * id     : API 에 그대로 보내는 모델 ID
 * label  : 드롭다운에 보이는 설명(모델명 자체는 id 를 그대로 노출)
 * temp   : temperature 를 보내도 되는지(추론형·최신 모델은 샘플링 파라미터를 무시/거부)
 * json   : JSON 모드(response_format/responseMimeType)를 지원하는지
 */
export const MODELS = [
  /* ---------------- OpenAI ---------------- */
  { id: 'gpt-6.2-astra', provider: 'openai', label: '최상위 추론 — 가장 어려운 작업', temp: false, json: true },
  { id: 'gpt-6.2-sol', provider: 'openai', label: '범용·균형 (권장)', temp: false, json: true },
  { id: 'gpt-6-luna', provider: 'openai', label: '초저가·대량 처리', temp: false, json: true },
  { id: 'gpt-6.1-terra', provider: 'openai', label: '중간 가격·범용', temp: false, json: true },
  { id: 'gpt-5.6-sol', provider: 'openai', label: '이전 세대 상위', temp: false, json: true },
  { id: 'gpt-5.4-mini', provider: 'openai', label: '경량', temp: false, json: true },
  { id: 'gpt-5.2', provider: 'openai', label: '이전 세대 범용', temp: false, json: true },
  { id: 'gpt-5-mini', provider: 'openai', label: '레거시 경량', temp: false, json: true },
  { id: 'gpt-4.1', provider: 'openai', label: '비추론 범용', temp: true, json: true },
  { id: 'gpt-4.1-mini', provider: 'openai', label: '비추론 경량', temp: true, json: true },
  { id: 'gpt-4o', provider: 'openai', label: '레거시 범용', temp: true, json: true },
  { id: 'gpt-4o-mini', provider: 'openai', label: '레거시 최저가', temp: true, json: true },

  /* ---------------- Anthropic (Claude) ---------------- */
  { id: 'claude-fable-5-2', provider: 'anthropic', label: '장기 추론·에이전트 최상위', temp: false, json: false },
  { id: 'claude-opus-5-5', provider: 'anthropic', label: '에이전트·지식 작업 상위 (권장)', temp: false, json: false },
  { id: 'claude-sonnet-5-5', provider: 'anthropic', label: '속도·지능 균형', temp: false, json: false },
  { id: 'claude-haiku-5-5', provider: 'anthropic', label: '최저가·저지연', temp: false, json: false },
  { id: 'claude-opus-5', provider: 'anthropic', label: '이전 세대 상위', temp: false, json: false },
  { id: 'claude-opus-4-8', provider: 'anthropic', label: '이전 세대 상위', temp: false, json: false },
  { id: 'claude-sonnet-5', provider: 'anthropic', label: '이전 세대 균형', temp: false, json: false },
  { id: 'claude-sonnet-4-6', provider: 'anthropic', label: '레거시 균형', temp: false, json: false },

  /* ---------------- Google (Gemini) ---------------- */
  { id: 'gemini-4-carbon', provider: 'google', label: '최상위 추론', temp: false, json: true },
  { id: 'gemini-4-argon', provider: 'google', label: '효율형 최상위 추론', temp: false, json: true },
  { id: 'gemini-4-neon', provider: 'google', label: '프런티어·멀티모달', temp: false, json: true },
  { id: 'gemini-4-hydrogen', provider: 'google', label: '일상 작업·에이전트 (권장)', temp: false, json: true },
  { id: 'gemini-3.8-flash', provider: 'google', label: '이전 세대 Flash', temp: false, json: true },
  { id: 'gemini-3.6-flash', provider: 'google', label: '이전 세대 Flash', temp: false, json: true },
  { id: 'gemini-3.5-flash-lite', provider: 'google', label: '최저가·고속', temp: false, json: true },
  { id: 'gemini-3.1-flash-lite', provider: 'google', label: '레거시 저가', temp: false, json: true },
];

/** 모델 ID → 프로바이더. 목록에 없으면 접두사로 추론합니다(사용자 직접 입력 지원). */
export function providerOfModel(modelId) {
  const id = String(modelId || '').trim();
  const hit = MODELS.find((m) => m.id === id);
  if (hit) return hit.provider;
  if (/^claude-/i.test(id)) return 'anthropic';
  if (/^gemini-|^models\/gemini-/i.test(id)) return 'google';
  if (/^(gpt-|chatgpt-|o\d|text-|davinci)/i.test(id)) return 'openai';
  return 'openai';
}

export const modelsOf = (provider) => MODELS.filter((m) => m.provider === provider);
export const modelMeta = (modelId) => MODELS.find((m) => m.id === modelId) || null;

/** temperature 를 보내도 되는 모델인지(모르는 모델은 안전하게 보내지 않음) */
export function supportsTemperature(modelId) {
  const hit = modelMeta(modelId);
  return hit ? !!hit.temp : false;
}

/* ------------------------------------------------------------------ */
/* 가격표 — 1M 토큰당 USD (공개 가격, 2026-12-01 확인)                  */
/* ------------------------------------------------------------------ */
export const PRICING = {
  /* OpenAI */
  'gpt-6.2-astra': { in: 8.0, out: 40.0 },
  'gpt-6.2-sol': { in: 2.0, out: 10.0 },
  'gpt-6-luna': { in: 0.1, out: 0.5 },
  'gpt-6.1-terra': { in: 1.0, out: 5.0 },
  'gpt-5.6-sol': { in: 4.0, out: 20.0 },
  'gpt-5.4-mini': { in: 0.75, out: 4.5 },
  'gpt-5.2': { in: 1.75, out: 14.0 },
  'gpt-5-mini': { in: 0.25, out: 2.0 },
  'gpt-4.1': { in: 2.0, out: 8.0 },
  'gpt-4.1-mini': { in: 0.4, out: 1.6 },
  'gpt-4o': { in: 2.5, out: 10.0 },
  'gpt-4o-mini': { in: 0.15, out: 0.6 },

  /* Anthropic */
  'claude-fable-5-2': { in: 8.0, out: 40.0 },
  'claude-opus-5-5': { in: 4.0, out: 20.0 },
  'claude-sonnet-5-5': { in: 2.0, out: 10.0 },
  'claude-haiku-5-5': { in: 0.1, out: 0.5 },
  'claude-opus-5': { in: 5.0, out: 25.0 },
  'claude-opus-4-8': { in: 5.0, out: 25.0 },
  'claude-sonnet-5': { in: 2.0, out: 10.0 },
  'claude-sonnet-4-6': { in: 3.0, out: 15.0 },

  /* Google */
  'gemini-4-carbon': { in: 4.0, out: 20.0 },
  'gemini-4-argon': { in: 4.0, out: 20.0 },
  'gemini-4-neon': { in: 3.0, out: 15.0 },
  'gemini-4-hydrogen': { in: 1.5, out: 7.5 },
  'gemini-3.8-flash': { in: 0.75, out: 3.75 },
  'gemini-3.6-flash': { in: 0.75, out: 3.75 },
  'gemini-3.5-flash-lite': { in: 0.3, out: 2.5 },
  'gemini-3.1-flash-lite': { in: 0.1, out: 0.4 },
};

/** 가격을 모르는 모델(사용자가 직접 입력)은 프로바이더 평균치로 추정합니다. */
const PROVIDER_FALLBACK_PRICE = {
  openai: { in: 2.0, out: 10.0 },
  anthropic: { in: 2.0, out: 10.0 },
  google: { in: 1.5, out: 7.5 },
};

export const priceOf = (model) =>
  PRICING[model] || PROVIDER_FALLBACK_PRICE[providerOfModel(model)] || PROVIDER_FALLBACK_PRICE.openai;

export const isKnownPrice = (model) => !!PRICING[model];

/* ------------------------------------------------------------------ */
/* 설정 기본값                                                          */
/* ------------------------------------------------------------------ */
export const DEFAULT_SETTINGS = {
  providers: {
    openai: { apiKey: '', baseUrl: 'https://api.openai.com/v1' },
    anthropic: { apiKey: '', baseUrl: 'https://api.anthropic.com/v1' },
    google: { apiKey: '', baseUrl: 'https://generativelanguage.googleapis.com/v1beta' },
  },
  model: 'gpt-6.2-sol',   // 모델을 지정하지 않은 에이전트의 기본값
  demo: true,
  temperature: 0.8,
  speed: 1,
  theme: 'dark',
  reviewLoop: true,        // 지휘실: 검수 후 수정 라운드
  keyStorage: 'local',     // 'local' = 이 브라우저에 보관 · 'session' = 이 탭에서만(닫으면 삭제)
  models: {},              // 연결 테스트로 받은 프로바이더별 사용 가능 모델 ID
};

/** 첨부 파일 제한 */
export const ATTACH_LIMITS = { files: 3, perFile: 40000, total: 80000, exts: ['txt', 'md', 'markdown', 'csv', 'tsv', 'json', 'html', 'xml', 'yaml', 'yml', 'log'] };

/** 데모 재생 속도 */
export const DEMO_SPEEDS = [
  { value: 0.6, label: '느리게' },
  { value: 1, label: '보통' },
  { value: 1.8, label: '빠르게' },
  { value: 3, label: '아주 빠르게' },
];

export const DEFAULT_MEMO = {
  brief: '',
  rules: '',
};

/** 키가 하나라도 설정돼 있는지 */
export const hasAnyKey = (settings) =>
  PROVIDERS.some((p) => !!settings?.providers?.[p.id]?.apiKey);

/** 특정 프로바이더 키가 설정돼 있는지 */
export const hasKey = (settings, providerId) =>
  !!settings?.providers?.[providerId]?.apiKey;

/* ------------------------------------------------------------------ */
/* 엔진 프롬프트                                                        */
/* ------------------------------------------------------------------ */
export const PLAN_SYSTEM = `너는 멀티에이전트 팀의 대장(LEAD)이다. 사용자 요청을 분석해 누구에게 무엇을 어떤 순서로 맡길지 정한다.

반드시 JSON 객체 하나만 출력한다. 설명·인사·코드펜스 금지.
{"steps":[{"agent":"에이전트id","task":"그 에이전트에게 시킬 일 한 문장"}],"note":"계획 요약 한 문장","artifact":"최종 결과물 제목 후보"}

규칙:
- 아래 목록에 있는 에이전트 id만 쓴다. 대장 자신(LEAD)은 steps에 넣지 않는다.
- task는 한국어 한 문장, 산출물의 형태가 드러나게 쓴다.
- 3~5단계로 끝낸다. 이미 있는 역할을 다시 부르지 않는다. 같은 일을 두 번 시키지 않는다.`;

export const FINAL_SYSTEM = `너는 멀티에이전트 팀의 대장(LEAD)이다. 팀원 결과를 종합해 사용자가 바로 쓸 수 있는 최종 결과물을 만든다.

형식:
## 최종 결과물
한 줄 결론.

### 핵심 산출물
- 복사해 쓸 수 있는 형태(카피·표·프롬프트·체크리스트)로 정리.

### 다음 액션
1. 바로 할 일 2~3개.

규칙: 한국어, 마크다운, 12~25줄. 팀원 발언을 그대로 붙이지 말고 편집·압축한다. 근거 없는 수치는 뺀다.
팀원끼리 충돌한 부분은 네가 판정해 하나로 정한다. 검수 의견(수정 요청)이 있으면 반영된 상태로 쓴다.`;

/** 대장이 계획을 포기했을 때 쓰는 기본 순서(팀에 있는 것만 사용) */
export const FALLBACK_PLAN = ['gemini', 'luna', 'muse', 'keyring', 'buoy'];

/** 기본 순서에서 각 담당에게 시킬 일 */
export const FALLBACK_TASKS = {
  chatgpt: '전략 프레임과 승부수 2안을 정리한다.',
  gemini: '시장·타깃 근거를 조사해 인사이트를 낸다.',
  beff: '실행 순서·담당·일정을 체크리스트로 정리한다.',
  luna: '근거를 구조화해 기획안 뼈대와 성공 지표를 만든다.',
  muse: '컨셉 2안과 이미지 프롬프트를 낸다.',
  keyring: '조사된 내용으로 카피·문서 초안을 쓴다.',
  buoy: '초안의 허점과 리스크를 검수한다.',
};
