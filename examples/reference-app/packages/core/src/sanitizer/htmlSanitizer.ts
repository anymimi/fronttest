import DOMPurify from "isomorphic-dompurify";

const FORBIDDEN_TAGS = [
  "script",
  "iframe",
  "object",
  "embed",
  "applet",
  "form",
  "input",
  "button",
  "textarea",
  "select",
  "meta",
  "link",
  "base",
  "style",
  "svg",
  "math",
  "noscript",
  "template",
];

const FORBIDDEN_ATTRS = [
  "onerror",
  "onload",
  "onclick",
  "onmouseover",
  "onmouseenter",
  "onfocus",
  "onblur",
  "onsubmit",
  "onanimationstart",
  "ontoggle",
  "formaction",
  "srcdoc",
  "xlink:href",
];

/**
 * Strictly sanitizes untrusted HTML captured from external webpages.
 * Strips <script>, <iframe>, inline event handlers (onerror/onclick/...),
 * and dangerous URI schemes (javascript:, vbscript:, data:text/html).
 */
export function sanitizeHtml(dirtyHtml: string): string {
  if (!dirtyHtml) {
    return "";
  }

  const cleaned = DOMPurify.sanitize(dirtyHtml, {
    USE_PROFILES: { html: true },
    FORBID_TAGS: FORBIDDEN_TAGS,
    FORBID_ATTR: FORBIDDEN_ATTRS,
    ALLOW_DATA_ATTR: false,
    ALLOW_UNKNOWN_PROTOCOLS: false,
    ALLOWED_URI_REGEXP:
      /^(?:(?:https?|mailto|tel):|[^a-z]|[a-z+.-]+(?:[^a-z+.-:]|$))/i,
  });

  // Defense-in-depth: neutralize any residual javascript:/vbscript: URI tokens in attributes
  return cleaned.replace(
    /\b(href|src|action)\s*=\s*(["'])\s*(?:javascript|vbscript|data\s*:\s*text\/html):[\s\S]*?\2/gi,
    '$1=""',
  );
}

/**
 * Sanitizes untrusted CSS captured from external webpages.
 * Blocks @import, legacy IE expression(), javascript:/vbscript: url(), and </style> breakouts.
 */
export function sanitizeCss(dirtyCss: string): string {
  if (!dirtyCss) {
    return "";
  }

  return dirtyCss
    .replace(/<\/style/gi, "")
    .replace(/@import\b[^;]*;?/gi, "")
    .replace(/expression\s*\([^)]*\)/gi, "")
    .replace(/behavior\s*:[^;]*;?/gi, "")
    .replace(/-moz-binding\s*:[^;]*;?/gi, "")
    .replace(
      /url\s*\(\s*["']?\s*(?:javascript|vbscript|data\s*:\s*text\/html):[^)]*\)/gi,
      "none",
    )
    .trim();
}

/**
 * Builds a sandboxed srcDoc string suitable for `<iframe sandbox="" srcDoc={...} />`.
 */
export function buildSandboxedSrcDoc(html: string, css?: string): string {
  const safeHtml = sanitizeHtml(html);
  const safeCss = css ? sanitizeCss(css) : "";

  return [
    "<!doctype html>",
    '<html lang="en">',
    "<head>",
    '<meta charset="utf-8" />',
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src https: data:;" />',
    safeCss ? `<style>${safeCss}</style>` : "",
    "</head>",
    `<body>${safeHtml}</body>`,
    "</html>",
  ]
    .filter(Boolean)
    .join("");
}
