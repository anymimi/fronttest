/**
 * Front Test — 0 Token 靜態自動規劃與測試用例生成器
 * Zero-Token Static Project Planner & Playwright Test Generator.
 * Pure Node ESM, zero external dependencies.
 */

import fs from 'node:fs';
import path from 'node:path';

const SCAN_ROOTS = ['src', 'app', 'pages', 'public'];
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
]);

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
        if (CODE_EXTENSIONS.has(ext)) {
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
 * Build the structured Markdown acceptance & test plan (front-test.plan.md).
 */
function buildPlanMarkdown(summary) {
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
      const note = isDynamic ? '動態路由（需代入測試 ID）' : '靜態可直達路由';
      return `| \`${route}\` | HTTP < 400、零 pageerror、零 console.error、零 5xx、1280×800 & 390×844 無橫向溢出 | ${note} |`;
    })
    .join('\n');

  const testIdList =
    interactiveElements.testIds.length > 0
      ? interactiveElements.testIds.map((id) => `- \`[data-testid="${id}"]\``).join('\n')
      : '- （尚未偵測到 `data-testid`，建議為關鍵互動元件補上穩定選擇器）';

  const ariaLabelList =
    interactiveElements.ariaLabels.length > 0
      ? interactiveElements.ariaLabels.map((label) => `- \`aria-label="${label}"\``).join('\n')
      : '- （尚未偵測到 `aria-label`）';

  const apiList =
    apiEndpoints.length > 0
      ? apiEndpoints.map((ep) => `- \`${ep}\``).join('\n')
      : '- （尚未於前端程式碼偵測到 `/api/...` 端點）';

  return `# Front Test 自動化驗收計畫（${projectName}）

> 本文件由 **Front Test 0 Token 靜態規劃引擎** 自動掃描產生，無需人工撰寫驗收條件即可直接執行測試。

## 1. 專案偵測摘要

| 項目 | 偵測結果 |
| --- | --- |
| 專案框架 | ${framework} |
| 套件管理器 | \`${packageManager}\` |
| 開發啟動腳本 | ${scripts.dev ? `\`${packageManager} run ${scripts.dev}\`` : '（未偵測）'} |
| 測試腳本 | ${scripts.test ? `\`${packageManager} run ${scripts.test}\`` : '（未偵測）'} |
| 靜態掃描檔案數 | ${scannedFilesCount} |
| 偵測路由數 | ${routes.length} |
| 偵測表單 / 按鈕數 | ${interactiveElements.forms} forms / ${interactiveElements.buttons} buttons |
| 偵測 API 端點數 | ${apiEndpoints.length} |

## 2. 路由驗收矩陣（自動生成）

| 路由 | 必檢自動化守門項目 | 備註 |
| --- | --- | --- |
${routeRows}

## 3. 互動元素與表單檢核

- 偵測表單（\`<form>\`）：**${interactiveElements.forms}** 個
- 偵測按鈕（\`<button>\`）：**${interactiveElements.buttons}** 個

### 3.1 偵測到的 \`data-testid\` 選擇器
${testIdList}

### 3.2 偵測到的 \`aria-label\` 無障礙標記
${ariaLabelList}

## 4. 偵測到的 API 端點（錯誤守門對象）

${apiList}

## 5. 全域自動化品質守門（零 Mock 驗證）

- [ ] **HTTP 狀態守門**：所有可直達路由回傳 HTTP \`< 400\`，無未處理 \`>= 500\` 伺服器錯誤。
- [ ] **零執行期錯誤**：全流程零未捕獲 \`pageerror\`、零 \`console.error\`、零 \`requestfailed\`。
- [ ] **響應式版面守門**：桌機（\`1280×800\`）與手機（\`390×844\`）皆滿足 \`scrollWidth <= clientWidth + 2\`（無橫向溢出）。
- [ ] **視覺完整性守門**：頁面圖片皆正常載入（零 \`naturalWidth === 0\` 破圖）。
- [ ] **WCAG A11y 無障礙檢查**：關鍵頁面無嚴重無障礙違規。
`;
}

/**
 * Build the directly runnable Playwright Test spec (front-test.generated.spec.ts).
 */
function buildGeneratedSpec(summary) {
  const testableRoutes = getTestableRoutes(summary.routes);
  const routesLiteral = JSON.stringify(testableRoutes, null, 2);

  return `import { expect, test } from '@playwright/test';

/**
 * Auto-generated by Front Test 0-Token Static Planner.
 * Framework: ${summary.framework}
 *
 * Run with:
 *   BASE_URL=http://localhost:3000 npx playwright test front-test.generated.spec.ts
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
 * Scan a frontend project statically (0 Token) and generate acceptance plan & Playwright spec.
 *
 * @param {string} targetDir - Path to the frontend project directory.
 * @param {{ write?: boolean, outDir?: string }} [options]
 */
export function planProject(targetDir, options = {}) {
  const resolvedTarget = path.resolve(targetDir || '.');
  if (!fs.existsSync(resolvedTarget) || !fs.statSync(resolvedTarget).isDirectory()) {
    throw new Error(`Target project directory does not exist: ${resolvedTarget}`);
  }

  const shouldWrite = options.write !== false;
  const outDir = options.outDir
    ? path.resolve(options.outDir)
    : path.join(resolvedTarget, 'front-test-output');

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

  if (acc.routes.size === 0) {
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
    outDir,
    framework,
    packageManager,
    scripts: {
      dev: devScriptName,
      test: testScriptName,
      all: rawScripts,
    },
    scannedFilesCount: files.length,
    routes,
    interactiveElements,
    apiEndpoints,
  };

  const planMarkdown = buildPlanMarkdown(summary);
  const generatedSpec = buildGeneratedSpec(summary);

  let planPath = null;
  let specPath = null;

  if (shouldWrite) {
    fs.mkdirSync(outDir, { recursive: true });
    planPath = path.join(outDir, 'front-test.plan.md');
    specPath = path.join(outDir, 'front-test.generated.spec.ts');
    fs.writeFileSync(planPath, planMarkdown, 'utf8');
    fs.writeFileSync(specPath, generatedSpec, 'utf8');
  }

  return {
    ...summary,
    planMarkdown,
    generatedSpec,
    files: {
      planPath,
      specPath,
    },
  };
}
