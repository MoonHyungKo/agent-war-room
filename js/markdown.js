/**
 * markdown.js — 의존성 없는 경량 마크다운 렌더러.
 *
 * 지원: 제목, 문단, 굵게/기울임/취소선, 인라인 코드, 코드블록(언어 표기),
 *       순서/비순서 목록, 표, 인용, 구분선, 링크, @멘션 하이라이트.
 * 스트리밍 중에도 안전하도록 "닫히지 않은 코드펜스"를 자동 보정합니다.
 *
 * 다른 렌더러(marked, markdown-it)로 바꾸고 싶다면 이 파일의
 * renderMarkdown() 시그니처만 유지하면 나머지 코드는 그대로 동작합니다.
 */

const ESC_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ESC_MAP[c]);

/** 저장소에서 온 색상 값을 #rrggbb 로 제한합니다(스타일 주입 방지). */
export function safeColor(c, fallback = '#8b8b96') {
  const v = String(c || '').trim();
  return /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(v) ? v : fallback;
}

/**
 * @param {string} src 마크다운 원문
 * @param {{agents?: Array<{name:string,color:string}>}} [opts]
 * @returns {string} HTML
 */
export function renderMarkdown(src, opts = {}) {
  if (src == null) return '';
  const agents = opts.agents || [];
  let text = String(src).replace(/\r\n?/g, '\n');

  // 1) 코드펜스 추출 (스트리밍 중 닫히지 않은 펜스 보정)
  const fences = [];
  if (((text.match(/```/g) || []).length % 2) === 1) text += '\n```';
  text = text.replace(/```([\w+#-]*)[ \t]*\n?([\s\S]*?)```/g, (_m, lang, code) => {
    fences.push({ lang: (lang || '').trim(), code });
    return `\u0000F${fences.length - 1}\u0000`;
  });

  // 인라인 @멘션 이름 사전
  const nameMap = new Map(agents.map((a) => [a.name, a]));

  const inline = (raw) => {
    let s = esc(raw);
    const codes = [];
    s = s.replace(/`([^`\n]+)`/g, (_m, c) => {
      codes.push(c);
      return `\u0001${codes.length - 1}\u0001`;
    });
    s = s.replace(/\*\*([^*]+?)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/__([^_]+?)__/g, '<strong>$1</strong>');
    s = s.replace(/(^|[\s(>])\*([^*\n]+?)\*(?=[\s).,!?:;]|$)/g, '$1<em>$2</em>');
    s = s.replace(/~~([^~]+?)~~/g, '<del>$1</del>');
    s = s.replace(
      /\[([^\]\n]+?)\]\(((?:https?:|mailto:)[^)\s]+)\)/g,
      '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>'
    );
    s = s.replace(/@([0-9A-Za-z가-힣_]+)/g, (m, name) => {
      const a = nameMap.get(name);
      if (!a) return m;
      const col = safeColor(a.color);
      return `<span class="mention" style="--mc:${col};--mb:${hexA(col, 0.14)}">@${name}</span>`;
    });
    s = s.replace(/\u0001(\d+)\u0001/g, (_m, i) => `<code>${codes[Number(i)]}</code>`);
    return s;
  };

  const lines = text.split('\n');
  const out = [];
  let i = 0;

  const isBlank = (l) => /^\s*$/.test(l);
  const isFenceLine = (l) => /^\u0000F\d+\u0000$/.test(l.trim());
  const isHeading = (l) => /^#{1,6}\s+\S/.test(l);
  const isHr = (l) => /^\s*([-*_])(\s*\1){2,}\s*$/.test(l);
  const isUl = (l) => /^\s*[-*+]\s+\S/.test(l);
  const isOl = (l) => /^\s*\d+[.)]\s+\S/.test(l);
  const isQuote = (l) => /^\s*>\s?/.test(l);
  const isTableSep = (l) => /^\s*\|?[\s:|-]*-[\s:|-]*\|[\s:|-]*$/.test(l) && l.includes('-');
  const isTableStart = (l, next) => l.includes('|') && next != null && isTableSep(next);

  const splitRow = (l) =>
    l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());

  while (i < lines.length) {
    const line = lines[i];

    if (isBlank(line)) { i++; continue; }

    // ---- 코드블록 ----
    if (isFenceLine(line)) {
      const idx = Number(line.trim().slice(2, -1));
      const f = fences[idx] || { lang: '', code: '' };
      out.push(
        `<div class="code"><div class="code-head"><span>${esc(f.lang || 'text')}</span>`
        + '<button type="button" class="code-copy" data-code-copy>복사</button></div>'
        + `<pre tabindex="0" aria-label="${esc(f.lang || 'text')} 코드"><code>${esc(f.code.replace(/\n$/, ''))}</code></pre></div>`
      );
      i++;
      continue;
    }

    // ---- 제목 ----
    const h = line.match(/^(#{1,6})\s+(.*)$/);
    if (h) {
      const lv = Math.min(h[1].length, 4);
      out.push(`<h${lv}>${inline(h[2].trim())}</h${lv}>`);
      i++;
      continue;
    }

    // ---- 구분선 ----
    if (isHr(line)) { out.push('<hr />'); i++; continue; }

    // ---- 표 ----
    if (isTableStart(line, lines[i + 1])) {
      const head = splitRow(line);
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].includes('|') && !isBlank(lines[i])) {
        rows.push(splitRow(lines[i]));
        i++;
      }
      const thead = `<thead><tr>${head.map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead>`;
      const tbody = rows.length
        ? `<tbody>${rows
            .map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`)
            .join('')}</tbody>`
        : '';
      // 가로로 넘치는 표는 키보드로도 스크롤할 수 있게 포커스를 받습니다.
      out.push(`<div class="table-wrap" tabindex="0" role="group" aria-label="표 (가로로 스크롤 가능)"><table>${thead}${tbody}</table></div>`);
      continue;
    }

    // ---- 인용 ----
    if (isQuote(line)) {
      const buf = [];
      while (i < lines.length && isQuote(lines[i])) {
        buf.push(lines[i].replace(/^\s*>\s?/, ''));
        i++;
      }
      out.push(`<blockquote>${inline(buf.join('\n')).replace(/\n/g, '<br />')}</blockquote>`);
      continue;
    }

    // ---- 목록 ----
    if (isUl(line) || isOl(line)) {
      const ordered = isOl(line);
      const items = [];
      while (i < lines.length) {
        const l = lines[i];
        if (isBlank(l)) {
          // 목록 중간의 한 줄 공백은 허용, 다음 줄이 목록이 아니면 종료
          const nx = lines[i + 1];
          if (nx != null && ((ordered && isOl(nx)) || (!ordered && isUl(nx)))) { i++; continue; }
          break;
        }
        if (ordered && isOl(l)) items.push(l.replace(/^\s*\d+[.)]\s+/, ''));
        else if (!ordered && isUl(l)) items.push(l.replace(/^\s*[-*+]\s+/, ''));
        else if (/^\s{2,}\S/.test(l) && items.length) items[items.length - 1] += '\n' + l.trim();
        else break;
        i++;
      }
      const tag = ordered ? 'ol' : 'ul';
      let isTask = false;
      const html = items
        .map((t) => {
          const task = t.match(/^\[( |x|X)\]\s+([\s\S]*)$/);
          if (task) {
            isTask = true;
            const done = task[1].toLowerCase() === 'x';
            return `<li class="task${done ? ' done' : ''}"><span class="tick" aria-hidden="true">${done ? '✓' : ''}</span><span>${inline(task[2]).replace(/\n/g, '<br />')}</span></li>`;
          }
          return `<li>${inline(t).replace(/\n/g, '<br />')}</li>`;
        })
        .join('');
      out.push(`<${tag}${isTask ? ' class="tasks"' : ''}>${html}</${tag}>`);
      continue;
    }

    // ---- 문단 ----
    const buf = [];
    while (
      i < lines.length &&
      !isBlank(lines[i]) &&
      !(buf.length && (isHeading(lines[i]) || isFenceLine(lines[i]) || isHr(lines[i]) ||
        isUl(lines[i]) || isOl(lines[i]) || isQuote(lines[i]) || isTableStart(lines[i], lines[i + 1])))
    ) {
      buf.push(lines[i]);
      i++;
    }
    if (buf.length) out.push(`<p>${inline(buf.join('\n')).replace(/\n/g, '<br />')}</p>`);
  }

  return out.join('\n');
}

/** #rrggbb → rgba() */
export function hexA(hex, alpha = 1) {
  const m = /^#?([a-f\d]{3}|[a-f\d]{6})$/i.exec(String(hex || '').trim());
  if (!m) return `rgba(124,108,255,${alpha})`;
  let h = m[1];
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const n = parseInt(h, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}
