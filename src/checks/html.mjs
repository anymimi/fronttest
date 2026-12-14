/**
 * Dependency-free, regex-based HTML extraction for the deterministic checks.
 * Not a full HTML parser: it extracts just the signals the checks need from a
 * serialized document (e.g. Playwright `page.content()` or a fetched body).
 * Comments are removed and <script>/<style>/<template>/<textarea> bodies are
 * blanked so markup inside them never produces false positives.
 */

const ATTR_RE = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
const TAG_RE = /<([a-zA-Z][a-zA-Z0-9:-]*)(\s(?:[^>"']|"[^"]*"|'[^']*')*)?\/?>/g;

const NAMED_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', '#39': "'" };

export function decodeEntities(text) {
  if (!text) return '';
  return String(text).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+[0-9]*);/gi, (match, body) => {
    const lower = body.toLowerCase();
    if (lower.startsWith('#x')) {
      const code = parseInt(lower.slice(2), 16);
      return Number.isFinite(code) && code <= 0x10ffff ? String.fromCodePoint(code) : match;
    }
    if (lower.startsWith('#')) {
      const code = parseInt(lower.slice(1), 10);
      return Number.isFinite(code) && code <= 0x10ffff ? String.fromCodePoint(code) : match;
    }
    return NAMED_ENTITIES[lower] ?? match;
  });
}

/** Parse a tag's attribute string into a lower-cased-name map (first wins). */
export function parseAttributes(attrText) {
  const attrs = {};
  if (!attrText) return attrs;
  ATTR_RE.lastIndex = 0;
  let match;
  while ((match = ATTR_RE.exec(attrText)) !== null) {
    const name = match[1].toLowerCase();
    if (name in attrs) continue;
    const raw = match[2] ?? match[3] ?? match[4] ?? '';
    attrs[name] = decodeEntities(raw);
  }
  return attrs;
}

function blankRawText(html) {
  return html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|template|textarea)\b([^>]*)>[\s\S]*?<\/\1\s*>/gi, '<$1$2></$1>');
}

function textContent(fragment) {
  return decodeEntities(String(fragment).replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
}

const RESOURCE_ATTRS = {
  script: ['src'],
  img: ['src', 'srcset'],
  iframe: ['src'],
  frame: ['src'],
  video: ['src', 'poster'],
  audio: ['src'],
  source: ['src', 'srcset'],
  track: ['src'],
  embed: ['src'],
  object: ['data'],
  input: ['src'],
};

function srcsetUrls(value) {
  return String(value)
    .split(',')
    .map((part) => part.trim().split(/\s+/)[0])
    .filter(Boolean);
}

/**
 * @param {string} html
 * @returns {{
 *   hasHtmlTag: boolean, lang: string|null, title: string|null, titleCount: number,
 *   metas: Record<string,string>[], metaDescription: string|null, viewportMeta: string|null,
 *   robots: string|null, canonicals: string[], baseHref: string|null,
 *   h1Count: number, h1Texts: string[], ids: string[],
 *   links: {href: string, rel: string, tag: string}[],
 *   resources: {tag: string, attr: string, url: string, rel?: string}[],
 * }}
 */
export function parseHtml(html) {
  const source = blankRawText(String(html || ''));
  // <title> inside inline SVG is not the document title.
  const withoutSvg = source.replace(/<svg\b[\s\S]*?<\/svg\s*>/gi, '');

  const result = {
    hasHtmlTag: false,
    lang: null,
    title: null,
    titleCount: 0,
    metas: [],
    metaDescription: null,
    viewportMeta: null,
    robots: null,
    canonicals: [],
    baseHref: null,
    h1Count: 0,
    h1Texts: [],
    ids: [],
    links: [],
    resources: [],
  };

  const titles = [...withoutSvg.matchAll(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/gi)];
  result.titleCount = titles.length;
  if (titles.length > 0) result.title = textContent(titles[0][1]);

  for (const match of withoutSvg.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1\s*>/gi)) {
    result.h1Texts.push(textContent(match[1]));
  }
  // Count opening tags too, so an unclosed <h1> still counts.
  result.h1Count = Math.max(result.h1Texts.length, (withoutSvg.match(/<h1(?=[\s>/])/gi) || []).length);

  const ids = new Set();
  TAG_RE.lastIndex = 0;
  let match;
  while ((match = TAG_RE.exec(source)) !== null) {
    const tag = match[1].toLowerCase();
    const attrs = parseAttributes(match[2] || '');
    if (attrs.id) ids.add(attrs.id);
    if (tag === 'a' && attrs.name) ids.add(attrs.name);

    switch (tag) {
      case 'html':
        if (!result.hasHtmlTag) {
          result.hasHtmlTag = true;
          result.lang = attrs.lang !== undefined ? attrs.lang.trim() : null;
        }
        break;
      case 'base':
        if (result.baseHref === null && attrs.href) result.baseHref = attrs.href.trim();
        break;
      case 'meta': {
        result.metas.push(attrs);
        const name = (attrs.name || '').toLowerCase();
        if (name === 'description' && result.metaDescription === null) result.metaDescription = (attrs.content ?? '').trim();
        if (name === 'viewport' && result.viewportMeta === null) result.viewportMeta = (attrs.content ?? '').trim();
        if (name === 'robots' && result.robots === null) result.robots = (attrs.content ?? '').trim();
        break;
      }
      case 'link': {
        const rel = (attrs.rel || '').toLowerCase().split(/\s+/).filter(Boolean);
        if (rel.includes('canonical') && attrs.href !== undefined) result.canonicals.push(attrs.href.trim());
        if (attrs.href && (rel.includes('stylesheet') || rel.includes('icon') || rel.includes('preload') || rel.includes('modulepreload') || rel.includes('manifest'))) {
          result.resources.push({ tag, attr: 'href', url: attrs.href.trim(), rel: rel.join(' ') });
        }
        break;
      }
      case 'a':
      case 'area':
        if (attrs.href !== undefined) result.links.push({ href: attrs.href.trim(), rel: (attrs.rel || '').toLowerCase(), tag });
        break;
      default:
        break;
    }

    const resourceAttrs = RESOURCE_ATTRS[tag];
    if (resourceAttrs) {
      for (const attr of resourceAttrs) {
        if (!attrs[attr]) continue;
        const urls = attr === 'srcset' ? srcsetUrls(attrs[attr]) : [attrs[attr].trim()];
        for (const url of urls) result.resources.push({ tag, attr, url });
      }
    }
  }
  result.ids = [...ids];
  return result;
}
