/**
 * Front Test — zero-token static project planner & Playwright spec generator.
 * Read-only: inspects the target project, never writes to it.
 * Pure Node ESM, zero external dependencies.
 */

import fs from 'node:fs';
import path from 'node:path';
import { createT } from './i18n/index.mjs';

const SCAN_ROOTS = [
  'src',
  'app',
  'pages',
  'public',
  'web',
  'client',
  'frontend',
  'mobile',
  'apps',
  'packages',
];
const IGNORED_DIRS = new Set([
  'node_modules',
  'dist',
  'build',
  '.git',
  'coverage',
  '.next',
  '.nuxt',
  '.svelte-kit',
  'test-results',
  'playwright-report',
  'front-test-output',
  'e2e',
  '__tests__',
  'test',
  'tests',
]);
const TEST_FILE_RE = /\.(?:test|spec|stories)\.[cm]?[jt]sx?$/i;

const CODE_EXTENSIONS = new Set([
  '.js',
  '.jsx',
  '.ts',
  '.tsx',
  '.mjs',
  '.cjs',
  '.vue',
  '.svelte',
  '.html',
  '.htm',
]);

/**
 * Safely read and parse JSON file if it exists.
 * @param {string} filePath
 * @returns {Record<string, unknown> | null}
 */
function readJsonSafe(filePath) {
  if (!fs.existsSync(filePath)) return null;
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

/**
 * Detect package manager based on lockfiles and packageManager field.
 * @param {string} targetDir
 * @param {Record<string, unknown> | null} pkg
 * @returns {'pnpm' | 'yarn' | 'npm'}
 */
function detectPackageManager(targetDir, pkg) {
  if (typeof pkg?.packageManager === 'string') {
    if (pkg.packageManager.startsWith('pnpm')) return 'pnpm';
    if (pkg.packageManager.startsWith('yarn')) return 'yarn';
    if (pkg.packageManager.startsWith('npm')) return 'npm';
  }
  if (fs.existsSync(path.join(targetDir, 'pnpm-lock.yaml'))) return 'pnpm';
  if (fs.existsSync(path.join(targetDir, 'yarn.lock'))) return 'yarn';
  return 'npm';
}

/**
 * Detect frontend / web framework from package.json and directory structure.
 * @param {string} targetDir
 * @param {Record<string, unknown> | null} pkg
 * @returns {string}
 */
function detectFramework(targetDir, pkg) {
  const deps = {
    ...(pkg?.dependencies && typeof pkg.dependencies === 'object' ? pkg.dependencies : {}),
    ...(pkg?.devDependencies && typeof pkg.devDependencies === 'object' ? pkg.devDependencies : {}),
  };

  if (deps.next) {
    const hasAppDir =
      fs.existsSync(path.join(targetDir, 'app')) ||
      fs.existsSync(path.join(targetDir, 'src', 'app'));
    const hasPagesDir =
      fs.existsSync(path.join(targetDir, 'pages')) ||
      fs.existsSync(path.join(targetDir, 'src', 'pages'));
    if (hasAppDir && hasPagesDir) return 'Next.js (App + Pages Router)';
    if (hasAppDir) return 'Next.js (App Router)';
    if (hasPagesDir) return 'Next.js (Pages Router)';
    return 'Next.js';
  }

  if (deps.nuxt) return 'Nuxt (Vue)';
  if (deps['@sveltejs/kit']) return 'SvelteKit';
  if (deps.svelte) return deps.vite ? 'Vite + Svelte' : 'Svelte';
  if (deps.vue) return deps.vite ? 'Vite + Vue' : 'Vue';
  if (deps.react) {
    if (deps.vite) return 'Vite + React';
    return 'React';
  }
  if (deps.vite) return 'Vite';
  if (deps.express || deps.fastify || deps.koa || deps.hono) return 'Express / Node';

  // Fallback: check for static HTML files
  if (
    fs.existsSync(path.join(targetDir, 'index.html')) ||
    fs.existsSync(path.join(targetDir, 'public', 'index.html'))
  ) {
    return 'Static HTML';
  }

  return pkg ? 'Node / Web Project' : 'Static HTML';
}

/**
 * Recursively collect scannable source files from targetDir.
 * @param {string} targetDir
 * @returns {string[]}
 */
function collectSourceFiles(targetDir) {
  const files = [];

  /** @param {string} dir */
  function walk(dir) {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (IGNORED_DIRS.has(entry.name) || entry.name.startsWith('.')) continue;
        walk(path.join(dir, entry.name));
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase();
        if (CODE_EXTENSIONS.has(ext) && !TEST_FILE_RE.test(entry.name)) {
          files.push(path.join(dir, entry.name));
        }
      }
    }
  }

  // Always check root HTML files
  try {
    for (const entry of fs.readdirSync(targetDir, { withFileTypes: true })) {
      if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase();
        if (ext === '.html' || ext === '.htm') {
          files.push(path.join(targetDir, entry.name));
        }
      }
    }
  } catch {
    // ignore
  }

  // Walk standard frontend directories
  for (const rootName of SCAN_ROOTS) {
    const candidate = path.join(targetDir, rootName);
    if (fs.existsSync(candidate) && fs.statSync(candidate).isDirectory()) {
      walk(candidate);
    }
  }

  // Deduplicate
  return Array.from(new Set(files)).sort();
}

/**
 * Normalize a route path.
 * @param {string} raw
 * @returns {string | null}
 */
function normalizeRoute(raw) {
  if (!raw || typeof raw !== 'string') return null;
  let route = raw.trim();
  if (!route || route === '*' || route.startsWith('http://') || route.startsWith('https://')) {
    return null;
  }
  if (!route.startsWith('/')) {
    route = `/${route}`;
  }
  // Remove trailing slash except for root
  if (route.length > 1 && route.endsWith('/')) {
    route = route.slice(0, -1);
  }
  return route;
}

/**
 * Extract Next.js App Router or Pages Router route from file path.
 * @param {string} relPath posix-style relative path
 * @returns {string | null}
 */
function extractFileBasedRoute(relPath) {
  // Next.js App Router: app/**/page.{tsx,ts,jsx,js} or src/app/**/page.{tsx,ts,jsx,js}
  const appMatch = relPath.match(/^(?:src\/)?app(?:\/(.*))?\/page\.(?:tsx|ts|jsx|js)$/);
  if (appMatch) {
    const segmentPath = appMatch[1] || '';
    const segments = segmentPath
      .split('/')
      .filter(Boolean)
      .filter((seg) => !(seg.startsWith('(') && seg.endsWith(')'))); // strip route groups
    return normalizeRoute(`/${segments.join('/')}`);
  }
  if (/^(?:src\/)?app\/page\.(?:tsx|ts|jsx|js)$/.test(relPath)) {
    return '/';
  }

  // Next.js Pages Router: pages/**/*.{tsx,ts,jsx,js} or src/pages/**/*
  const pagesMatch = relPath.match(/^(?:src\/)?pages\/(.+)\.(?:tsx|ts|jsx|js)$/);
  if (pagesMatch) {
    const inner = pagesMatch[1];
    // Skip Next.js special files & api routes
    if (inner.startsWith('_') || inner.startsWith('api/')) return null;
    const withoutIndex = inner === 'index' ? '' : inner.replace(/\/index$/, '');
    return normalizeRoute(`/${withoutIndex}`);
  }

  // Static HTML pages in root or public/
  const htmlMatch = relPath.match(/^(?:public\/)?(.+)\.html?$/i);
  if (htmlMatch) {
    const inner = htmlMatch[1];
    if (inner === 'index') return '/';
    if (inner.endsWith('/index')) return normalizeRoute(`/${inner.slice(0, -'/index'.length)}`);
    return normalizeRoute(`/${inner}.html`);
  }

  return null;
}

/**
 * Extract routes, interactive elements, and API endpoints from source file content.
 * @param {string} content
 * @param {{ routes: Set<string>, apiEndpoints: Set<string>, testIds: Set<string>, ariaLabels: Set<string>, forms: number, buttons: number }} acc
 */
function scanFileContent(content, acc) {
  // 1. React Router: <Route path="/..." />
  const reactRouteRegex = /<Route\b[^>]*\bpath\s*=\s*["'`]([^"'`]+)["'`]/g;
  for (const match of content.matchAll(reactRouteRegex)) {
    const route = normalizeRoute(match[1]);
    if (route) acc.routes.add(route);
  }

  // 2. Vue Router / React Router object config: { path: '/...' }
  const objectRouteRegex = /\bpath\s*:\s*["'`](\/[^"'`\s]*)["'`]/g;
  for (const match of content.matchAll(objectRouteRegex)) {
    const route = normalizeRoute(match[1]);
    if (route) acc.routes.add(route);
  }

  // 3. Forms & Buttons
  const formMatches = content.match(/<form\b/gi);
  if (formMatches) acc.forms += formMatches.length;

  const buttonMatches = content.match(/<button\b/gi);
  if (buttonMatches) acc.buttons += buttonMatches.length;

  // 4. data-testid="..."
  const testIdRegex = /data-testid\s*=\s*["'`]([^"'`]+)["'`]/g;
  for (const match of content.matchAll(testIdRegex)) {
    if (match[1].trim()) acc.testIds.add(match[1].trim());
  }

  // 5. aria-label="..."
  const ariaLabelRegex = /aria-label\s*=\s*["'`]([^"'`]+)["'`]/g;
  for (const match of content.matchAll(ariaLabelRegex)) {
    if (match[1].trim()) acc.ariaLabels.add(match[1].trim());
  }

  // 6. API endpoints: '/api/...' or "/api/..." or `/api/...`
  const apiRegex = /["'`](\/api\/[a-zA-Z0-9_\-/:.${}?=&]+)["'`]/g;
  for (const match of content.matchAll(apiRegex)) {
    // Strip query string for cleaner endpoint summary
    const endpoint = match[1].split('?')[0];
    if (endpoint) acc.apiEndpoints.add(endpoint);
  }
}

/**
 * Filter concrete testable routes (exclude dynamic segments like :id or [id] for direct navigation).
 * @param {string[]} routes
 * @returns {string[]}
 */
function getTestableRoutes(routes) {
  const concrete = routes.filter((r) => !r.includes(':') && !r.includes('[') && !r.includes('*'));
  return concrete.length > 0 ? concrete : ['/'];
}

/**
 * Build the structured, localized Markdown test plan.
 * @param {object} summary planProject() data
 * @param {(key: string, vars?: object) => string} t translator from i18n createT()
 */
export function buildPlanMarkdown(summary, t) {
  const {
    projectName,
    framework,
    packageManager,
    scripts,
    scannedFilesCount,
    routes,
    interactiveElements,
    apiEndpoints,
  } = summary;

  const routeRows = routes
    .map((route) => {
      const isDynamic = route.includes(':') || route.includes('[');
      const note = isDynamic ? t('plan.routeDynamic') : t('plan.routeStatic');
      return `| \`${route}\` | ${t('plan.routeChecks')} | ${note} |`;
    })
    .join('\n');

  const list = (items, render, empty) => (items.length > 0 ? items.map(render).join('\n') : `- ${empty}`);
  const none = t('plan.notDetected');

  return [
    `# ${t('plan.title', { name: projectName })}`,
    '',
    `> ${t('plan.intro')}`,
    '',
    `## 1. ${t('plan.sectionSummary')}`,
    '',
    `| ${t('plan.colItem')} | ${t('plan.colResult')} |`,
    '| --- | --- |',
    `| ${t('plan.framework')} | ${framework} |`,
    `| ${t('plan.packageManager')} | \`${packageManager}\` |`,
    `| ${t('plan.devScript')} | ${scripts.dev ? `\`${packageManager} run ${scripts.dev}\`` : none} |`,
    `| ${t('plan.testScript')} | ${scripts.test ? `\`${packageManager} run ${scripts.test}\`` : none} |`,
    `| ${t('plan.scannedFiles')} | ${scannedFilesCount} |`,
    `| ${t('plan.routes')} | ${routes.length} |`,
    `| ${t('plan.formsButtons')} | ${interactiveElements.forms} / ${interactiveElements.buttons} |`,
    `| ${t('plan.apis')} | ${apiEndpoints.length} |`,
    '',
    `## 2. ${t('plan.sectionRoutes')}`,
    '',
    `| ${t('plan.colRoute')} | ${t('plan.colChecks')} | ${t('plan.colNote')} |`,
    '| --- | --- | --- |',
    routeRows,
    '',
    `## 3. ${t('plan.sectionInteractive')}`,
    '',
    `- ${t('plan.formsCount', { count: interactiveElements.forms })}`,
    `- ${t('plan.buttonsCount', { count: interactiveElements.buttons })}`,
    '',
    `### 3.1 \`data-testid\``,
    list(interactiveElements.testIds, (id) => `- \`[data-testid="${id}"]\``, t('plan.noTestIds')),
    '',
    `### 3.2 \`aria-label\``,
    list(interactiveElements.ariaLabels, (label) => `- \`aria-label="${label}"\``, t('plan.noAriaLabels')),
    '',
    `## 4. ${t('plan.sectionApis')}`,
    '',
    list(apiEndpoints, (ep) => `- \`${ep}\``, t('plan.noApis')),
    '',
    `## 5. ${t('plan.sectionGates')}`,
    '',
    `- [ ] ${t('plan.gateHttp')}`,
    `- [ ] ${t('plan.gateRuntime')}`,
    `- [ ] ${t('plan.gateLayout')}`,
    `- [ ] ${t('plan.gateImages')}`,
    `- [ ] ${t('plan.gateA11y')}`,
    '',
    `> ${t('plan.reportOnly')}`,
    '',
  ].join('\n');
}

/**
 * Build a runnable Playwright Test spec (stored as generated.spec.ts in the run dir).
 */
export function buildGeneratedSpec(summary) {
  const testableRoutes = getTestableRoutes(summary.routes);
  const routesLiteral = JSON.stringify(testableRoutes, null, 2);

  return `import { expect, test } from '@playwright/test';

/**
 * Auto-generated by Front Test 0-Token Static Planner.
 * Framework: ${summary.framework}
 *
 * Front Test never writes this file into your project. To use it, copy it
 * into your own test folder yourself, then run:
 *   BASE_URL=http://localhost:3000 npx playwright test generated.spec.ts
 */

const BASE_URL = (process.env.BASE_URL || 'http://127.0.0.1:3000').replace(/\\/$/, '');
const ROUTES: string[] = ${routesLiteral};

const VIEWPORTS = [
  { name: 'desktop', width: 1280, height: 800 },
  { name: 'mobile', width: 390, height: 844 },
];

for (const route of ROUTES) {
  test.describe(\`Route \${route}\`, () => {
    for (const vp of VIEWPORTS) {
      test(\`[\${vp.name} \${vp.width}x\${vp.height}] loads cleanly without errors or horizontal overflow\`, async ({
        page,
      }) => {
        const pageErrors: string[] = [];
        const consoleErrors: string[] = [];
        const serverErrors: string[] = [];

        page.on('pageerror', (err) => {
          pageErrors.push(err.message || String(err));
        });
        page.on('console', (msg) => {
          if (msg.type() === 'error') {
            consoleErrors.push(msg.text());
          }
        });
        page.on('response', (res) => {
          if (res.status() >= 500) {
            serverErrors.push(\`\${res.status()} \${res.url()}\`);
          }
        });

        await page.setViewportSize({ width: vp.width, height: vp.height });
        const response = await page.goto(\`\${BASE_URL}\${route}\`, {
          waitUntil: 'networkidle',
        });

        expect(response, \`Expected response for \${route}\`).not.toBeNull();
        expect(response!.status(), \`HTTP status for \${route} must be < 400\`).toBeLessThan(400);

        const overflow = await page.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          clientWidth: document.documentElement.clientWidth,
        }));
        expect(
          overflow.scrollWidth,
          \`Horizontal overflow on \${route} (\${vp.name}): scrollWidth=\${overflow.scrollWidth} > clientWidth=\${overflow.clientWidth}\`,
        ).toBeLessThanOrEqual(overflow.clientWidth + 2);

        expect(pageErrors, \`Uncaught pageerror on \${route}\`).toEqual([]);
        expect(consoleErrors, \`console.error on \${route}\`).toEqual([]);
        expect(serverErrors, \`HTTP >= 500 on \${route}\`).toEqual([]);
      });
    }
  });
}
`;
}

/**
 * Scan a frontend project statically (0 token). PURE: reads the target
 * project only and never writes anything to disk. Persisting the plan is the
 * job of engine.mjs (into the Front Test workspace).
 *
 * @param {string} targetDir - Path to the frontend project directory.
 * @param {{ lang?: string }} [options]
 */
export function planProject(targetDir, options = {}) {
  const resolvedTarget = path.resolve(targetDir || '.');
  if (!fs.existsSync(resolvedTarget) || !fs.statSync(resolvedTarget).isDirectory()) {
    const error = new Error(`Target project directory does not exist: ${resolvedTarget}`);
    error.code = 'ENOTDIR';
    throw error;
  }
  const t = createT(options.lang);

  const pkg = readJsonSafe(path.join(resolvedTarget, 'package.json'));
  const projectName =
    (typeof pkg?.name === 'string' && pkg.name.trim()) || path.basename(resolvedTarget);
  const framework = detectFramework(resolvedTarget, pkg);
  const packageManager = detectPackageManager(resolvedTarget, pkg);

  const rawScripts =
    pkg?.scripts && typeof pkg.scripts === 'object' ? /** @type {Record<string, string>} */ (pkg.scripts) : {};
  const devScriptName = rawScripts.dev ? 'dev' : rawScripts.start ? 'start' : null;
  const testScriptName = rawScripts['test:unit']
    ? 'test:unit'
    : rawScripts.test
      ? 'test'
      : null;

  const files = collectSourceFiles(resolvedTarget);
  const acc = {
    routes: new Set(),
    apiEndpoints: new Set(),
    testIds: new Set(),
    ariaLabels: new Set(),
    forms: 0,
    buttons: 0,
  };
  let routesDetected = false;

  for (const absFile of files) {
    const relPosix = path.relative(resolvedTarget, absFile).split(path.sep).join('/');
    const fileRoute = extractFileBasedRoute(relPosix);
    if (fileRoute) {
      acc.routes.add(fileRoute);
    }

    let content = '';
    try {
      content = fs.readFileSync(absFile, 'utf8');
    } catch {
      continue;
    }
    scanFileContent(content, acc);
  }

  routesDetected = acc.routes.size > 0;
  if (!routesDetected) {
    acc.routes.add('/');
  }

  const routes = Array.from(acc.routes).sort();
  const apiEndpoints = Array.from(acc.apiEndpoints).sort();
  const interactiveElements = {
    forms: acc.forms,
    buttons: acc.buttons,
    testIds: Array.from(acc.testIds).sort(),
    ariaLabels: Array.from(acc.ariaLabels).sort(),
  };

  const summary = {
    projectName,
    projectDir: resolvedTarget,
    framework,
    packageManager,
    scripts: {
      dev: devScriptName,
      test: testScriptName,
      all: rawScripts,
    },
    hasPackageJson: Boolean(pkg),
    scannedFilesCount: files.length,
    routesDetected,
    routes,
    testableRoutes: getTestableRoutes(routes),
    interactiveElements,
    apiEndpoints,
  };

  return {
    ...summary,
    planMarkdown: buildPlanMarkdown(summary, t),
    generatedSpec: buildGeneratedSpec(summary),
  };
}
