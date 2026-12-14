/**
 * SEO / document metadata check: <title>, meta description, <html lang>,
 * single <h1>, canonical, viewport meta. PURE: works on the page HTML.
 */

import { parseHtml } from './html.mjs';
import { makeIssue, safeUrl, tr } from './util.mjs';

export const SEO_DEFAULTS = Object.freeze({ maxTitleLength: 70, maxDescriptionLength: 160 });

const LANG_RE = /^[a-z]{2,3}(?:-[a-z0-9]{1,8})*$/i;

function isHtmlPage(page) {
  const type = page.contentType ?? page.headers?.['content-type'] ?? null;
  if (type && !/html/i.test(type)) return false;
  if (typeof page.status === 'number' && (page.status >= 400 || (page.status >= 300 && page.status < 400))) return false;
  return Boolean(page.dom || (typeof page.html === 'string' && page.html.trim() !== ''));
}

/**
 * @param {{url: string, status?: number|null, viewport?: string|null, contentType?: string|null,
 *   headers?: Record<string,string>, html?: string, dom?: object}} page
 * @param {{t?: Function, maxTitleLength?: number, maxDescriptionLength?: number}} [options]
 */
export function checkSeo(page, options = {}) {
  const { t } = options;
  const maxTitle = options.maxTitleLength ?? SEO_DEFAULTS.maxTitleLength;
  const maxDescription = options.maxDescriptionLength ?? SEO_DEFAULTS.maxDescriptionLength;
  const issues = [];
  if (!page || !isHtmlPage(page)) return issues;
  const dom = page.dom || parseHtml(page.html);
  const add = (issue) => issues.push(makeIssue({ category: 'seo', page: page.url, viewport: page.viewport ?? null, ...issue }));
  const noindex = /\bnoindex\b/i.test(dom.robots || '') || /\bnoindex\b/i.test(page.headers?.['x-robots-tag'] || '');

  // <title>
  if (!dom.title) {
    add({
      rule: 'seo/missing-title',
      severity: 'serious',
      message: tr(t, 'checks.seo.missingTitle.message', null, 'Page has no <title> (or it is empty)'),
      evidence: dom.titleCount > 0 ? '<title></title>' : 'no <title> element',
      suggestion: tr(t, 'checks.seo.missingTitle.suggestion', null, 'Add a unique, descriptive <title> to every page.'),
    });
  } else if (dom.title.length > maxTitle) {
    add({
      rule: 'seo/long-title',
      severity: 'minor',
      message: tr(t, 'checks.seo.longTitle.message', { max: maxTitle }, 'Title is longer than {max} characters and may be truncated in search results'),
      evidence: `${dom.title.length} chars: ${dom.title}`,
      suggestion: tr(t, 'checks.seo.longTitle.suggestion', null, 'Shorten the title and put the most important words first.'),
    });
  }
  if (dom.titleCount > 1) {
    add({
      rule: 'seo/multiple-titles',
      severity: 'minor',
      message: tr(t, 'checks.seo.multipleTitles.message', null, 'Document contains more than one <title>'),
      evidence: `${dom.titleCount} <title> elements`,
      suggestion: tr(t, 'checks.seo.multipleTitles.suggestion', null, 'Keep exactly one <title> in <head>.'),
    });
  }

  // meta description
  if (!noindex) {
    if (!dom.metaDescription) {
      add({
        rule: 'seo/missing-description',
        severity: 'moderate',
        message: tr(t, 'checks.seo.missingDescription.message', null, 'Page has no meta description'),
        evidence: dom.metaDescription === '' ? '<meta name="description" content="">' : 'no <meta name="description">',
        suggestion: tr(t, 'checks.seo.missingDescription.suggestion', null, 'Add <meta name="description" content="…"> summarising the page.'),
      });
    } else if (dom.metaDescription.length > maxDescription) {
      add({
        rule: 'seo/long-description',
        severity: 'minor',
        message: tr(t, 'checks.seo.longDescription.message', { max: maxDescription }, 'Meta description is longer than {max} characters'),
        evidence: `${dom.metaDescription.length} chars`,
        suggestion: tr(t, 'checks.seo.longDescription.suggestion', null, 'Keep the description concise (about 50–160 characters).'),
      });
    }
  }

  // <html lang>
  if (!dom.lang) {
    add({
      rule: 'seo/missing-lang',
      severity: 'serious',
      message: tr(t, 'checks.seo.missingLang.message', null, '<html> element has no lang attribute'),
      evidence: dom.hasHtmlTag ? (dom.lang === '' ? '<html lang="">' : '<html> without lang') : 'no <html> element',
      suggestion: tr(t, 'checks.seo.missingLang.suggestion', null, 'Set <html lang="…"> to the page language (e.g. "en", "zh-TW").'),
    });
  } else if (!LANG_RE.test(dom.lang)) {
    add({
      rule: 'seo/invalid-lang',
      severity: 'moderate',
      message: tr(t, 'checks.seo.invalidLang.message', null, '<html lang> is not a valid language tag'),
      evidence: `lang="${dom.lang}"`,
      suggestion: tr(t, 'checks.seo.invalidLang.suggestion', null, 'Use a BCP 47 language tag such as "en" or "zh-TW".'),
    });
  }

  // <h1>
  if (dom.h1Count === 0) {
    add({
      rule: 'seo/missing-h1',
      severity: 'moderate',
      message: tr(t, 'checks.seo.missingH1.message', null, 'Page has no <h1> heading'),
      evidence: 'no <h1> element',
      suggestion: tr(t, 'checks.seo.missingH1.suggestion', null, 'Add one <h1> that describes the main content.'),
    });
  } else if (dom.h1Count > 1) {
    add({
      rule: 'seo/multiple-h1',
      severity: 'minor',
      message: tr(t, 'checks.seo.multipleH1.message', null, 'Page has more than one <h1>'),
      evidence: `${dom.h1Count} <h1>: ${dom.h1Texts.slice(0, 5).join(' | ')}`,
      suggestion: tr(t, 'checks.seo.multipleH1.suggestion', null, 'Keep a single <h1> and use <h2>–<h6> for sections.'),
    });
  }

  // canonical
  if (!noindex) {
    if (dom.canonicals.length === 0) {
      add({
        rule: 'seo/missing-canonical',
        severity: 'minor',
        message: tr(t, 'checks.seo.missingCanonical.message', null, 'Page has no canonical link'),
        evidence: 'no <link rel="canonical">',
        suggestion: tr(t, 'checks.seo.missingCanonical.suggestion', null, 'Add <link rel="canonical" href="…"> with the preferred URL.'),
      });
    } else {
      const distinct = [...new Set(dom.canonicals)];
      if (distinct.length > 1) {
        add({
          rule: 'seo/multiple-canonicals',
          severity: 'moderate',
          message: tr(t, 'checks.seo.multipleCanonicals.message', null, 'Page declares conflicting canonical URLs'),
          evidence: distinct.join(' | '),
          suggestion: tr(t, 'checks.seo.multipleCanonicals.suggestion', null, 'Keep exactly one canonical link.'),
        });
      }
      const canonical = dom.canonicals[0];
      const resolved = canonical ? safeUrl(canonical, page.url) : null;
      if (!resolved || (resolved.protocol !== 'http:' && resolved.protocol !== 'https:')) {
        add({
          rule: 'seo/invalid-canonical',
          severity: 'moderate',
          message: tr(t, 'checks.seo.invalidCanonical.message', null, 'Canonical link is empty or not a valid http(s) URL'),
          evidence: `href="${canonical}"`,
          suggestion: tr(t, 'checks.seo.invalidCanonical.suggestion', null, 'Use an absolute http(s) URL for the canonical link.'),
        });
      }
    }
  }

  // viewport meta
  if (dom.viewportMeta === null || dom.viewportMeta === '') {
    add({
      rule: 'seo/missing-viewport',
      severity: 'serious',
      message: tr(t, 'checks.seo.missingViewport.message', null, 'Page has no viewport meta tag (mobile rendering will be zoomed out)'),
      evidence: 'no <meta name="viewport">',
      suggestion: tr(t, 'checks.seo.missingViewport.suggestion', null, 'Add <meta name="viewport" content="width=device-width, initial-scale=1">.'),
    });
  } else {
    const content = dom.viewportMeta.toLowerCase();
    const maxScale = content.match(/maximum-scale\s*=\s*([\d.]+)/);
    if (/user-scalable\s*=\s*(?:no|0)\b/.test(content) || (maxScale && Number(maxScale[1]) < 2)) {
      add({
        rule: 'seo/viewport-zoom-disabled',
        severity: 'moderate',
        message: tr(t, 'checks.seo.zoomDisabled.message', null, 'Viewport meta prevents users from zooming'),
        evidence: `content="${dom.viewportMeta}"`,
        suggestion: tr(t, 'checks.seo.zoomDisabled.suggestion', null, 'Remove user-scalable=no and keep maximum-scale ≥ 2.'),
      });
    }
  }
  return issues;
}
