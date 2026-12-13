import { describe, expect, it } from "vitest";
import {
  buildSandboxedSrcDoc,
  sanitizeCss,
  sanitizeHtml,
} from "../sanitizer/htmlSanitizer.js";

describe("HTML/CSS Sanitizer XSS payload fixtures", () => {
  const xssPayloads: Array<{ name: string; input: string; forbidden: RegExp[] }> =
    [
      {
        name: "inline <script> tag",
        input: '<div>Safe<script>window.__pwned = true; alert(1)</script></div>',
        forbidden: [/<script/i, /alert\(1\)/i, /__pwned/i],
      },
      {
        name: "img onerror handler",
        input: '<img src="https://example.com/404.png" onerror="alert(1)" alt="x">',
        forbidden: [/onerror/i, /alert\(1\)/i],
      },
      {
        name: "javascript: URI in anchor href",
        input: '<a href="javascript:alert(document.cookie)">Click me</a>',
        forbidden: [/javascript:/i, /document\.cookie/i],
      },
      {
        name: "mixed-case JaVaScRiPt: URI",
        input: '<a href="  JaVaScRiPt:alert(1) ">Click</a>',
        forbidden: [/javascript:/i, /alert\(1\)/i],
      },
      {
        name: "nested <iframe> injection",
        input: '<p>Hi</p><iframe src="https://evil.test" srcdoc="<script>alert(1)</script>"></iframe>',
        forbidden: [/<iframe/i, /srcdoc/i, /evil\.test/i],
      },
      {
        name: "svg onload vector",
        input: '<svg onload="alert(1)"><circle r="10"/></svg><p>ok</p>',
        forbidden: [/<svg/i, /onload/i, /alert\(1\)/i],
      },
      {
        name: "onclick event handler",
        input: '<div onclick="fetch(\'https://evil.test\')">Card</div>',
        forbidden: [/onclick/i, /evil\.test/i],
      },
    ];

  for (const fixture of xssPayloads) {
    it(`strips ${fixture.name}`, () => {
      const output = sanitizeHtml(fixture.input);
      for (const pattern of fixture.forbidden) {
        expect(output).not.toMatch(pattern);
      }
    });
  }

  it("preserves safe semantic HTML and https links", () => {
    const safeInput =
      '<article><h1>Title</h1><p>Hello <strong>world</strong></p><a href="https://example.com/docs">Docs</a></article>';
    const output = sanitizeHtml(safeInput);
    expect(output).toContain("<h1>Title</h1>");
    expect(output).toContain("<strong>world</strong>");
    expect(output).toContain('href="https://example.com/docs"');
  });

  it("strips dangerous CSS directives and style-tag breakouts", () => {
    const dirtyCss = `
      @import url("https://evil.test/leak.css");
      .box {
        color: #111;
        width: expression(alert(1));
        background-image: url("javascript:alert(1)");
      }
      </style><script>alert(1)</script>
    `;
    const cleanCss = sanitizeCss(dirtyCss);
    expect(cleanCss).not.toMatch(/@import/i);
    expect(cleanCss).not.toMatch(/expression\s*\(/i);
    expect(cleanCss).not.toMatch(/javascript:/i);
    expect(cleanCss).not.toMatch(/<\/style/i);
    expect(cleanCss).toContain("color: #111");
  });

  it("builds a CSP-protected sandboxed srcDoc", () => {
    const srcDoc = buildSandboxedSrcDoc(
      '<p>Preview</p><script>alert(1)</script>',
      "body { margin: 0; } @import 'bad.css';",
    );
    expect(srcDoc).toContain("Content-Security-Policy");
    expect(srcDoc).toContain("default-src 'none'");
    expect(srcDoc).toContain("<p>Preview</p>");
    expect(srcDoc).not.toContain("<script");
    expect(srcDoc).not.toContain("@import");
  });
});
