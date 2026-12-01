import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderMarkdown, safeColor } from '../../js/markdown.js';

test('HTML 은 이스케이프된다(XSS 방지)', () => {
  const html = renderMarkdown('<img src=x onerror=alert(1)> **굵게** <script>alert(1)</script>');
  assert.doesNotMatch(html, /<img|<script/);
  assert.match(html, /&lt;img/);
  assert.match(html, /<strong>굵게<\/strong>/);
});

test('링크는 http(s)/mailto 만, 새 창 + noopener', () => {
  assert.match(renderMarkdown('[a](https://x.com)'), /<a href="https:\/\/x\.com" target="_blank" rel="noopener noreferrer">a<\/a>/);
  assert.doesNotMatch(renderMarkdown('[a](javascript:alert(1))'), /<a /);
});

test('스트리밍 중 닫히지 않은 코드펜스도 코드로', () => {
  const html = renderMarkdown('```js\nconst a = 1 < 2');
  assert.match(html, /class="code"/);
  assert.match(html, /<pre tabindex="0"[^>]*><code>const a = 1 &lt; 2<\/code><\/pre>/);
});

test('체크리스트 · 표(가로 스크롤 그룹) · @멘션 색 정화', () => {
  const html = renderMarkdown('- [x] 끝\n- [ ] 할 일\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n@키링 안녕', { agents: [{ name: '키링', color: 'red;background:url(x)' }] });
  assert.match(html, /<li class="task done">/);
  assert.match(html, /class="table-wrap" tabindex="0" role="group"/);
  assert.match(html, /--mc:#8b8b96/);
  assert.doesNotMatch(html, /url\(x\)/);
});

test('safeColor 는 #hex 만 통과', () => {
  assert.equal(safeColor('#abc'), '#abc');
  assert.equal(safeColor('#a1b2c3'), '#a1b2c3');
  assert.equal(safeColor('red', '#000000'), '#000000');
  assert.equal(safeColor('#12345g', '#000000'), '#000000');
});
