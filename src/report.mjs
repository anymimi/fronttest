/**
 * Report renderers (Markdown + self-contained HTML), localized via t().
 * Pure functions except renderHtml's optional screenshot embedding, which
 * only READS files from the run directory.
 */

import fs from 'node:fs';
import path from 'node:path';
import { SEVERITIES } from './issues.mjs';

const MAX_EMBED_BYTES = 4 * 1024 * 1024;

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function mdCell(value) {
  return String(value ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

function formatDuration(ms) {
  if (!Number.isFinite(ms)) return '-';
  return ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`;
}

function statusLabel(t, status) {
  return t(`status.${status}`);
}

/* ------------------------------------------------------------------ */
/* Markdown                                                            */
/* ------------------------------------------------------------------ */

export function renderMarkdown(report, t) {
  const { run, summary, issues } = report;
  const lines = [];
  lines.push(`# ${t('report.title')}`);
  lines.push('');
  lines.push(`> ${t('report.reportOnlyNote')}`);
  lines.push('');
  lines.push(`| ${t('report.field')} | ${t('report.value')} |`);
  lines.push('| --- | --- |');
  lines.push(`| ${t('report.runId')} | \`${run.id}\` |`);
  lines.push(`| ${t('report.type')} | ${t(`runType.${run.type}`)} |`);
  lines.push(`| ${t('report.target')} | ${mdCell(run.target)} |`);
  lines.push(`| ${t('report.status')} | ${statusLabel(t, report.status)} |`);
  lines.push(`| ${t('report.generatedAt')} | ${report.generatedAt} |`);
  lines.push(`| ${t('report.duration')} | ${formatDuration(summary.durationMs)} |`);
  if (run.type === 'url') {
    lines.push(`| ${t('report.pages')} | ${summary.pagesPassed}/${summary.pagesTotal} |`);
    lines.push(`| ${t('report.a11yEnabled')} | ${summary.a11yEnabled ? t('common.yes') : t('common.no')} |`);
  } else {
    lines.push(`| ${t('report.framework')} | ${mdCell(summary.framework)} |`);
    lines.push(`| ${t('report.routes')} | ${summary.routes} |`);
  }
  if (report.diff && report.diff.summary) {
    const ds = report.diff.summary;
    lines.push(`| ${t('report.diffAgainst')} | \`${report.diff.baseRunId || '-'}\` (+${ds.newCount} / -${ds.fixedCount} / =${ds.persistingCount}) |`);
  }
  lines.push('');
  lines.push(`## ${t('report.issuesBySeverity')}`);
  lines.push('');
  lines.push(`| ${SEVERITIES.map((s) => t(`severity.${s}`)).join(' | ')} | ${t('report.total')} |`);
  lines.push(`| ${SEVERITIES.map(() => '---').join(' | ')} | --- |`);
  lines.push(`| ${SEVERITIES.map((s) => summary.bySeverity[s] || 0).join(' | ')} | ${summary.totalIssues} |`);
  lines.push('');
  lines.push(`## ${t('report.issues')}`);
  lines.push('');
  if (issues.length === 0) {
    lines.push(t('report.noIssues'));
  } else {
    for (const issue of issues) {
      lines.push(`### [${t(`severity.${issue.severity}`)}] ${mdCell(issue.message)}`);
      lines.push('');
      lines.push(`- ${t('report.issueId')}: \`${issue.id}\` · ${t('report.category')}: \`${issue.category}\``);
      if (issue.page) lines.push(`- ${t('report.page')}: ${mdCell(issue.page)}`);
      if (issue.viewport) lines.push(`- ${t('report.viewport')}: ${t(`viewport.${issue.viewport}`)}`);
      if (issue.evidence) lines.push(`- ${t('report.evidence')}: \`${mdCell(issue.evidence).replace(/`/g, "'")}\``);
      if (issue.suggestion) lines.push(`- ${t('report.suggestion')}: ${mdCell(issue.suggestion)}`);
      lines.push('');
    }
  }
  if (run.type === 'url' && Array.isArray(report.pages)) {
    lines.push(`## ${t('report.pageResults')}`);
    lines.push('');
    lines.push(`| ${t('report.page')} | HTTP | ${t('report.result')} | ${t('report.screenshots')} |`);
    lines.push('| --- | --- | --- | --- |');
    for (const page of report.pages) {
      const shots = [page.screenshots?.desktop, page.screenshots?.mobile].filter(Boolean).map((p) => `[${path.basename(p)}](${p})`).join(' ');
      lines.push(`| ${mdCell(page.url)} | ${page.status ?? 'ERR'} | ${page.ok ? t('status.passed') : t('status.failed')} | ${shots || '-'} |`);
    }
    lines.push('');
  }
  if (run.type === 'project' && report.plan) {
    lines.push(`## ${t('report.planArtifacts')}`);
    lines.push('');
    lines.push(`- [plan.md](plan.md) — ${t('report.planMdDesc')}`);
    lines.push(`- [generated.spec.ts](generated.spec.ts) — ${t('report.specDesc')}`);
    lines.push('');
  }
  return `${lines.join('\n')}\n`;
}

/* ------------------------------------------------------------------ */
/* HTML                                                                */
/* ------------------------------------------------------------------ */

function embedImage(dir, relPath) {
  if (!dir || !relPath) return relPath ? escapeHtml(relPath) : null;
  const abs = path.resolve(dir, relPath);
  try {
    const stat = fs.statSync(abs);
    if (stat.size <= MAX_EMBED_BYTES) {
      return `data:image/png;base64,${fs.readFileSync(abs).toString('base64')}`;
    }
  } catch {
    return null;
  }
  return escapeHtml(relPath);
}

const CSS = `
:root{color-scheme:light dark;--bg:#f7f7f8;--fg:#1d1d1f;--card:#fff;--muted:#6b7280;--border:#e5e7eb;
--critical:#b91c1c;--serious:#c2410c;--moderate:#a16207;--minor:#4b5563;--ok:#15803d}
@media (prefers-color-scheme:dark){:root{--bg:#111214;--fg:#e5e7eb;--card:#1b1c1f;--muted:#9ca3af;--border:#2d2f34}}
*{box-sizing:border-box}body{margin:0;font:14px/1.5 system-ui,-apple-system,"Segoe UI","Noto Sans TC",sans-serif;background:var(--bg);color:var(--fg)}
main{max-width:1100px;margin:0 auto;padding:24px}h1{font-size:22px;margin:0 0 4px}h2{font-size:17px;margin:28px 0 10px}
.note{color:var(--muted);margin:0 0 16px}.card{background:var(--card);border:1px solid var(--border);border-radius:10px;padding:16px;margin-bottom:12px}
table{width:100%;border-collapse:collapse}th,td{text-align:left;padding:6px 8px;border-bottom:1px solid var(--border);vertical-align:top;word-break:break-word}
.badge{display:inline-block;padding:1px 8px;border-radius:999px;font-size:12px;font-weight:600;color:#fff}
.sev-critical{background:var(--critical)}.sev-serious{background:var(--serious)}.sev-moderate{background:var(--moderate)}.sev-minor{background:var(--minor)}
.st-passed{background:var(--ok)}.st-failed{background:var(--critical)}.st-error{background:#7f1d1d}.st-cancelled{background:var(--minor)}.st-running,.st-queued{background:#1d4ed8}
.counts{display:flex;gap:10px;flex-wrap:wrap}.count{flex:1;min-width:120px;text-align:center}.count b{display:block;font-size:24px}
code{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;background:rgba(127,127,127,.15);padding:1px 4px;border-radius:4px}
.shots{display:flex;gap:12px;flex-wrap:wrap}.shots figure{margin:0;flex:1;min-width:220px}.shots img{max-width:100%;max-height:420px;border:1px solid var(--border);border-radius:6px}
figcaption{color:var(--muted);font-size:12px}.issue p{margin:4px 0}
`;

export function renderHtml(report, t, { runDir: dir } = {}) {
  const { run, summary, issues } = report;
  const lang = t.lang || run.lang || 'en';
  const rows = [
    [t('report.runId'), `<code>${escapeHtml(run.id)}</code>`],
    [t('report.type'), escapeHtml(t(`runType.${run.type}`))],
    [t('report.target'), escapeHtml(run.target)],
    [t('report.status'), `<span class="badge st-${escapeHtml(report.status)}">${escapeHtml(statusLabel(t, report.status))}</span>`],
    [t('report.generatedAt'), escapeHtml(report.generatedAt)],
    [t('report.duration'), escapeHtml(formatDuration(summary.durationMs))],
  ];
  if (run.type === 'url') {
    rows.push([t('report.pages'), `${summary.pagesPassed}/${summary.pagesTotal}`]);
    rows.push([t('report.a11yEnabled'), escapeHtml(summary.a11yEnabled ? t('common.yes') : t('common.no'))]);
  } else {
    rows.push([t('report.framework'), escapeHtml(summary.framework)]);
    rows.push([t('report.routes'), String(summary.routes)]);
  }

  if (report.diff && report.diff.summary) {
    const ds = report.diff.summary;
    rows.push([
      t('report.diffAgainst'),
      `<code>${escapeHtml(report.diff.baseRunId || '-')}</code> (+${ds.newCount} / -${ds.fixedCount} / =${ds.persistingCount})`,
    ]);
  }

  const counts = SEVERITIES.map((s) => `<div class="card count"><b>${summary.bySeverity[s] || 0}</b><span class="badge sev-${s}">${escapeHtml(t(`severity.${s}`))}</span></div>`).join('');

  const issueHtml = issues.length === 0
    ? `<div class="card">${escapeHtml(t('report.noIssues'))}</div>`
    : issues.map((issue) => `<div class="card issue">
<p><span class="badge sev-${issue.severity}">${escapeHtml(t(`severity.${issue.severity}`))}</span> <strong>${escapeHtml(issue.message)}</strong></p>
<p><code>${escapeHtml(issue.id)}</code> · ${escapeHtml(t('report.category'))}: <code>${escapeHtml(issue.category)}</code>${issue.viewport ? ` · ${escapeHtml(t('report.viewport'))}: ${escapeHtml(t(`viewport.${issue.viewport}`))}` : ''}</p>
${issue.page ? `<p>${escapeHtml(t('report.page'))}: ${escapeHtml(issue.page)}</p>` : ''}
${issue.evidence ? `<p>${escapeHtml(t('report.evidence'))}: <code>${escapeHtml(issue.evidence)}</code></p>` : ''}
${issue.suggestion ? `<p>${escapeHtml(t('report.suggestion'))}: ${escapeHtml(issue.suggestion)}</p>` : ''}
</div>`).join('\n');

  let pagesHtml = '';
  if (run.type === 'url' && Array.isArray(report.pages)) {
    pagesHtml = `<h2>${escapeHtml(t('report.pageResults'))}</h2>` + report.pages.map((page) => {
      const shots = ['desktop', 'mobile'].map((vp) => {
        const src = embedImage(dir, page.screenshots?.[vp]);
        return src ? `<figure><img alt="${escapeHtml(`${page.url} ${t(`viewport.${vp}`)}`)}" src="${src}"><figcaption>${escapeHtml(t(`viewport.${vp}`))}</figcaption></figure>` : '';
      }).join('');
      return `<div class="card"><p><span class="badge st-${page.ok ? 'passed' : 'failed'}">${escapeHtml(page.ok ? t('status.passed') : t('status.failed'))}</span> <strong>${escapeHtml(page.url)}</strong> · HTTP ${escapeHtml(page.status ?? 'ERR')}</p>${shots ? `<div class="shots">${shots}</div>` : ''}</div>`;
    }).join('\n');
  }

  let planHtml = '';
  if (run.type === 'project' && report.plan) {
    const plan = report.plan;
    planHtml = `<h2>${escapeHtml(t('report.planArtifacts'))}</h2><div class="card"><table>
<tr><th>${escapeHtml(t('report.routes'))}</th><td>${plan.routes.map((r) => `<code>${escapeHtml(r)}</code>`).join(' ')}</td></tr>
<tr><th>${escapeHtml(t('plan.apis'))}</th><td>${plan.apiEndpoints.map((r) => `<code>${escapeHtml(r)}</code>`).join(' ') || '-'}</td></tr>
<tr><th>data-testid</th><td>${plan.interactiveElements.testIds.length}</td></tr>
<tr><th>plan.md</th><td>${escapeHtml(t('report.planMdDesc'))}</td></tr>
<tr><th>generated.spec.ts</th><td>${escapeHtml(t('report.specDesc'))}</td></tr>
</table></div>`;
  }

  return `<!doctype html>
<html lang="${escapeHtml(lang)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(t('report.title'))} — ${escapeHtml(run.target)}</title>
<style>${CSS}</style>
</head>
<body>
<main>
<h1>${escapeHtml(t('report.title'))}</h1>
<p class="note">${escapeHtml(t('report.reportOnlyNote'))}</p>
<div class="card"><table>${rows.map(([k, v]) => `<tr><th>${escapeHtml(k)}</th><td>${v}</td></tr>`).join('')}</table></div>
<h2>${escapeHtml(t('report.issuesBySeverity'))}</h2>
<div class="counts">${counts}</div>
<h2>${escapeHtml(t('report.issues'))} (${summary.totalIssues})</h2>
${issueHtml}
${pagesHtml}
${planHtml}
</main>
</body>
</html>
`;
}
