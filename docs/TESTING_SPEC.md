# Front Test 測試與品質防線規範（TESTING_SPEC）

本文件為 **Front Test（通用 0 Token 前端測試與可視化驗收工具）** 測試體系的唯一真相來源（Single Source of Truth），適用於所有 AI coding agents 與開發／審查人員。所有程式碼變更、工具本體維護、跨專案接入範本與批次驗收均須嚴格遵循本規範。

---

## 1. 核心架構與設計原則

Front Test 採用**確定性 0 Token 測試為主、瀏覽器探索為最後手段**的五道分層防線：

1. **單元與契約層（`pnpm test:unit` + `pnpm test:scripts`）**：以 TypeScript 型別檢查、ESLint、Node 測試與 Vitest 覆蓋 CLI／守門腳本回歸、純邏輯、Schema 契約與工具本體邏輯。
2. **真實資料庫與權限層（`pnpm test:db`）**：透過 Docker Compose 或隔離臨時 PostgreSQL 啟動真實資料庫與 Flyway，驗證非 superuser 角色的 RLS（Row-Level Security）、權限矩陣與配額防線。
3. **元件與互動無障礙層（`pnpm test:ui`）**：透過 Storybook 9（`@storybook/addon-vitest` + `@storybook/addon-a11y`）在真實瀏覽器中 0 Token 執行元件四態、無障礙檢查與互動 `play` 測試。
4. **核心端對端防線（`pnpm test:e2e`）**：以 Playwright Test 針對每批 3～5 條抗脆核心路徑執行全棧驗證，內建錯誤硬失敗守門（`pageerror` / `console.error` / HTTP `>= 500` / `requestfailed`）與頁面級 A11y 檢查，產出原生 HTML Report、流程錄影與雙 viewport 截圖。
5. **防作弊與個人路徑洩漏硬閘門（`pnpm check:integrity` / `pnpm front-test check`）**：強制阻擋新增跳過／聚焦測試標記、空測試體、永真斷言、Lint／TS 忽略繞過，以及任何追蹤檔案中硬編碼本機個人路徑（`/Users/<username>/`、`/home/<username>/`、`C:\Users\<username>\`），並對同一次變更同時異動實作與測試檔／`play` 斷言輸出標紅審查清單。

---

## 2. 專案目錄契約

倉庫明確區分為**通用工具本體**與**內建驗證靶場（`examples/reference-app/`）**：

```text
.
├── AGENTS.md                        # 跨工具 AI coding agent 統一入口（Antigravity／Claude Code／Codex）
├── bin/
│   └── front-test.mjs               # 統一 CLI（run / plan / ui / dashboard / init / check / diagnose / report）
├── templates/                       # 供 front-test init 複製到外部專案的零耦合標準範本
│   ├── e2e-fixtures.ts              # 通用 Playwright 錯誤硬失敗＋A11y 守門範本
│   ├── pre-commit                   # 通用 .githooks/pre-commit 範本
│   └── ACCEPTANCE_TEMPLATE.md       # 通用開工 5～10 分鐘驗收單範本
├── apps/
│   └── dashboard/                   # @front-test/dashboard：跨專案測試與驗收可視化中控台（:4180）
├── scripts/
│   ├── check-test-integrity.mjs     # 防作弊掃描腳本（CI 與 pre-commit 共用）
│   ├── playwright-diagnose.mjs      # 瀏覽器卡關診斷限額 wrapper（≤10 步、≤2 快照、超限標未驗證）
│   ├── generate-acceptance-report.mjs # 結構化 Markdown 批次驗收報告生成器
│   └── test-scripts.mjs             # CLI 與守門腳本自我回歸測試
├── docs/
│   ├── USER_MANUAL.md               # 通用前端測試工具用戶手冊
│   ├── TESTING_SPEC.md              # 本規範（唯一真相來源）
│   ├── ACCEPTANCE_TEMPLATE.md       # 每批開工用 acceptance.md 標準範本
│   ├── GITHUB_BENCHMARK.md          # 業界標竿對照與差距分析
│   ├── batches/                     # 各批次開工與驗收紀錄
│   └── reports/                     # 自動產出之驗收與簽核報告
├── .agents/
│   └── skills/
│       └── front-test-engineering/
│           └── SKILL.md             # 本專案 AI coding agent 操作技能規範
├── .githooks/
│   └── pre-commit                   # 本機提交前防作弊檢查
├── .github/workflows/
│   └── ci.yml                       # CI 流程（防作弊 + 全量 0 Token 門禁）
└── examples/
    └── reference-app/               # 內建端對端驗證靶場（僅供 pnpm verify 驗證工具本身）
        ├── packages/
        │   ├── core/                # @front-test/core（Schema、XSS 消毒、縮放／歷史引擎與元件範例）
        │   ├── api/                 # @front-test/api（API、OpenAPI 3.1、CASL、RLS 連線池與配額範例）
        │   └── connector/           # @front-test/connector（ACP 契約與安全 Git CLI 封裝範例）
        ├── apps/
        │   ├── web/                 # @front-test/web（React 18 + Vite + Tailwind + Storybook 9 靶場）
        │   └── extension/           # @front-test/extension（Chrome Extension MV3 最小權限守門範例）
        ├── db/
        │   └── migrations/          # Flyway SQL migrations（含 FORCE RLS policy）
        ├── e2e/                     # Playwright 靶場 E2E 測試與 playwright.config.ts
        └── docker-compose.test.yml  # 靶場測試用 PostgreSQL + Flyway 環境
```

---

## 3. 技術棧分批納管表（工具本體與內建驗證靶場）

| 模組／技術棧 | 納管範圍 | 測試手段（全 0 Token） | 架構規則與測試邊界 |
|---|---|---|---|
| **工具本體：CLI、腳本與中控台**<br>`bin/`、`templates/`、`scripts/`、`apps/dashboard/` | **核心本體** | `node --test scripts/test-scripts.mjs` + `Vitest`（`@front-test/dashboard`）+ `typecheck` + `lint` | CLI 須為零額外依賴純 Node ESM；`init` 預設不覆蓋既有檔案；中控台僅允許白名單指令並對輸出剝除 ANSI 跳脫碼，支援跨專案路徑切換。 |
| **驗證靶場：Core 共用層**<br>`examples/reference-app/packages/core` | **內建靶場** | `Vitest` + `Storybook 9`（`addon-vitest` + `addon-a11y`） | 驗證 DOM＋獨立 Overlay 控制層、Zod／JSON Schema round-trip、XSS 消毒 fixture、縮放座標換算與 IME／undo／非 100% 縮放 `play` 互動（見第 4 節）。 |
| **驗證靶場：前端與 E2E**<br>`examples/reference-app/apps/web`、`e2e/` | **內建靶場** | `Storybook 9`（四態 story）+ `Playwright Test`（核心 E2E、錄影、雙 viewport 截圖、錯誤與 A11y 硬守門） | 元件必備 `default / loading / error / empty` 四態；核心 E2E 只鎖 URL、API／DB 結果與穩定 `data-testid`／ARIA；必測「切換租戶後前端快取清零」。 |
| **驗證靶場：後端＋DB／RLS**<br>`examples/reference-app/packages/api`、`db/` | **內建靶場** | `Vitest` + 真實 PostgreSQL（Docker Compose 或隔離本機 PG）跑 `pnpm test:db` | **嚴禁 mock RLS**。強制非 superuser 角色 `app_user`、`ENABLE`＋`FORCE ROW LEVEL SECURITY`、fail-closed、連線池 `SET LOCAL` 切租戶零殘留、CASL 與 RLS 同矩陣對照與配額／計費 501 守門（見第 5 節）。 |
| **驗證靶場：本機連接器**<br>`examples/reference-app/packages/connector` | **內建靶場** | `Vitest` + 真實臨時 Git repo 純 Node 整合測試（嚴禁 mock `git`） | 驗證 ACP JSON-RPC Zod 契約、真實 `git` CLI 候選分支／提交／diff 與 `execFileSync` 陣列傳參／路徑穿越防護。 |
| **驗證靶場：Chrome Extension MV3**<br>`examples/reference-app/apps/extension` | **內建靶場** | `Vitest`（靜態 HTML fixture + `manifest.json` 權限守門）+ `tsc --noEmit`（`checkJs`） | 驗證 Manifest V3 最小權限守門（僅 `activeTab`、`scripting`）與純函式 DOM 採集 round-trip 及 XSS 剝除。 |
| **macOS 原生介面**<br>Swift、AppKit | **排除** | 獨立使用 Xcode `XCTest`／`XCUITest` | 不納入本工具的 `pnpm`／Playwright 測試管線。 |

---

## 4. 互動元件、XSS 與縮放測試規則（靶場驗證基準）

適用於含富互動／外部 HTML 預覽的前端專案與內建驗證靶場（`examples/reference-app/packages/core`）：

### 4.1 編輯器架構（DOM 為主＋獨立 Overlay 控制層）
- 主體採 **HTML/CSS + React DOM** 渲染，直接複用瀏覽器原生排版與中文輸入法（IME）。
- 選取框、拖曳把手、resize 控制點與輔助線置於**獨立 SVG/DOM Overlay 控制層**，與文件內容分離。
- 外層畫布使用 CSS `transform: scale()` 進行縮放與平移。

### 4.2 外部 HTML 預覽 XSS 防護（防 Stored XSS）
- 外部採集匯入的 HTML 預覽必須隔離於 **`sandbox=""` iframe**（禁止開啟 `allow-same-origin`）。
- 匯入與渲染前必須經過嚴格 HTML/CSS 消毒器（如 DOMPurify），強制剝除 `<script>`、`on*` 事件屬性、`javascript:` / `vbscript:` / `data:text/html` URL 與巢狀 `<iframe>` / `<object>` / `<embed>`，並以 `test:unit` XSS fixture 鎖定。

### 4.3 互動與縮放規則
- 螢幕座標與畫布邏輯座標換算須抽為純 TypeScript 函式，並於 `test:unit` 覆蓋多種縮放倍率（如 `0.5x`、`1x`、`1.5x`、`2x`）。
- Storybook 9 `play` 互動測試固定覆蓋：
  1. **中文 IME 組字**（`compositionstart` / `compositionend` 期間不誤觸快捷鍵或提前寫入 undo 歷史）。
  2. **Undo / Redo 快捷鍵**（`Ctrl/Cmd+Z`、`Ctrl/Cmd+Shift+Z`、`Ctrl+Y`）。
  3. **非 100% 縮放倍率下的拖曳與 resize 命中**（經過 `sandbox=""` iframe 不遺失 `pointermove`）。

---

## 5. 多租戶後端、RLS 與配額防線規則（靶場驗證基準）

適用於含多租戶資料庫的專案與內建驗證靶場（`examples/reference-app/packages/api`、`examples/reference-app/db/`）：

- **非 superuser 連線**：應用與 `test:db` 必須使用無 `BYPASSRLS` 權限的 `app_user` 角色。
- **強制 RLS 與 Fail-Closed**：多租戶資料表須同時啟用 `ENABLE ROW LEVEL SECURITY` 與 `FORCE ROW LEVEL SECURITY`；未設定 `app.current_tenant_id` 時，查詢回傳 0 筆、寫入一律拒絕。
- **連線池零殘留**：所有租戶查詢須在交易內使用 `SET LOCAL app.current_tenant_id = ...`，歸還連線後無殘留上下文。
- **CASL 與 RLS 一致性**：`owner` / `editor` / `viewer` 權限矩陣須同時在應用層與資料庫層驗證一致。
- **免費期防濫用與計費骨架**：必測單租戶專案數量上限、匯入大小上限（`413`）與 API rate limit（`429`）；未啟用計費路由（如 `/api/billing/*`）須預設關閉並回傳 `404` 或 `501`，由自動化測試鎖定。
- **資料庫測試重置策略**：`test:db` 使用交易回滾或 `TRUNCATE ... RESTART IDENTITY CASCADE` 確保每次重跑完全乾淨。

---

## 6. 統一 CLI 與 0 Token 指令契約

所有指令均須在 CI 與本機以 0 Token 確定性執行：

| 指令 | 涵蓋範圍 | 執行環境 | 失敗處置 |
|---|---|---|---|
| `pnpm front-test run <url \| dir>` | 對任意執行中的網站或本機前端專案執行全自動健檢與測試 | Node.js + Playwright | 立即回報錯誤 |
| `pnpm front-test plan [dir]` | 0 Token 靜態掃描專案並自動產出 `front-test.plan.md` 與 `front-test.generated.spec.ts` | 純 Node.js | 立即回報錯誤 |
| `pnpm front-test init <dir>` | 將防作弊、個人路徑守門、診斷限額、pre-commit、E2E 守門與選用驗收單範本安裝到任意外部專案 | 純 Node.js | 立即回報錯誤 |
| `pnpm front-test check [dir]` / `pnpm check:integrity` | 偵測新增 `skip`/`only`/`fixme`/`todo`、空測試體、永真斷言、Lint/TS 忽略繞過與硬編碼本機個人路徑；標紅同次實作＋測試異動 | 純 Node.js | 立即阻擋提交／合併 |
| `pnpm test:scripts` | CLI（`bin/front-test.mjs`）與 `scripts/*.mjs` 防作弊／診斷／報告腳本自我回歸測試 | 純 Node.js | 立即阻擋合併 |
| `pnpm test:unit` | TypeScript 型別檢查、ESLint、Vitest（中控台與內建靶場各套件單元與 HTTP 契約測試） | 純 Node.js | 立即阻擋合併 |
| `pnpm test:db` | 真實 PostgreSQL 16 + Flyway → RLS 防假綠燈、fail-closed、連線池切租戶零殘留、CASL／RLS 對照與配額上限 | Docker Compose 或隔離本機 PG | 立即阻擋合併 |
| `pnpm test:ui` | Storybook 9 + `@storybook/addon-vitest` + `@storybook/addon-a11y`（四態元件＋互動 `play`） | 真實瀏覽器（Playwright provider） | 立即阻擋合併 |
| `pnpm test:e2e` | 全棧環境 → Playwright Test 核心 E2E（含錯誤硬失敗與頁面 A11y 守門）＋錄影＋桌機（`1280×800`）與手機（`390×844`）截圖 | Playwright + 全棧 | 立即阻擋合併 |
| `pnpm verify` | 依序串聯執行上述全套 0 Token 門禁 | 完整環境 | 任一失敗即中止 |

---

## 7. 全自動工作流（人工核對與批次簽核為選用）

Front Test **預設全自動執行**，不強制要求人工開工核對或人工批次簽核；人類僅在想查看結果或合規留存時介入：

| 階段 | 負責方 | 具體動作 | 節奏與約束 |
|---|---|---|---|
| **1. 自動規劃（預設跳過人工開工）** | AI／工具全自動（人工核對**選用 Optional**） | 透過 `front-test plan ./your-app` 0 Token 自動偵測路由、表單與 API 並產出 `front-test.plan.md` 與 `front-test.generated.spec.ts`。僅在團隊有合規或高風險需求時，才選用 `docs/ACCEPTANCE_TEMPLATE.md` 請人工開工核對 | 預設人 0 分鐘（全自動直接開工） |
| **2. 開發期** | AI 自主迴圈 | 邏輯與權限採「介面可見、實作不可見」；僅跑確定性測試作為背壓。預設 0 次開啟瀏覽器；僅在真卡關時於乾淨子 session 執行 `pnpm front-test diagnose`（≤10 步、≤2 次快照，超限標「未驗證」） | 人 0 分鐘；內循環 0 Token |
| **3. 批次打包與門禁** | CI 全自動 | 依序執行防作弊與個人路徑檢查、`typecheck`、`lint`、`build` 與全套 0 Token 測試，產出 Playwright HTML Report（含短片與雙 viewport 截圖）。任何測試失敗、個人路徑洩漏或核心條件標記「未驗證」均阻擋合併 | 人 0 分鐘；全 0 Token |
| **4. 檢視與簽核（選用 Optional）** | 人類按需查看 | 人類只在想看結果時開啟 `pnpm front-test ui [專案路徑]`，檢視雙 viewport 截圖、E2E 錄影、CI 標紅測試異動，或按需勾選第 8 節清單匯出簽核報告 | 選用（可完全跳過） |

---

## 8. 高風險檢查清單（選用 Optional，供高風險變更或合規留存參考）

本清單預設由自動化測試與 CI 守門把關；當團隊執行高風險變更或需要人工批次簽核時，可選用逐項確認（未涉及之項目註記 N/A）：

- [ ] **資料庫 Migration**：所有 SQL migration 變更無破壞性資料遺失且可重複套用。
- [ ] **RLS / 權限規則**：多租戶表維持 `ENABLE` + `FORCE ROW LEVEL SECURITY`、非 superuser 隔離與 fail-closed。
- [ ] **正式環境金鑰與敏感設定**：無任何密鑰寫死於程式碼或設定檔。
- [ ] **計費骨架路由狀態**：未啟用之計費路由（如 `/api/billing/*`）保持關閉並回傳 `404` 或 `501`。
- [ ] **資料格式向下相容**：既有版本資料結構與匯入格式通過 round-trip 測試。
- [ ] **XSS 消毒與隔離規則異動**：任何消毒器白名單放寬或 `sandbox` iframe 屬性變更均經人工審閱。
- [ ] **瀏覽器擴充 `manifest.json` 權限變更**：未新增非必要主機權限或敏感權限。
- [ ] **CI 標紅測試檔變動**：凡同 PR 同時修改實作與測試檔／`play` 斷言，已確認非為降低斷言強度而修改。

---

## 9. 未來演進觸發條件

以下項目於初期刻意不啟用，待明確達到對應觸發條件後再行補齊：

| 觸發條件 | 補上的層／項目 |
|---|---|
| **開始有真實流量（正式上線）** | 1. 導入 **Feature Flag 灰度發布**與 **Sentry Session Replay**（監測線上 JS 錯誤、rage click 與 dead click）。<br>2. UI 趨於穩定後，啟用 `toMatchAriaSnapshot` 與本機 Docker `toHaveScreenshot`（視覺基準圖於批次確認時由人核准）。 |
| **未來開啟付費／金流** | 1. 於 `pnpm test:db` 補齊**計費 4 類確定性測試**：冪等鍵重送、webhook 重複／亂序送達與簽章失敗必拒、併發扣額度防超賣、方案降級／取消後權限即時回收。<br>2. 必簽清單加回「計費 API 與金流頁外部 script 盤點」；優先採用金流商託管付款頁（如 Stripe Checkout／Hosted iframe）以縮小 PCI DSS 6.4.3／11.6.1 合規範圍。 |
