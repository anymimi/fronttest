import { Check, Copy, ExternalLink } from "lucide-react";
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/utils";

export interface SafeMarkdownProps {
  content: string;
  knownIssueIds?: string[];
  onSelectIssue?: (issueId: string) => void;
  className?: string;
}

type BlockNode =
  | { type: "heading"; level: 1 | 2 | 3 | 4; text: string }
  | { type: "code"; language: string; code: string }
  | { type: "blockquote"; lines: string[] }
  | { type: "list"; ordered: boolean; items: string[] }
  | {
      type: "table";
      headers: string[];
      alignments: Array<"left" | "center" | "right">;
      rows: string[][];
    }
  | { type: "hr" }
  | { type: "paragraph"; lines: string[] };

const DEFAULT_ISSUE_ID_SOURCE = "\\b(?:iss[_-][a-zA-Z0-9_-]{2,}|issue[_-][a-zA-Z0-9_-]{1,})\\b";

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildIssueRegex(knownIssueIds?: string[]): RegExp {
  const uniqueKnown = Array.from(
    new Set((knownIssueIds ?? []).map((id) => id.trim()).filter((id) => id.length >= 2)),
  ).sort((a, b) => b.length - a.length);

  if (uniqueKnown.length === 0) {
    return new RegExp(`(${DEFAULT_ISSUE_ID_SOURCE})`, "g");
  }

  const knownPattern = uniqueKnown
    .map((id) => `(?<![a-zA-Z0-9_-])${escapeRegExp(id)}(?![a-zA-Z0-9_-])`)
    .join("|");
  return new RegExp(`(${knownPattern}|${DEFAULT_ISSUE_ID_SOURCE})`, "g");
}

function isExactIssueId(text: string, issueRegex: RegExp): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  const fresh = new RegExp(`^(?:${issueRegex.source})$`);
  return fresh.test(trimmed);
}

function sanitizeHref(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function splitTableRow(line: string): string[] {
  const stripped = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  return stripped.split("|").map((cell) => cell.trim());
}

function isTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes("|")) return false;
  const cells = splitTableRow(trimmed);
  return cells.length > 0 && cells.every((cell) => /^:?-{3,}:?$/.test(cell));
}

function parseTableAlignments(line: string): Array<"left" | "center" | "right"> {
  return splitTableRow(line).map((cell) => {
    const left = cell.startsWith(":");
    const right = cell.endsWith(":");
    if (left && right) return "center";
    if (right) return "right";
    return "left";
  });
}

function isBlockStart(line: string, nextLine?: string): boolean {
  const trimmed = line.trim();
  if (!trimmed) return true;
  if (/^```/.test(trimmed)) return true;
  if (/^#{1,4}\s+/.test(trimmed)) return true;
  if (/^(?:---+|\*\*\*+|___+)$/.test(trimmed)) return true;
  if (/^>\s?/.test(trimmed)) return true;
  if (/^[-*+]\s+/.test(trimmed)) return true;
  if (/^\d+\.\s+/.test(trimmed)) return true;
  if (trimmed.includes("|") && nextLine !== undefined && isTableSeparator(nextLine)) return true;
  return false;
}

function parseBlocks(markdown: string): BlockNode[] {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  const blocks: BlockNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i] ?? "";
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Fenced code block
    const fenceMatch = /^```([a-zA-Z0-9_+#.-]*)\s*$/.exec(trimmed);
    if (fenceMatch) {
      const language = fenceMatch[1] ?? "";
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !/^```\s*$/.test((lines[i] ?? "").trim())) {
        codeLines.push(lines[i] ?? "");
        i += 1;
      }
      if (i < lines.length) i += 1;
      blocks.push({ type: "code", language, code: codeLines.join("\n") });
      continue;
    }

    // Horizontal rule
    if (/^(?:---+|\*\*\*+|___+)$/.test(trimmed)) {
      blocks.push({ type: "hr" });
      i += 1;
      continue;
    }

    // Headings h1-h4
    const headingMatch = /^(#{1,4})\s+(.+?)\s*#*$/.exec(trimmed);
    if (headingMatch) {
      const level = headingMatch[1]!.length as 1 | 2 | 3 | 4;
      blocks.push({ type: "heading", level, text: headingMatch[2]! });
      i += 1;
      continue;
    }

    // Table
    if (trimmed.includes("|") && i + 1 < lines.length && isTableSeparator(lines[i + 1] ?? "")) {
      const headers = splitTableRow(line);
      const alignments = parseTableAlignments(lines[i + 1] ?? "");
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length) {
        const rowLine = (lines[i] ?? "").trim();
        if (!rowLine || !rowLine.includes("|")) break;
        rows.push(splitTableRow(rowLine));
        i += 1;
      }
      blocks.push({ type: "table", headers, alignments, rows });
      continue;
    }

    // Blockquote
    if (/^>\s?/.test(trimmed)) {
      const quoteLines: string[] = [];
      while (i < lines.length && /^>\s?/.test((lines[i] ?? "").trim())) {
        quoteLines.push((lines[i] ?? "").trim().replace(/^>\s?/, ""));
        i += 1;
      }
      blocks.push({ type: "blockquote", lines: quoteLines });
      continue;
    }

    // Unordered list
    if (/^[-*+]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*+]\s+/.test((lines[i] ?? "").trim())) {
        items.push((lines[i] ?? "").trim().replace(/^[-*+]\s+/, ""));
        i += 1;
      }
      blocks.push({ type: "list", ordered: false, items });
      continue;
    }

    // Ordered list
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test((lines[i] ?? "").trim())) {
        items.push((lines[i] ?? "").trim().replace(/^\d+\.\s+/, ""));
        i += 1;
      }
      blocks.push({ type: "list", ordered: true, items });
      continue;
    }

    // Paragraph
    const paragraphLines: string[] = [line];
    i += 1;
    while (i < lines.length && !isBlockStart(lines[i] ?? "", lines[i + 1])) {
      paragraphLines.push(lines[i] ?? "");
      i += 1;
    }
    blocks.push({ type: "paragraph", lines: paragraphLines });
  }

  return blocks;
}

function IssueChip({
  issueId,
  onSelectIssue,
}: {
  issueId: string;
  onSelectIssue?: (issueId: string) => void;
}) {
  const { t } = useI18n();
  if (!onSelectIssue) {
    return (
      <span className="inline-flex items-center rounded-full border border-primary/30 bg-primary/10 px-2 py-0.5 align-baseline font-mono text-[11px] font-medium text-primary">
        {issueId}
      </span>
    );
  }
  return (
    <button
      type="button"
      onClick={() => onSelectIssue(issueId)}
      title={t("assistant.issue.jumpTo", { id: issueId })}
      aria-label={t("assistant.issue.jumpTo", { id: issueId })}
      className="inline-flex cursor-pointer items-center rounded-full border border-primary/30 bg-primary/10 px-2 py-0.5 align-baseline font-mono text-[11px] font-medium text-primary transition-colors hover:border-primary/50 hover:bg-primary/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
    >
      {issueId}
    </button>
  );
}

function renderTextWithIssueChips(
  text: string,
  issueRegex: RegExp,
  onSelectIssue: ((issueId: string) => void) | undefined,
  keyPrefix: string,
): ReactNode[] {
  const regex = new RegExp(issueRegex.source, "g");
  const nodes: ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let partIdx = 0;

  while ((match = regex.exec(text)) !== null) {
    const start = match.index;
    const matchedId = match[0];
    if (start > lastIndex) {
      nodes.push(
        <Fragment key={`${keyPrefix}-t-${partIdx++}`}>{text.slice(lastIndex, start)}</Fragment>,
      );
    }
    nodes.push(
      <IssueChip
        key={`${keyPrefix}-iss-${partIdx++}`}
        issueId={matchedId}
        onSelectIssue={onSelectIssue}
      />,
    );
    lastIndex = start + matchedId.length;
    if (matchedId.length === 0) regex.lastIndex += 1;
  }

  if (lastIndex < text.length) {
    nodes.push(<Fragment key={`${keyPrefix}-tail`}>{text.slice(lastIndex)}</Fragment>);
  }

  return nodes;
}

const INLINE_TOKEN_RE =
  /(`[^`\n]+`|\[[^\]]+\]\([^)\s]+\)|\*\*\*[^*\n]+\*\*\*|\*\*[^*\n]+\*\*|~~[^~\n]+~~|(?<![a-zA-Z0-9*])\*[^*\n]+\*(?![a-zA-Z0-9*])|(?<![a-zA-Z0-9_])_[^_\n]+_(?![a-zA-Z0-9_]))/g;

function renderInline(
  text: string,
  issueRegex: RegExp,
  onSelectIssue: ((issueId: string) => void) | undefined,
  keyPrefix: string,
): ReactNode[] {
  const regex = new RegExp(INLINE_TOKEN_RE.source, "g");
  const nodes: ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = regex.exec(text)) !== null) {
    const start = match.index;
    const token = match[0];

    if (start > lastIndex) {
      nodes.push(
        ...renderTextWithIssueChips(
          text.slice(lastIndex, start),
          issueRegex,
          onSelectIssue,
          `${keyPrefix}-p-${idx++}`,
        ),
      );
    }

    const tokenKey = `${keyPrefix}-tok-${idx++}`;
    if (token.startsWith("`") && token.endsWith("`")) {
      const codeText = token.slice(1, -1);
      if (isExactIssueId(codeText, issueRegex)) {
        nodes.push(
          <IssueChip
            key={tokenKey}
            issueId={codeText.trim()}
            onSelectIssue={onSelectIssue}
          />,
        );
      } else {
        nodes.push(
          <code
            key={tokenKey}
            className="rounded-md border border-border/70 bg-muted/70 px-1.5 py-0.5 font-mono text-[0.84em] text-foreground"
          >
            {codeText}
          </code>,
        );
      }
    } else if (token.startsWith("[")) {
      const linkMatch = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(token);
      if (linkMatch) {
        const label = linkMatch[1]!;
        const safeUrl = sanitizeHref(linkMatch[2]!);
        if (safeUrl) {
          nodes.push(
            <a
              key={tokenKey}
              href={safeUrl}
              target="_blank"
              rel="noreferrer noopener"
              className="inline-flex items-center gap-0.5 font-medium text-primary underline decoration-primary/40 underline-offset-2 transition-colors hover:decoration-primary"
            >
              <span>{renderInline(label, issueRegex, onSelectIssue, `${tokenKey}-lbl`)}</span>
              <ExternalLink className="inline h-3 w-3 shrink-0 opacity-70" />
            </a>,
          );
        } else {
          nodes.push(<Fragment key={tokenKey}>{label}</Fragment>);
        }
      }
    } else if (token.startsWith("***") && token.endsWith("***")) {
      nodes.push(
        <strong key={tokenKey} className="font-semibold italic text-foreground">
          {renderInline(token.slice(3, -3), issueRegex, onSelectIssue, `${tokenKey}-bi`)}
        </strong>,
      );
    } else if (token.startsWith("**") && token.endsWith("**")) {
      nodes.push(
        <strong key={tokenKey} className="font-semibold text-foreground">
          {renderInline(token.slice(2, -2), issueRegex, onSelectIssue, `${tokenKey}-b`)}
        </strong>,
      );
    } else if (token.startsWith("~~") && token.endsWith("~~")) {
      nodes.push(
        <del key={tokenKey} className="text-muted-foreground line-through">
          {renderInline(token.slice(2, -2), issueRegex, onSelectIssue, `${tokenKey}-s`)}
        </del>,
      );
    } else if (
      (token.startsWith("*") && token.endsWith("*")) ||
      (token.startsWith("_") && token.endsWith("_"))
    ) {
      nodes.push(
        <em key={tokenKey} className="italic">
          {renderInline(token.slice(1, -1), issueRegex, onSelectIssue, `${tokenKey}-i`)}
        </em>,
      );
    } else {
      nodes.push(<Fragment key={tokenKey}>{token}</Fragment>);
    }

    lastIndex = start + token.length;
  }

  if (lastIndex < text.length) {
    nodes.push(
      ...renderTextWithIssueChips(
        text.slice(lastIndex),
        issueRegex,
        onSelectIssue,
        `${keyPrefix}-tail`,
      ),
    );
  }

  return nodes;
}

function FencedCodeBlock({ language, code }: { language: string; code: string }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="my-2.5 overflow-hidden rounded-xl border border-border bg-muted/50">
      <div className="flex items-center justify-between border-b border-border/80 bg-muted/70 px-3 py-1.5">
        <span className="font-mono text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
          {language || t("assistant.markdown.code")}
        </span>
        <button
          type="button"
          onClick={() => void handleCopy()}
          aria-label={t("assistant.markdown.copyCode")}
          className={cn(
            "inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors",
            copied
              ? "text-emerald-700 dark:text-emerald-400"
              : "text-muted-foreground hover:bg-accent hover:text-accent-foreground",
          )}
        >
          {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
          <span>{copied ? t("common.copied") : t("common.copy")}</span>
        </button>
      </div>
      <pre className="overflow-x-auto p-3.5 font-mono text-xs leading-relaxed text-foreground">
        <code>{code}</code>
      </pre>
    </div>
  );
}

export function SafeMarkdown({
  content,
  knownIssueIds,
  onSelectIssue,
  className,
}: SafeMarkdownProps) {
  const blocks = useMemo(() => parseBlocks(content), [content]);
  const issueRegex = useMemo(() => buildIssueRegex(knownIssueIds), [knownIssueIds]);

  return (
    <div className={cn("space-y-3 text-sm leading-7 text-foreground break-words", className)}>
      {blocks.map((block, index) => {
        const key = `blk-${index}`;

        if (block.type === "code") {
          return <FencedCodeBlock key={key} language={block.language} code={block.code} />;
        }

        if (block.type === "hr") {
          return <hr key={key} className="my-4 border-border" />;
        }

        if (block.type === "heading") {
          const inline = renderInline(block.text, issueRegex, onSelectIssue, key);
          if (block.level === 1) {
            return (
              <h1 key={key} className="pt-1 text-lg font-semibold tracking-tight text-foreground">
                {inline}
              </h1>
            );
          }
          if (block.level === 2) {
            return (
              <h2 key={key} className="pt-1 text-base font-semibold tracking-tight text-foreground">
                {inline}
              </h2>
            );
          }
          if (block.level === 3) {
            return (
              <h3 key={key} className="pt-0.5 text-sm font-semibold text-foreground">
                {inline}
              </h3>
            );
          }
          return (
            <h4 key={key} className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              {inline}
            </h4>
          );
        }

        if (block.type === "blockquote") {
          return (
            <blockquote
              key={key}
              className="border-l-2 border-primary/45 bg-muted/35 py-1.5 pl-3.5 pr-3 text-muted-foreground italic rounded-r-lg"
            >
              {block.lines.map((line, lineIdx) => (
                <p key={`${key}-q-${lineIdx}`} className="leading-6">
                  {renderInline(line, issueRegex, onSelectIssue, `${key}-q-${lineIdx}`)}
                </p>
              ))}
            </blockquote>
          );
        }

        if (block.type === "list") {
          const ListTag = block.ordered ? "ol" : "ul";
          return (
            <ListTag
              key={key}
              className={cn(
                "space-y-1.5 pl-5",
                block.ordered ? "list-decimal" : "list-disc",
                "marker:text-muted-foreground",
              )}
            >
              {block.items.map((item, itemIdx) => (
                <li key={`${key}-li-${itemIdx}`} className="leading-6">
                  {renderInline(item, issueRegex, onSelectIssue, `${key}-li-${itemIdx}`)}
                </li>
              ))}
            </ListTag>
          );
        }

        if (block.type === "table") {
          return (
            <div key={key} className="my-2 overflow-x-auto rounded-xl border border-border">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="bg-muted/60 text-muted-foreground">
                  <tr>
                    {block.headers.map((header, colIdx) => {
                      const align = block.alignments[colIdx] ?? "left";
                      return (
                        <th
                          key={`${key}-th-${colIdx}`}
                          className={cn(
                            "border-b border-border px-3 py-2 font-semibold",
                            align === "center" && "text-center",
                            align === "right" && "text-right",
                          )}
                        >
                          {renderInline(header, issueRegex, onSelectIssue, `${key}-th-${colIdx}`)}
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border bg-card">
                  {block.rows.map((row, rowIdx) => (
                    <tr key={`${key}-tr-${rowIdx}`} className="hover:bg-muted/30">
                      {block.headers.map((_, colIdx) => {
                        const cell = row[colIdx] ?? "";
                        const align = block.alignments[colIdx] ?? "left";
                        return (
                          <td
                            key={`${key}-td-${rowIdx}-${colIdx}`}
                            className={cn(
                              "px-3 py-2 align-top text-foreground",
                              align === "center" && "text-center",
                              align === "right" && "text-right",
                            )}
                          >
                            {renderInline(
                              cell,
                              issueRegex,
                              onSelectIssue,
                              `${key}-td-${rowIdx}-${colIdx}`,
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }

        // Paragraph
        return (
          <p key={key} className="leading-7">
            {block.lines.map((line, lineIdx) => (
              <Fragment key={`${key}-ln-${lineIdx}`}>
                {lineIdx > 0 && <br />}
                {renderInline(line, issueRegex, onSelectIssue, `${key}-ln-${lineIdx}`)}
              </Fragment>
            ))}
          </p>
        );
      })}
    </div>
  );
}
