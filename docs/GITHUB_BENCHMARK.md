# GitHub 同類測試與驗證工具基準對比（Benchmark）

> 本文件以 **0 Token 確定性測試為主、瀏覽器探索為最後手段** 為核心準則，對照 GitHub 主流前端測試、契約驗證與 AI 瀏覽器工具，明確區分「已內化的 0 Token 高價值能力」與「刻意不引入的高 Token／SaaS 項目」。

---

## 1. 同類開源與生態專案基準對比表

| 對標工具 / 專案 | 核心能力 | 本專案對應實作與取捨 | Token 成本 | 決策定位 |
|---|---|---|---|---|
| **Playwright** (`microsoft/playwright`) | 跨瀏覽器 E2E、Trace/HTML/JSON/GitHub Reporters、`pageerror`/網路攔截 | 已採用（`e2e/`）：核心流程 + `fixtures.ts` 攔截 `pageerror`/`console.error`/5xx/`requestfailed` 硬失敗 + 原生 HTML/JSON/GitHub 報告 | **0 Token** | ✅ 已補全 |
| **Storybook v9** (`storybookjs/storybook`) | 元件隔離、`play` 互動測試、Vitest 瀏覽器整合 | 已採用（`apps/web/`、`pnpm test:ui`）：元件狀態與縮放拖曳互動皆於 Storybook 9 確定性驗證 | **0 Token** | ✅ 已補全 |
| **axe-core** (`dequelabs/axe-core`, `@axe-core/playwright`) | 自動化 WCAG 無障礙規則掃描 | 已採用：元件級（Storybook a11y）+ 頁面級（`@axe-core/playwright` 斷言 `violations === []`）雙層守門 | **0 Token** | ✅ 已補全 |
| **openapi-ts / zod-to-openapi** | OpenAPI 3.1 單一真相與契約漂移防線 | 已內化輕量零重依賴實作（`packages/api/`）：由 `contracts.ts` Zod schema 確定性生成 `openapi.json`，`openapi.test.ts` 逐字節比對防漂移並驗證 `GET /openapi.json` | **0 Token** | ✅ 已補全 |
| **MSW** (`mswjs/msw`) | 網路層 API Mock（Service Worker / Node 攔截） | 刻意不作為核心主線：本專案 API / DB 採真實 Fastify HTTP + 真實 PostgreSQL（Flyway + RLS `app_user`）整合驗證，避免 Mock 與真實權限／SQL 脫節 | 0 Token | ⚖️ 按需保留，不取代真實整合測 |
| **StrykerJS** (`stryker-mutator/stryker-js`) | Mutation Testing（變異測試，衡量測試有效度） | 現階段改以 **V8 覆蓋率門檻（70%）+ `check-test-integrity.mjs` 防作弊守門** 取得高性價比；Stryker 執行時間長，不納入每筆 PR 必跑 | 0 Token（高 CPU） | ⏸️ 刻意不納入每筆 PR |
| **Argos** (`argos-ci/argos`) | 雲端視覺回歸截圖比對 SaaS | 刻意不引入第三方 SaaS：改以 Playwright 原生 HTML Report 附帶桌機（`1280×800`）／手機（`390×844`）截圖與錄影，由人工於批次必簽清單核對 | SaaS 付費 | ❌ 刻意不跟風 |
| **Playwright MCP** (`microsoft/playwright-mcp`) | 透過 MCP 讓 LLM 逐步操作瀏覽器與讀取 Accessibility Tree | 僅作極端卡關時的最後診斷手段，且嚴格受 `scripts/playwright-diagnose.mjs` 硬上限約束（單次 ≤10 步、≤2 次快照，超限即停標記 `未驗證`） | **高 Token** | ⚠️ 嚴格限額、禁作常規測試 |
| **agent-browser** | AI Agent 驅動式瀏覽器自動化 CLI | 同上：不作為常規測試執行器，避免非確定性與 Token 失控；所有回歸必須沉澱為 0 Token 的 `unit`/`db`/`ui`/`e2e` | **高 Token** | ❌ 刻意不跟風 |
| **Midscene / Stagehand** (`web-infra-dev/midscene`, `browserbase/stagehand`) | 視覺模型／LLM 語意定位元素、自然語言驅動 E2E | 刻意不引入：自然語言定位具非確定性、易遮蔽真實 DOM/ARIA 缺陷且每次 CI 均消耗 LLM Token；本專案強制約定穩定 `data-testid` 與 ARIA role | **極高 Token** | ❌ 刻意不跟風 |

---

## 2. 已補全的 0 Token 高價值能力

1. **五道確定性關卡（`ci.yml`，全數鎖定 `ubuntu-24.04`）**：`integrity-guard` → `unit`（含 `test:scripts`） / `db`（真實 Postgres + Flyway + RLS） / `ui`（Storybook 9） → `e2e`（Playwright + A11y） → `summary`（自動寫入 `$GITHUB_STEP_SUMMARY`）。
2. **強化版防作弊守門（`scripts/check-test-integrity.mjs` + `scripts/test-scripts.mjs`）**：硬阻擋 `skip`/`only`/`fixme`/`todo`/`xit`/`xtest`/`xdescribe`/`fit`/`fdescribe`、空測試體、永真斷言（`expect(true).toBe(true)` 等）與測試檔 `eslint-disable`/`@ts-ignore`/`@ts-nocheck`；對同批改動實作＋測試與被註解的 `// expect(` 輸出標紅警告。
3. **OpenAPI 3.1 單一真相與漂移守門**：Zod 契約直出確定性 `openapi.json`，CI 逐字節比對防文件與實作漂移。
4. **核心套件 V8 覆蓋率門檻**：`@vitest/coverage-v8` 強制 `lines / functions / statements >= 70%`。
5. **頁面級 A11y 與執行期錯誤硬失敗**：Playwright `fixtures.ts` 自動攔截 `pageerror`、`console.error`、`status >= 500` 與 `requestfailed`，並整合 `@axe-core/playwright`。
6. **Chrome Extension MV3 Classic Script 真實沙箱驗證**：透過 `node:vm` 驗證 `content.js` 無頂層 ESM 語法、重複注入冪等不報錯，且輸出直通 `@front-test/core` XSS 消毒與 Schema 驗證。
7. **統一驗收交付報告（`scripts/generate-acceptance-report.mjs`）**：彙整五道關卡、防作弊狀態、V8 覆蓋率與人工必簽清單至 `docs/reports/latest-acceptance-report.md` 與 `$GITHUB_STEP_SUMMARY`。

---

## 3. 刻意不跟風的高 Token／SaaS 項目

- **LLM 驅動 E2E（Midscene / Stagehand / agent-browser 常態化）**：拒絕在 CI 中以模型推論取代穩定 `data-testid` / ARIA 斷言，確保測試 100% 確定性、0 Token 成本且可離線重現。
- **無上限的瀏覽器 Agent 探索（無預算限制的 Playwright MCP 迴圈）**：強制由 `playwright-diagnose.mjs` 控管步數（≤10）與快照數（≤2），超限即輸出 `UNVERIFIED` 並拒絕自動重試。
- **付費視覺回歸 SaaS（Argos / Percys 等）與重型變異測試（每筆 PR 跑 StrykerJS）**：避免外部帳號綁定、雜訊截圖誤報與過長 CI 等待時間，維持精簡高效的本地與 GitHub Actions 驗證閉環。
