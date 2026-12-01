import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

class MemStorage {
  constructor() { this.m = new Map(); }
  getItem(k) { return this.m.has(k) ? this.m.get(k) : null; }
  setItem(k, v) { this.m.set(k, String(v)); }
  removeItem(k) { this.m.delete(k); }
}
globalThis.localStorage = new MemStorage();
globalThis.sessionStorage = new MemStorage();
const store = await import('../../js/store.js');

beforeEach(() => { globalThis.localStorage = new MemStorage(); globalThis.sessionStorage = new MemStorage(); });

test('빈 저장소 → 기본 8인 팀 · 채널 3개 · 데모', () => {
  const s = store.load();
  assert.equal(s.agents.length, 8);
  assert.equal(s.channels.length, 3);
  assert.equal(s.settings.demo, true);
  assert.equal(s.settings.reviewLoop, true);
});

test('3.0 데이터 → 8인 팀 이관(키·호칭·사용자 모델 보존)', () => {
  localStorage.setItem('awr.v2', JSON.stringify({
    version: 2,
    settings: { apiKey: 'sk-old' },
    agents: [
      { id: 'captain', name: '캡틴', roleKo: '대장 · 오케스트레이터', model: 'gpt-6.2-sol' },
      { id: 'writer', name: '라이터', roleKo: '카피 · 문서', model: 'gpt-4o' },
      { id: 'mine', name: '내에이전트', roleKo: '직접 추가' },
    ],
    channels: [{ id: 'ch_ops', name: '지휘실', mode: 'ops', messages: [{ id: 'a', role: 'agent', agentId: 'writer', text: '@캡틴 확인' }] }],
  }));
  const s = store.load();
  assert.equal(s.settings.providers.openai.apiKey, 'sk-old');
  assert.equal(s.agents[0].id, 'claude');
  assert.equal(s.agents.find((a) => a.id === 'keyring').model, 'gpt-4o', '사용자가 바꾼 모델 유지');
  assert.ok(s.agents.some((a) => a.id === 'mine'), '직접 추가한 에이전트 유지');
  const m = s.channels.find((c) => c.id === 'ch_ops').messages[0];
  assert.equal(m.agentId, 'keyring');
  assert.equal(m.text, '@클로드 확인');
});

test("키 보관 '이 탭에서만' → localStorage 에 키가 남지 않는다", () => {
  const s = store.load();
  s.settings.providers.anthropic.apiKey = 'sk-ant-secret';
  s.settings.keyStorage = 'session';
  store.save(s);
  assert.doesNotMatch(localStorage.getItem('awr.v2'), /sk-ant-secret/);
  assert.match(sessionStorage.getItem('awr.keys'), /sk-ant-secret/);
  const again = store.load();
  assert.equal(again.settings.providers.anthropic.apiKey, 'sk-ant-secret');
  again.settings.keyStorage = 'local';
  store.save(again);
  assert.match(localStorage.getItem('awr.v2'), /sk-ant-secret/);
  assert.equal(sessionStorage.getItem('awr.keys'), null);
});

test("실행 중 임시 필드('_')와 스트리밍 플래그는 저장하지 않는다", () => {
  const s = store.load();
  const ch = s.channels[0];
  Object.assign(ch, { _busy: true, _lastFiles: [{ text: 'ATTACH_SECRET' }], _run: { x: 1 } });
  ch.messages.push({ id: 'x', role: 'agent', text: 't', streaming: true });
  store.save(s);
  const raw = localStorage.getItem('awr.v2');
  assert.doesNotMatch(raw, /ATTACH_SECRET|_busy|_run|"streaming"/);
});

test('백업: 키 제외 내보내기 · 가져오면 현재 키 유지 · 잘못된 파일 거부', () => {
  const s = store.load();
  s.settings.providers.openai.apiKey = 'sk-keep';
  s.channels[0].memory = { text: '요약', uptoId: 'm1', count: 3 };
  const json = store.exportBackup(s);
  assert.doesNotMatch(json, /sk-keep/);
  const next = store.importBackup(json, s.settings);
  assert.equal(next.settings.providers.openai.apiKey, 'sk-keep');
  assert.equal(next.channels[0].memory.text, '요약');
  assert.throws(() => store.importBackup('{"a":1}'), /백업 파일이 아닙니다/);
  assert.throws(() => store.importBackup('not json'), /JSON/);
});

test('addUsage 는 채널·에이전트별로 합산', () => {
  const ch = store.newChannel({ name: 't' });
  store.addUsage(ch, 'gemini', { in: 10, out: 5, model: 'gemini-4-neon' });
  store.addUsage(ch, 'gemini', { in: 1, out: 1 });
  assert.deepEqual(ch.usage.byAgent.gemini, { calls: 2, in: 11, out: 6, model: 'gemini-4-neon' });
  assert.equal(ch.usage.calls, 2);
});
