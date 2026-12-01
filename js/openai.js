/**
 * openai.js — 호환용 진입점.
 *
 * 2.x 에서는 이 파일이 OpenAI 전용 클라이언트였습니다.
 * 3.0 부터 멀티 프로바이더 클라이언트는 `js/llm.js` 로 옮겼고,
 * 기존 import 경로(`./openai.js`)를 깨지 않도록 여기서 다시 내보냅니다.
 *
 *   import { chat, testKey, ApiError } from './llm.js';   // 새 코드
 *   import { chat, testKey, ApiError } from './openai.js'; // 기존 코드 그대로 동작
 */

export { chat, testKey, ApiError } from './llm.js';
