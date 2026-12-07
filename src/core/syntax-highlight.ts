// Pure TypeScript syntax highlighters for Spacebox JSON and MediaWiki wikitext / PortableInfobox XML.
// Zero DOM or Three.js imports so Vitest runs directly.

/**
 * Escapes text for HTML text and quoted attribute values. Accepts any value because mod JSON is not type-checked:
 * a field the editor expects to be a number can hold a string with markup.
 */
export function escapeHtml(s: unknown): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Highlights JSON (including loose JSON comments) into colorized inline HTML spans
 * suited for dark CAD surfaces. Preserves exact character positions and whitespace.
 */
export function highlightJsonHtml(src: string): string {
  // Single-pass tokenizer so replacements never corrupt previously emitted HTML spans.
  const tokenRe =
    /(\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$))|("(?:\\[\s\S]|[^"\\\r\n])*"?)(\s*:)?|\b(true|false)\b|\b(null)\b|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|([{}[\],:])/g;

  let out = '';
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = tokenRe.exec(src)) !== null) {
    if (m.index > last) out += escapeHtml(src.slice(last, m.index));
    const [full, comment, str, colon, bool, nul, num, punct] = m;
    if (comment) {
      out += `<span class="hl-cmt" style="color:#6b7280;font-style:italic;">${escapeHtml(comment)}</span>`;
    } else if (str) {
      if (colon) {
        out += `<span class="hl-key" style="color:#7dd3fc;">${escapeHtml(str)}</span><span class="hl-pun" style="color:#94a3b8;">${escapeHtml(colon)}</span>`;
      } else {
        out += `<span class="hl-str" style="color:#f6ad7b;">${escapeHtml(str)}</span>`;
      }
    } else if (bool) {
      out += `<span class="hl-bool" style="color:#c4b5fd;font-weight:600;">${escapeHtml(bool)}</span>`;
    } else if (nul) {
      out += `<span class="hl-null" style="color:#fca5a5;font-weight:600;">${escapeHtml(nul)}</span>`;
    } else if (num) {
      out += `<span class="hl-num" style="color:#86efac;">${escapeHtml(num)}</span>`;
    } else if (punct) {
      out += `<span class="hl-pun" style="color:#94a3b8;">${escapeHtml(punct)}</span>`;
    } else {
      out += escapeHtml(full);
    }
    last = m.index + full.length;
  }
  if (last < src.length) out += escapeHtml(src.slice(last));
  return out;
}

function highlightWikiInline(line: string): string {
  // Single-pass inline MediaWiki + XML tag tokenizer
  const inlineRe =
    /(\{\{\{[^}]+\}\}\}|\{\{[^{}|\n]+|\}\})|(\[\[(?:Category|File):[^\]]+\]\])|(\[\[[^\]]+\]\])|('''[^'\n]+''')|(<\/?[a-zA-Z][\w:-]*(?:\s+[^<>]*)?\/?>)/g;
  let out = '';
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = inlineRe.exec(line)) !== null) {
    if (m.index > last) out += escapeHtml(line.slice(last, m.index));
    const [full, tpl, specialLink, link, bold, xmlTag] = m;
    if (tpl) {
      out += `<span class="hl-tpl" style="color:#c084fc;font-weight:600;">${escapeHtml(tpl)}</span>`;
    } else if (specialLink) {
      out += `<span class="hl-cat" style="color:#34d399;">${escapeHtml(specialLink)}</span>`;
    } else if (link) {
      out += `<span class="hl-lnk" style="color:#93c5fd;">${escapeHtml(link)}</span>`;
    } else if (bold) {
      out += `<span class="hl-bld" style="color:#fbbf24;font-weight:600;">${escapeHtml(bold)}</span>`;
    } else if (xmlTag) {
      out += `<span class="hl-tag" style="color:#f472b6;">${escapeHtml(xmlTag)}</span>`;
    } else {
      out += escapeHtml(full);
    }
    last = m.index + full.length;
  }
  if (last < line.length) out += escapeHtml(line.slice(last));
  return out;
}

/**
 * Highlights MediaWiki wikitext and PortableInfobox XML into colorized HTML spans.
 */
export function highlightWikitextHtml(src: string): string {
  return src
    .split('\n')
    .map((rawLine) => {
      const hasCr = rawLine.endsWith('\r');
      const line = hasCr ? rawLine.slice(0, -1) : rawLine;
      const cr = hasCr ? '\r' : '';
      // Headings: == Heading == or === Subheading ===
      if (/^\s*={2,6}.+={2,6}\s*$/.test(line)) {
        return `<span class="hl-hdr" style="color:#60a5fa;font-weight:700;">${escapeHtml(line)}</span>${cr}`;
      }
      // Template parameter lines: | Param = value
      const paramMatch = /^(\s*\|\s*)([\w\s-]+?)(\s*=\s*)(.*)$/.exec(line);
      if (paramMatch) {
        const [, pipe, key, eq, val] = paramMatch;
        return (
          `<span class="hl-pun" style="color:#94a3b8;">${escapeHtml(pipe!)}</span>` +
          `<span class="hl-key" style="color:#38bdf8;font-weight:600;">${escapeHtml(key!)}</span>` +
          `<span class="hl-pun" style="color:#94a3b8;">${escapeHtml(eq!)}</span>` +
          highlightWikiInline(val!) +
          cr
        );
      }
      // Wikitable headers / borders: {| , |- , |} , ! Header
      if (/^\s*(\{\||\|-|\|\}|!)/.test(line)) {
        return `<span class="hl-tbl" style="color:#a78bfa;">${highlightWikiInline(line)}</span>${cr}`;
      }
      // Bullet items: * ...
      const bulletMatch = /^(\s*\*+\s+)(.*)$/.exec(line);
      if (bulletMatch) {
        return `<span class="hl-bul" style="color:#f59e0b;font-weight:700;">${escapeHtml(bulletMatch[1]!)}</span>${highlightWikiInline(bulletMatch[2]!)}${cr}`;
      }
      return `${highlightWikiInline(line)}${cr}`;
    })
    .join('\n');
}
