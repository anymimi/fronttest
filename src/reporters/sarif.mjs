/**
 * SARIF 2.1.0 reporter (P0 #1).
 * Compatible with GitHub Code Scanning (`github/codeql-action/upload-sarif`),
 * VS Code SARIF Viewer, and Azure DevOps.
 */

import { withFingerprints } from '../checks/fingerprint.mjs';

export const SARIF_SCHEMA = 'https://json.schemastore.org/sarif-2.1.0.json';
export const SARIF_VERSION = '2.1.0';

function sarifLevel(severity) {
  switch (severity) {
    case 'critical':
    case 'serious':
      return 'error';
    case 'moderate':
      return 'warning';
    default:
      return 'note';
  }
}

/** Parse a `file:line` location when page is a project file path, else return URI only. */
function buildLocation(page) {
  if (!page) {
    return {
      physicalLocation: {
        artifactLocation: { uri: 'index' },
      },
    };
  }
  const str = String(page);
  const fileLineMatch = !/^[a-z][a-z0-9+.-]*:\/\//i.test(str) ? str.match(/^(.+?):(\d+)$/) : null;
  if (fileLineMatch) {
    const line = Math.max(1, Number(fileLineMatch[2]));
    return {
      physicalLocation: {
        artifactLocation: { uri: fileLineMatch[1] },
        region: { startLine: line },
      },
    };
  }
  return {
    physicalLocation: {
      artifactLocation: { uri: str },
    },
  };
}

/**
 * Build a SARIF 2.1.0 log object from a Front Test report.
 *
 * @param {{ run?: { id?: string, target?: string }, issues?: object[] }} report
 * @param {{ toolVersion?: string, informationUri?: string }} [options]
 */
export function buildSarifReport(report = {}, options = {}) {
  const issues = withFingerprints(report.issues || []);
  const toolVersion = options.toolVersion || '0.1.0';
  const informationUri = options.informationUri || 'https://github.com/front-test/front-test';

  const ruleMap = new Map();
  const results = [];

  for (const issue of issues) {
    const ruleId = issue.rule || `front-test/${issue.category || 'finding'}`;
    if (!ruleMap.has(ruleId)) {
      ruleMap.set(ruleId, {
        id: ruleId,
        name: ruleId.replace(/[^a-zA-Z0-9]/g, '_'),
        shortDescription: { text: issue.message || ruleId },
        ...(issue.suggestion ? { help: { text: issue.suggestion } } : {}),
        defaultConfiguration: { level: sarifLevel(issue.severity) },
        properties: {
          category: issue.category || 'general',
          severity: issue.severity || 'minor',
        },
      });
    }

    const messageParts = [issue.message || ruleId];
    if (issue.evidence) messageParts.push(`Evidence: ${issue.evidence}`);
    if (issue.suggestion) messageParts.push(`Suggestion: ${issue.suggestion}`);

    results.push({
      ruleId,
      level: sarifLevel(issue.severity),
      message: { text: messageParts.join('\n') },
      locations: [buildLocation(issue.page)],
      fingerprints: {
        'front-test/v1': issue.fingerprint,
      },
      partialFingerprints: {
        primaryLocationLineHash: issue.fingerprint,
      },
      properties: {
        id: issue.id || null,
        severity: issue.severity || 'minor',
        category: issue.category || 'general',
        viewport: issue.viewport ?? null,
      },
    });
  }

  return {
    $schema: SARIF_SCHEMA,
    version: SARIF_VERSION,
    runs: [
      {
        tool: {
          driver: {
            name: 'front-test',
            version: toolVersion,
            informationUri,
            rules: [...ruleMap.values()],
          },
        },
        results,
      },
    ],
  };
}

/**
 * Format a Front Test report as pretty-printed SARIF 2.1.0 JSON.
 */
export function formatSarif(report = {}, options = {}) {
  return `${JSON.stringify(buildSarifReport(report, options), null, 2)}\n`;
}
