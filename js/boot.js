/**
 * boot.js — 첫 페인트 전에 실행되는 작은 동기 스크립트(CSP 때문에 인라인 대신 파일로 둡니다).
 *  1) 저장된 테마를 먼저 적용해 깜빡임을 막고
 *  2) 웹폰트(Pretendard)를 렌더링을 막지 않게 비동기로 불러옵니다(실패하면 시스템 폰트).
 */
(function () {
  try {
    var s = JSON.parse(localStorage.getItem('awr.v2') || 'null');
    if (s && s.settings && s.settings.theme === 'light') document.documentElement.dataset.theme = 'light';
  } catch (e) { /* noop */ }
  var link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = 'https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css';
  link.crossOrigin = 'anonymous';
  document.head.appendChild(link);
}());
