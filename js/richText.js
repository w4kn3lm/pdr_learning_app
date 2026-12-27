export function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function escapeAttr(str) {
  return esc(str).replace(/'/g, '&#39;');
}

export function expandCodeRange(startCode, endCode, kind, visualsByKey) {
  const sParts = startCode.split('.');
  const eParts = endCode.split('.');
  if (sParts.length !== eParts.length || sParts.length < 2) return [];
  const prefix = sParts.slice(0, -1).join('.');
  if (prefix !== eParts.slice(0, -1).join('.')) return [];

  const from = parseInt(sParts[sParts.length - 1], 10);
  const to = parseInt(eParts[eParts.length - 1], 10);
  if (!Number.isFinite(from) || !Number.isFinite(to) || to < from || to - from > 40) {
    return [];
  }

  const found = [];
  for (let n = from; n <= to; n++) {
    const code = `${prefix}.${n}`;
    if (!visualsByKey || visualsByKey.has(`${kind}:${code}`)) {
      found.push(code);
    }
  }
  return found;
}

const CODE_TOKEN = '\\d+\\.\\d+(?:\\.\\d+)?';
const RANGE_OR_CODE = `${CODE_TOKEN}(?:\\s*[–—-]\\s*${CODE_TOKEN})?`;
const LIST_TAIL = `(?:\\s*(?:,|і|й|та|або)\\s*${RANGE_OR_CODE})*`;

const SIGN_PHRASE_RE = new RegExp(
  `((?:дорожн[а-яіїєґ']*\\s+)?(?:знак(?:ом|а|у|и|ів|ами|ах|ові|е)?|табличк(?:а|и|ою|у|е|ам|ами|ах)?))(\\s*)(${RANGE_OR_CODE}${LIST_TAIL})`,
  'giu'
);

const MARKING_PHRASE_RE = new RegExp(
  `((?:(?:горизонтальн|вертикальн)[а-яіїєґ']*\\s+)?розмітк(?:а|и|ою|у|е)?)(\\s*)(${RANGE_OR_CODE}${LIST_TAIL})`,
  'giu'
);

const DISABILITY_SIGN_RE = /((?:[«"“]|&laquo;|&ldquo;|&quot;)Водій з інвалідністю(?:[»"”]|&raquo;|&rdquo;|&quot;))/giu;
const WARNING_TRIANGLE_RE = /(знак(?:ом|а|у|и|ів|ами)?\s+аварійної\s+зупинки)/giu;

const TOKEN_SPLIT_RE = new RegExp(
  `(${CODE_TOKEN}(?:\\s*[–—-]\\s*${CODE_TOKEN})?)`,
  'g'
);

function buildCodeButton(rawToken, kind, visualsByKey) {
  const dashMatch = rawToken.match(/^(\d+\.\d+(?:\.\d+)?)\s*[–—-]\s*(\d+\.\d+(?:\.\d+)?)$/);
  if (dashMatch) {
    const [, startCode, endCode] = dashMatch;
    const expanded = expandCodeRange(startCode, endCode, kind, visualsByKey);
    if (expanded.length === 0) return rawToken;
    if (expanded.length === 1) {
      return `<button type="button" class="inline-ref" data-ref-kind="${kind}" data-ref-code="${escapeAttr(expanded[0])}">${rawToken}</button>`;
    }
    return `<button type="button" class="inline-ref" data-ref-kind="${kind}" data-ref-codes="${escapeAttr(expanded.join(','))}">${rawToken}</button>`;
  }

  const key = `${kind}:${rawToken}`;
  if (visualsByKey && !visualsByKey.has(key)) {
    return rawToken;
  }
  return `<button type="button" class="inline-ref" data-ref-kind="${kind}" data-ref-code="${escapeAttr(rawToken)}">${rawToken}</button>`;
}

function linkifyCodeTail(tail, kind, visualsByKey) {
  return tail.replace(TOKEN_SPLIT_RE, (token) => buildCodeButton(token, kind, visualsByKey));
}

function replaceWithPlaceholders(text, re, replacer, store) {
  return text.replace(re, (...args) => {
    const out = replacer(...args);
    const full = args[0];
    if (out === full) return full;
    const token = `\u0000REF${store.length}\u0000`;
    store.push(out);
    return token;
  });
}

function linkifyEscapedSegment(escapedText, visualsByKey) {
  if (!escapedText) return '';
  const store = [];
  let s = escapedText;

  // 1. Special named signs first so "знак аварійної зупинки" stays unified
  if (!visualsByKey || visualsByKey.has('special:warning-triangle')) {
    s = replaceWithPlaceholders(
      s,
      WARNING_TRIANGLE_RE,
      (full) =>
        `<button type="button" class="inline-ref" data-ref-kind="special" data-ref-code="warning-triangle">${full}</button>`,
      store
    );
  }

  if (!visualsByKey || visualsByKey.has('special:disability')) {
    s = replaceWithPlaceholders(
      s,
      DISABILITY_SIGN_RE,
      (full) =>
        `<button type="button" class="inline-ref" data-ref-kind="special" data-ref-code="disability">${full}</button>`,
      store
    );
  }

  // 2. Road markings (before generic sign codes so context stays exact)
  s = replaceWithPlaceholders(
    s,
    MARKING_PHRASE_RE,
    (full, lead, space, tail) => {
      const linkedTail = linkifyCodeTail(tail, 'marking', visualsByKey);
      if (linkedTail === tail) return full;
      return `${lead}${space}${linkedTail}`;
    },
    store
  );

  // 3. Signs & additional tables (allowing optional missing space like "Знак1.1")
  s = replaceWithPlaceholders(
    s,
    SIGN_PHRASE_RE,
    (full, lead, space, tail) => {
      const linkedTail = linkifyCodeTail(tail, 'sign', visualsByKey);
      if (linkedTail === tail) return full;
      return `${lead}${space}${linkedTail}`;
    },
    store
  );

  // Restore placeholders (may be nested? No, placeholders prevent double-wrapping)
  return s.replace(/\u0000REF(\d+)\u0000/g, (_, idx) => store[Number(idx)] ?? '');
}

/**
 * Safely escapes plain text and turns recognized sign/marking/table/special-sign
 * references into clickable inline buttons.
 */
export function linkifyVisualRefs(plainText, visualsByKey) {
  if (!plainText) return '';
  return linkifyEscapedSegment(esc(plainText), visualsByKey);
}

/**
 * Enhances already-sanitized MVS HTML by linkifying plain-text references ONLY
 * in text nodes outside HTML tags and outside existing <button> elements.
 */
export function linkifyRefsInHtml(html, visualsByKey) {
  if (!html) return '';
  const parts = String(html).split(/(<[^>]+>)/g);
  let insideButton = 0;

  return parts
    .map((part) => {
      if (part.startsWith('<')) {
        if (/^<button\b/i.test(part)) insideButton += 1;
        else if (/^<\/button>/i.test(part) && insideButton > 0) insideButton -= 1;
        return part;
      }
      if (insideButton > 0) return part;
      return linkifyEscapedSegment(part, visualsByKey);
    })
    .join('');
}
