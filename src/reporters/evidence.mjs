/**
 * Size-capped "Copy as prompt" Markdown evidence bundle per finding (P0 #6).
 * Reused by both the dashboard/CLI ("Copy as prompt") and the read-only AI
 * assistant (`src/assistant/tools.mjs`).
 *
 * Security / privacy: redacts obvious bearer tokens, cookies, API keys and
 * basic-auth credentials in URLs before emitting text.
 */

import { fingerprintIssue } from '../checks/fingerprint.mjs';
import { tr } from '../checks/util.mjs';

export const DEFAULT_MAX_CHARS = 2000;
export const DEFAULT_MAX_BATCH_CHARS = 8000;

const REDACT_PATTERNS = [
  // Authorization / Bearer headers
  [/(\b(?:authorization|x-api-key|api[-_]?key)\s*[:=]\s*)(?:bearer\s+)?[^\s,;'"`]+/gi, '$1[REDACTED]'],
  [/\b(Bearer)\s+[A-Za-z0-9._~+/-]+=*/gi, '$1 [REDACTED]'],
  // Cookie / Set-Cookie values
  [/(\b(?:set-)?cookie\s*[:=]\s*)[^\r\n]+/gi, '$1[REDACTED]'],
  // URL credentials user:pass@host
  [/(https?:\/\/)([^:@/\s]+):([^@/\s]+)@/gi, '$1[REDACTED]:[REDACTED]@'],
  // Query string secrets (?token=..., &api_key=...)
  [/([?&](?:token|access_token|id_token|api_key|apikey|secret|password|passwd|auth|key|session)=)[^&#\s]+/gi, '$1[REDACTED]'],
];

/** Redact secrets, tokens, cookies and embedded credentials from free text. */
export function redactSensitiveText(text) {
  if (text === null || text === undefined) return '';
  let out = String(text);
  for (const [re, replacement] of REDACT_PATTERNS) {
    out = out.replace(re, replacement);
  }
  return out;
}

function capText(text, maxChars) {
  if (text.length <= maxChars) return text;
  if (maxChars <= 16) return text.slice(0, Math.max(0, maxChars));
  const suffix = '\n…[truncated]';
  return `${text.slice(0, maxChars - suffix.length)}${suffix}`;
}

/**
 * Build a size-capped, self-contained Markdown evidence bundle for one issue.
 * Guaranteed: `result.length <= maxChars`.
 *
 * @param {object} issue - Normalized issue `{ id, severity, category, page, viewport, message, evidence, suggestion, rule?, fingerprint? }`
 * @param {{
 *   maxChars?: number,
 *   runId?: string|null,
 *   target?: string|null,
 *   includePromptInstruction?: boolean,
 *   t?: Function
 * }} [options]
 * @returns {string}
 */
export function formatIssueEvidenceBundle(issue, options = {}) {
  const maxChars = Math.max(120, Number.isFinite(Number(options.maxChars)) ? Math.floor(Number(options.maxChars)) : DEFAULT_MAX_CHARS);
  const { runId = null, target = null, includePromptInstruction = true, t = null } = options;

  if (!issue || typeof issue !== 'object') {
    return capText('_No finding provided._', maxChars);
  }

  const fingerprint = issue.fingerprint || fingerprintIssue(issue);
  const idLabel = issue.id || fingerprint;
  const ruleLabel = issue.rule ? ` (${issue.rule})` : '';
  const safePage = issue.page ? redactSensitiveText(issue.page) : null;
  const safeMessage = redactSensitiveText(issue.message || '(no message)');
  const safeSuggestion = issue.suggestion ? redactSensitiveText(issue.suggestion) : null;

  const headerLines = [
    `### Finding ${idLabel}: [${issue.severity || 'minor'}] ${issue.category || 'general'}${ruleLabel}`,
    '',
    `- **Fingerprint**: \`${fingerprint}\``,
    runId ? `- **Run ID**: \`${runId}\`` : null,
    target ? `- **Target**: \`${redactSensitiveText(target)}\`` : null,
    safePage ? `- **Page**: \`${safePage}\`` : null,
    issue.viewport ? `- **Viewport**: \`${issue.viewport}\`` : null,
    `- **Message**: ${safeMessage}`,
  ].filter((l) => l !== null);

  const footerLines = [];
  if (safeSuggestion) {
    footerLines.push('', `**Suggested direction**: ${safeSuggestion}`);
  }
  if (includePromptInstruction) {
    footerLines.push(
      '',
      tr(
        t,
        'evidence.promptFooter',
        null,
        '_Explain the likely root cause of this finding and propose a concise, minimal fix (suggestion only)._',
      ),
    );
  }

  const headerBlock = headerLines.join('\n');
  const footerBlock = footerLines.join('\n');

  // Allocate remaining character budget to the Evidence code block
  let evidenceBlock = '';
  if (issue.evidence) {
    const safeEvidence = redactSensitiveText(issue.evidence);
    const overhead = '\n\n**Evidence**:\n```\n\n```'.length;
    const remaining = maxChars - headerBlock.length - footerBlock.length - overhead;
    if (remaining > 20) {
      const clipped = safeEvidence.length > remaining ? `${safeEvidence.slice(0, Math.max(0, remaining - 1))}…` : safeEvidence;
      evidenceBlock = `\n\n**Evidence**:\n\`\`\`\n${clipped}\n\`\`\``;
    }
  }

  const combined = `${headerBlock}${evidenceBlock}${footerBlock}`;
  return capText(combined, maxChars);
}

/**
 * Build a size-capped Markdown bundle covering multiple issues (e.g. for chat
 * tool responses or multi-finding copy). Respects both per-issue and total caps.
 *
 * @param {object[]} issues
 * @param {{ maxTotalChars?: number, maxPerIssueChars?: number, runId?: string|null, target?: string|null, t?: Function }} [options]
 * @returns {{ markdown: string, included: number, omitted: number, truncated: boolean }}
 */
export function formatEvidenceBundles(issues, options = {}) {
  const list = Array.isArray(issues) ? issues : [];
  const maxTotalChars = Math.max(200, Number.isFinite(Number(options.maxTotalChars)) ? Math.floor(Number(options.maxTotalChars)) : DEFAULT_MAX_BATCH_CHARS);
  const maxPerIssueChars = Math.min(
    maxTotalChars,
    Math.max(120, Number.isFinite(Number(options.maxPerIssueChars)) ? Math.floor(Number(options.maxPerIssueChars)) : DEFAULT_MAX_CHARS),
  );

  const parts = [];
  let used = 0;
  let included = 0;
  const reserveFooter = 64;

  for (const issue of list) {
    const bundle = formatIssueEvidenceBundle(issue, {
      maxChars: maxPerIssueChars,
      runId: options.runId,
      target: options.target,
      includePromptInstruction: false,
      t: options.t,
    });
    const sep = parts.length > 0 ? '\n\n---\n\n' : '';
    if (used + sep.length + bundle.length + reserveFooter > maxTotalChars) {
      break;
    }
    parts.push(bundle);
    used += sep.length + bundle.length;
    included += 1;
  }

  const omitted = list.length - included;
  let markdown = parts.join('\n\n---\n\n');
  if (omitted > 0) {
    const note = `\n\n_${omitted} additional finding(s) omitted to stay within the ${maxTotalChars}-character cap._`;
    markdown = capText(`${markdown}${note}`, maxTotalChars);
  }
  return {
    markdown,
    included,
    omitted,
    truncated: omitted > 0 || markdown.length >= maxTotalChars,
  };
}
