import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SRC_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const I18N_DIR = path.join(SRC_DIR, "i18n");

function loadDict(name: string): Record<string, string> {
  return JSON.parse(fs.readFileSync(path.join(I18N_DIR, name), "utf8")) as Record<string, string>;
}

function walk(dir: string, ext: RegExp): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "__tests__") continue;
      out.push(...walk(full, ext));
    } else if (ext.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

// Han, Hiragana/Katakana, Hangul, CJK punctuation & full-width forms.
const CJK_RE = /[\u3000-\u303f\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uffef]/u;

describe("dashboard i18n", () => {
  const en = loadDict("en.json");
  const zh = loadDict("zh-TW.json");

  it("en and zh-TW dictionaries have exactly the same keys", () => {
    const enKeys = Object.keys(en).sort();
    const zhKeys = Object.keys(zh).sort();
    expect(zhKeys.filter((k) => !(k in en))).toEqual([]);
    expect(enKeys.filter((k) => !(k in zh))).toEqual([]);
    expect(enKeys.length).toBeGreaterThan(50);
  });

  it("every value is a non-empty string with matching {placeholders}", () => {
    for (const [key, value] of Object.entries(en)) {
      expect(typeof value, key).toBe("string");
      expect(value.trim().length, key).toBeGreaterThan(0);
      const zhValue = zh[key] ?? "";
      expect(zhValue.trim().length, key).toBeGreaterThan(0);
      expect(placeholders(zhValue), key).toEqual(placeholders(value));
    }
  });

  it("the zh-TW dictionary is actually translated (contains CJK)", () => {
    const translated = Object.values(zh).filter((v) => CJK_RE.test(v));
    expect(translated.length).toBeGreaterThan(Object.keys(zh).length / 2);
  });

  it("every static t()/tOr() key used in the UI exists in the dictionaries", () => {
    const files = walk(SRC_DIR, /\.(tsx|ts)$/);
    const missing: string[] = [];
    for (const file of files) {
      const source = fs.readFileSync(file, "utf8");
      for (const match of source.matchAll(/\bt\(\s*"([^"]+)"/g)) {
        const key = match[1]!;
        if (!(key in en)) missing.push(`${path.relative(SRC_DIR, file)}: ${key}`);
      }
      for (const match of source.matchAll(/labelKey:\s*"([^"]+)"/g)) {
        const key = match[1]!;
        if (!(key in en)) missing.push(`${path.relative(SRC_DIR, file)}: ${key}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it("dynamic key families are complete (status, severity, run type, viewport)", () => {
    const families: Record<string, string[]> = {
      status: ["queued", "running", "passed", "failed", "error", "cancelled"],
      severity: ["critical", "serious", "moderate", "minor"],
      "severity.short": ["critical", "serious", "moderate", "minor"],
      runType: ["url", "project"],
      viewport: ["desktop", "mobile", "other"],
      "run.live": ["queued", "running"],
      language: ["en", "zh-TW"],
      theme: ["light", "dark", "system"],
      "assistant.provider": [
        "openai",
        "anthropic",
        "gemini",
        "openrouter",
        "deepseek",
        "ollama",
        "lmstudio",
        "openai-compatible",
      ],
    };
    for (const [prefix, ids] of Object.entries(families)) {
      for (const id of ids) expect(en, `${prefix}.${id}`).toHaveProperty([`${prefix}.${id}`]);
    }
  });

  it("no .tsx file under src/components contains CJK characters (strings live in i18n files)", () => {
    const offenders: string[] = [];
    for (const file of walk(path.join(SRC_DIR, "components"), /\.tsx$/)) {
      const lines = fs.readFileSync(file, "utf8").split("\n");
      lines.forEach((line, i) => {
        if (CJK_RE.test(line)) offenders.push(`${path.relative(SRC_DIR, file)}:${i + 1}`);
      });
    }
    expect(offenders).toEqual([]);
  });
});
