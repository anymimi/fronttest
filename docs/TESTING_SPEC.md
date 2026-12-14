# Front Test 測試與品質防線規範（TESTING_SPEC）

本文件為 **Front Test（獨立、唯讀報告型、低 Token 前端測試產品）** 測試體系的唯一真相來源（Single Source of Truth），適用於所有 AI coding agents 與開發／審查人員。所有程式碼變更、工具本體維護、手動範本與選用人工審查均須嚴格遵循本規範。

---

## 1. 核心架構與設計原則

Front Test 堅持**「唯讀報告型（Report-Only）、確定性 0 Token 為主、瀏覽器探索為最後手段、AI 助手預設關閉且嚴格唯讀」**的工程架構：

### 1.1 產品硬邊界（Report-Only & State Management）
- **絕不修改目標專案**：任何 CLI 指令或 Web UI 操作皆不得於目標專案建立、修改或刪除檔案；所有執行狀態、報告（`report.json`、`report.md`、`report.html`、`report.junit.xml`、`report.sarif.json`）、截圖、靜態產出的 `plan.md` / `generated.spec.ts` 與選用人工筆記（`notes.md`）皆存於專屬工作區 **`$FRONT_TEST_HOME`**（預設 **`~/.front-test`**）。`--out <dir>` 亦拒絕寫入目標專案內部（`EINSIDETARGET`）。
- **明確狀態機**：每次執行均透過 `src/workspace.mjs` 進行原子寫入與狀態轉換：`queued → running → passed | failed | error`，`queued | running → cancelled`；支援穩定問題指紋（`fingerprint`）與跨次比對（`diff`：新增／已修復／持續存在）。
- **選用唯讀 AI 測試助手（BYOK）**：預設關閉；API Key 僅駐留於環境變數（`FRONT_TEST_LLM_API_KEY`）或執行期記憶體，**絕不寫入磁碟**；工具清單僅含唯讀查詢工具（`list_runs`、`get_run_summary`、`list_issues`、`get_issue`、`get_plan`、`diff_runs`），絕不改寫程式碼或改變確定性通過／失敗判定。
- **EN / 繁體中文雙語一致**：CLI（`src/i18n/`）與 Web UI（`apps/dashboard/src/i18n/`）須維持 EN 與 zh-TW 鍵值與佔位符 100% 對等，禁止於前端元件 `.tsx` 硬編碼中文。

### 1.2 工具倉五道 0 Token 驗證防線
1. **單元、檢查模組與腳本層（`pnpm test:unit` + `pnpm test:scripts`）**：以 TypeScript 型別檢查、ESLint、Node 測試（`test-scripts.mjs`、`test-checks.mjs`、`test-assistant.mjs`）與 Vitest 覆蓋 CLI、唯讀守門、狀態機、P0/P1 確定性檢查、CI 輸出器、唯讀 AI 助手、Web UI（含 i18n 守門）與靶場套件。
2. **真實資料庫與權限層（`pnpm test:db`）**：透過 Docker Compose 或隔離臨時 PostgreSQL 啟動真實資料庫與 Flyway，驗證非 superuser 角色的 RLS（Row-Level Security）、權限矩陣與配額防線。
3. **元件與互動無障礙層（`pnpm test:ui`）**：透過 Storybook 9（`@storybook/addon-vitest` + `@storybook/addon-a11y`）在真實瀏覽器中 0 Token 執行元件四態、無障礙檢查與互動 `play` 測試。
4. **核心端對端防線（`pnpm test:e2e`）**：以 Playwright Test 針對抗脆核心路徑執行全棧驗證，內建錯誤硬失敗守門（`pageerror` / `console.error` / HTTP `>= 500` / `requestfailed`）與頁面級 A11y 檢查，產出原生 HTML Report、流程錄影與雙 viewport 截圖。
5. **防作弊與個人路徑洩漏硬閘門（`pnpm check:integrity` / `pnpm front-test check`）**：強制阻擋新增跳過／聚焦測試標記、空測試體、永真斷言、Lint／TS 忽略繞過，以及任何追蹤檔案中硬編碼本機個人路徑（`/Users/<username>/`、`/home/<username>/`、`C:\Users\<username>\`），並對同一次變更同時異動實作與測試檔／`play` 斷言輸出標紅審查清單。

---

## 2. 專案目錄契約

倉庫明確區分為**通用產品本體**與**內建驗證靶場（`examples/reference-app/`）**：

```text
.
├── AGENTS.md                        # 跨工具 AI coding agent 統一入口（Antigravity／Claude Code／Codex）
├── README.md / README.zh-TW.md      # 中英雙語開源主頁
├── bin/
│   └── front-test.mjs               # 統一零外部依賴 CLI（run / plan / runs / show / diff / clean / ui / chat / check / diagnose）
├── src/                             # 核心唯讀引擎、工作區狀態機、確定性檢查、輸出器、AI 助手與 i18n
│   ├── workspace.mjs                # $FRONT_TEST_HOME 原子狀態存取與保留清理
│   ├── readonlyGuard.mjs            # 嚴禁寫入目標專案之防護（含 symlink 解析）
│   ├── engine.mjs                   # startUrlAudit / startProjectScan / cancelRun / runEvents
│   ├── urlRunner.mjs / planner.mjs  # 無頭瀏覽器巡檢與 0 Token 靜態專案掃描
│   ├── config.mjs / discovery.mjs / diff.mjs # 唯讀 front-test.config.json、sitemap/urls 探索、指紋比對
│   ├── checks/                      # 純函式 P0/P1 確定性檢查（brokenLinks、seo、securityHeaders、performance、fingerprint）
│   ├── reporters/                   # CI 與提示詞輸出（junit、sarif、markdown、evidence）
│   ├── assistant/                   # 選用唯讀 BYOK AI 測試助手（零寫入工具、記憶體金鑰）
│   └── i18n/                        # EN / zh-TW 翻譯鍵（100% 鍵值對等）
├── apps/
│   └── dashboard/                   # @front-test/dashboard：本機雙語可視化介面（127.0.0.1:4180，空白起步）
├── scripts/
│   ├── check-test-integrity.mjs     # 唯讀防作弊與個人路徑洩漏掃描腳本
│   ├── playwright-diagnose.mjs      # 瀏覽器卡關診斷限額 wrapper（≤10 步、≤2 快照、超限標 UNVERIFIED）
│   ├── test-scripts.mjs             # CLI、工作區狀態機與目標專案唯讀 SHA-256 驗證測試
│   ├── test-checks.mjs              # 確定性檢查、設定檔驗證、Diff 與 JUnit/SARIF/Evidence 測試
│   └── test-assistant.mjs           # 選用唯讀 AI 助手假 HTTP 伺服器、預算與金鑰不落地測試
├── templates/                       # 僅供開發者手動複製的選用範本（絕不自動寫入目標專案）
│   ├── README.md                    # 手動複製說明
│   ├── e2e-fixtures.ts              # 通用 Playwright 錯誤硬失敗＋A11y 守門範本
│   ├── pre-commit                   # 通用 .githooks/pre-commit 範本
│   └── ACCEPTANCE_TEMPLATE.md       # 選用人工審查紀錄範本
├── docs/
│   ├── USER_MANUAL.md / USER_MANUAL.zh-TW.md # 中英雙語用戶手冊
│   ├── COMPETITIVE_ANALYSIS.md      # 開源與商業同類產品基準分析
│   ├── TESTING_SPEC.md              # 本規範（唯一真相來源）
│   └── ACCEPTANCE_TEMPLATE.md       # 選用驗收清單範本
├── .agents/skills/front-test-engineering/SKILL.md # 本專案 AI 代理技能規範
├── .githooks/pre-commit             # 本機提交前防作弊與個人路徑守門
├── .github/workflows/ci.yml         # CI 門禁流程
└── examples/
    └── reference-app/               # 內建端對端自我驗證靶場（僅供 pnpm verify，非外部產品內容）
```

---

## 3. 技術棧分批納管表（產品本體與內建驗證靶場）

| 模組／技術棧 | 納管範圍 | 測試手段（全 0 Token） | 架構規則與測試邊界 |
|---|---|---|---|
| **產品本體：CLI、引擎、檢查模組與唯讀 AI 助手**<br>`bin/`、`src/`、`scripts/` | **核心本體** | `pnpm test:scripts`（`test-scripts.mjs` + `test-checks.mjs` + `test-assistant.mjs`）+ `lint` | 零額外重量依賴純 Node ESM；所有對目標專案的掃描須以 SHA-256 驗證零異動；`resolveArtifact` 封鎖路徑穿越與 Symlink 逃逸；AI 助手工具註冊表凍結且無任何寫入／執行工具、API Key 僅駐留記憶體。 |
| **產品本體：雙語可視化介面**<br>`apps/dashboard/` | **核心本體** | `Vitest`（`server.test.ts` + `i18n.test.ts`）+ `typecheck` + `build` + `lint` | 僅綁定 `127.0.0.1`、檢查本機 `Host`/`Origin`；空白起步無預載假資料；人工筆記僅存於 run 目錄內；EN / zh-TW 鍵值 100% 對等且 `.tsx` 零中文硬編碼。 |
| **驗證靶場：Core 共用層**<br>`examples/reference-app/packages/core` | **內建靶場** | `Vitest` + `Storybook 9`（`addon-vitest` + `addon-a11y`） | 驗證 DOM＋獨立 Overlay 控制層、Zod／JSON Schema round-trip、XSS 消毒 fixture、縮放座標換算與 IME／undo／非 100% 縮放 `play` 互動（見第 4 節）。 |
| **驗證靶場：前端與 E2E**<br>`examples/reference-app/apps/web`、`e2e/` | **內建靶場** | `Storybook 9`（四態 story）+ `Playwright Test` | 元件必備 `default / loading / error / empty` 四態；核心 E2E 只鎖 URL、API／DB 結果與穩定 `data-testid`／ARIA；必測「切換租戶後前端快取清零」。 |
| **驗證靶場：後端＋DB／RLS**<br>`examples/reference-app/packages/api`、`db/` | **內建靶場** | `Vitest` + 真實 PostgreSQL（Docker Compose 或隔離本機 PG）跑 `pnpm test:db` | **嚴禁 mock RLS**。強制非 superuser 角色 `app_user`、`ENABLE`＋`FORCE ROW LEVEL SECURITY`、fail-closed、連線池 `SET LOCAL` 切租戶零殘留、CASL 與 RLS 同矩陣對照與配額／計費 501 守門（見第 5 節）。 |
| **驗證靶場：本機連接器**<br>`examples/reference-app/packages/connector` | **內建靶場** | `Vitest` + 真實臨時 Git repo 純 Node 整合測試（嚴禁 mock `git`） | 驗證 ACP JSON-RPC Zod 契約、真實 `git` CLI 候選分支／提交／diff 與 `execFileSync` 陣列傳參／路徑穿越防護。 |
| **驗證靶場：Chrome Extension MV3**<br>`examples/reference-app/apps/extension` | **內建靶場** | `Vitest`（靜態 HTML fixture + `manifest.json` 權限守門）+ `tsc --noEmit`（`checkJs`） | 驗證 Manifest V3 最小權限守門（僅 `activeTab`、`scripting`）與純函式 DOM 採集 round-trip 及 XSS 剝除。 |
| **macOS 原生介面**<br>Swift、AppKit | **排除** | 獨立使用 Xcode `XCTest`／`XCUITest` | 不納入本工具的 `pnpm`／Playwright 測試管線。 |

---

## 4. 互動元件、XSS 與縮放測試規則（靶場驗證基準）

適用於含富互動／外部 HTML 預覽的前端專案與內建驗證靶場（`examples/reference-app/packages/core`）：

- **編輯器架構**：主體採 HTML/CSS + React DOM（複用原生排版與中文 IME）；選取框、拖曳把手與輔助線置於獨立 SVG/DOM Overlay；畫布採 CSS `transform: scale()` 縮放。
- **外部 HTML 預覽 XSS 防護**：隔離於 `sandbox=""` iframe（禁止 `allow-same-origin`），匯入與渲染前須經嚴格消毒器剝除 `<script>`、`on*` 事件屬性、`javascript:` / `vbscript:` / `data:text/html` URL 與巢狀嵌入標籤，並由 `test:unit` XSS fixture 鎖定。
- **互動與縮放規則**：座標換算抽為純函式並測多倍率；Storybook `play` 固定覆蓋中文 IME 組字、Undo/Redo 快捷鍵與非 100% 縮放拖曳／resize。

---

## 5. 多租戶後端、RLS 與配額防線規則（靶場驗證基準）

適用於含多租戶資料庫的專案與內建驗證靶場（`examples/reference-app/packages/api`、`examples/reference-app/db/`）：

- **非 superuser 連線**：應用與 `test:db` 必須使用無 `BYPASSRLS` 權限的 `app_user` 角色。
- **強制 RLS 與 Fail-Closed**：多租戶資料表須同時啟用 `ENABLE ROW LEVEL SECURITY` 與 `FORCE ROW LEVEL SECURITY`；未設定 `app.current_tenant_id` 時查詢回傳 0 筆、寫入一律拒絕。
- **連線池零殘留**：所有租戶查詢須在交易內使用 `SET LOCAL app.current_tenant_id = ...`。
- **CASL 與 RLS 一致性**：`owner` / `editor` / `viewer` 權限矩陣須同時在應用層與資料庫層驗證一致。
- **免費期防濫用與計費骨架**：必測專案數上限、匯入大小上限（`413`）與 rate limit（`429`）；未啟用計費路由（`/api/billing/*`）維持關閉回傳 `404` 或 `501`。

---

## 6. 統一 CLI 與 0 Token 指令契約

| 指令 | 涵蓋範圍 | 執行環境 | 失敗／結束代碼 |
|---|---|---|---|
| `front-test run <url \| dir>` | 對執行中網站執行確定性健檢（runtime、4xx/5xx 斷鏈、破圖、溢出、axe A11y、SEO、安全標頭、效能、截圖）或對本機專案執行唯讀掃描；產出 HTML/MD/JSON/JUnit/SARIF | Node.js + Playwright | `0` 通過 / `1` 超門檻 / `2` 錯誤 |
| `front-test plan <dir>`（別名 `scan`） | 0 Token 唯讀靜態掃描，於工作區產出 `plan.md` 與 `generated.spec.ts` | 純 Node.js | `0` / `1` / `2` |
| `front-test runs` / `show <id>` / `diff <a> <b>` / `clean` | 查詢歷史、單筆詳情、指紋版本比對與清理工作區 | 純 Node.js | `0` / `2` |
| `front-test ui`（別名 `dashboard`） | 啟動本機雙語可視化介面（`127.0.0.1:4180`） | Node.js + Vite build | 互動服務 |
| `front-test chat [runId]` | 選用唯讀 BYOK AI 測試助手（預設關閉，未設定印出指引） | 純 Node.js (`fetch`) | `0` / `2` |
| `front-test check [dir]` / `pnpm check:integrity` | 唯讀防作弊與個人路徑洩漏掃描 | 純 Node.js | `0` 通過 / `1` 攔截 |
| `front-test diagnose -- --session <id> -- <args>` | 限額瀏覽器診斷（≤10 步、≤2 快照；超限標 `UNVERIFIED`） | Node.js + Playwright | `0` / 非 `0` |
| `pnpm test:scripts` | `test-scripts.mjs`、`test-checks.mjs`、`test-assistant.mjs` 全套回歸測試 | 純 Node.js | 阻擋合併 |
| `pnpm test:unit` / `test:db` / `test:ui` / `test:e2e` | Dashboard 單測與內建靶場四道 0 Token 驗證 | Node / PG / Playwright | 阻擋合併 |
| `pnpm verify` | 依序串聯執行全套 0 Token 門禁 | 完整環境 | 任一失敗即中止 |

---

## 7. 唯讀報告工作流與選用人工審核

Front Test 採**純報告、預設全自動執行**，人工審核與筆記皆為選用（Optional）：

| 階段 | 負責方 | 具體動作 | 原則與約束 |
|---|---|---|---|
| **1. 掃描與規劃（唯讀）** | 工具全自動 | 執行 `front-test plan ./your-app` 或 `front-test run <url>`，所有產物存於 `$FRONT_TEST_HOME` | 0 Token、絕不寫入目標專案 |
| **2. 確定性驗證與開發迴圈** | 開發者／AI 代理 | 依報告與「Copy as Prompt」證據包（或選用唯讀 AI 助手）自行評估與修改；僅在日誌無法定位時使用 `front-test diagnose`（≤10 步、≤2 快照） | Front Test 不代改碼；內循環 0 Token |
| **3. CI 門禁與回歸比對** | CI 全自動 | 產出 `report.junit.xml`、`report.sarif.json` 與 `--step-summary`；以 `--diff <base> --fail-on new` 僅阻擋新回歸 | 決定性 Exit Code `0 / 1 / 2` |
| **4. 人工審核與備註（選用 Optional）** | 人類按需檢視 | 開啟 `front-test ui` 檢視雙端截圖、Diff 與報告，必要時於 run 目錄紀錄 `notes.md` 或參考第 8 節清單 | 完全選用、不阻擋日常執行 |

---

## 8. 高風險檢查清單（選用 Optional，供高風險變更或合規留存參考）

- [ ] **資料庫 Migration**：所有 SQL migration 無破壞性資料遺失且可重複套用。
- [ ] **RLS / 權限規則**：多租戶表維持 `ENABLE` + `FORCE ROW LEVEL SECURITY`、非 superuser 隔離與 fail-closed。
- [ ] **金鑰與敏感設定**：無任何密鑰寫死於程式碼、設定檔或 `config.json`（AI 助手金鑰僅駐留記憶體／環境變數）。
- [ ] **計費骨架路由狀態**：未啟用之計費路由（如 `/api/billing/*`）維持關閉回傳 `404` 或 `501`。
- [ ] **資料格式向下相容**：既有版本資料結構與匯入格式通過 round-trip 測試。
- [ ] **XSS 消毒與隔離規則異動**：任何消毒器白名單放寬或 `sandbox` iframe 屬性變更均經人工審閱。
- [ ] **瀏覽器擴充 `manifest.json` 權限變更**：未新增非必要主機權限或敏感權限。
- [ ] **CI 標紅測試檔變動**：凡同 PR 同時修改實作與測試檔／`play` 斷言，已確認非為降低斷言強度而修改。

---

## 9. 未來演進觸發條件

| 觸發條件 | 補上的層／項目 |
|---|---|
| **開始有真實流量（正式上線）** | 導入 Feature Flag 灰度發布與線上錯誤追蹤；介面穩定後視需求於 Docker 固定環境啟用視覺基準圖比對（`toHaveScreenshot`）與 Aria Snapshot。 |
| **未來開啟付費／金流** | 補齊計費 4 類確定性測試（冪等鍵、webhook 重複／亂序與驗簽、併發扣額度、降級即時回收權限），優先採用金流商託管頁以縮小合規範圍。 |
