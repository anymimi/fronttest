[English](./README.md) | [繁體中文](./README.zh-TW.md)

# Front Test

**獨立、唯讀報告型（Report-Only）、低 Token 前端測試產品** — **30 秒內**即可對任何正在執行的網站或本機前端專案完成確定性 0 Token 健檢，內建完整執行狀態管理與版本比對（Diff）、CI 原生報告、中英雙語可視化介面，以及選用唯讀 AI 測試助手。

---

## 核心產品定位

- **純報告、絕不修改目標專案（Report-Only）** — Front Test **絕不會在你的目標專案新增、修改或刪除任何檔案**。所有執行紀錄、報告、截圖與產出的測試計畫皆存放於專屬工作區（`~/.front-test` 或 `$FRONT_TEST_HOME`），並可隨時透過 `front-test clean` 清理。
- **預設 0 Token、結果完全確定** — 所有核心測試皆以真實無頭 Chromium 或靜態掃描確定性執行，**不消耗任何 LLM Token**。修復方式僅提供文字建議；通過／失敗判定永遠可重現。
- **完整狀態管理與版本比對（Run-to-Run Diff）** — 追蹤每次執行的完整生命週期（`queued → running → passed | failed | error | cancelled`）、保存執行歷史、依穩定問題指紋（Fingerprint）自動比對**新增／已修復／持續存在**問題，並輸出 **HTML、Markdown、JSON、JUnit XML 與 SARIF 2.1.0** 報告。
- **選用唯讀 AI 測試助手（BYOK）** — 預設關閉。可自行接入 OpenAI、Anthropic、Google Gemini、OpenRouter、DeepSeek 或本機 Ollama / LM Studio 詢問報告內容。API Key **僅存於記憶體、絕不寫入磁碟**，助手僅具備**唯讀報告工具**，絕不改寫程式碼。不想設 API Key？每筆問題均內建免金鑰的 **「複製為 AI 提示詞（Copy as Prompt）」** 按鈕。
- **完整中英雙語切換（EN / 繁體中文）** — 可於可視化介面頂部一鍵切換語言，或於 CLI 傳入 `--lang en|zh-TW`。

---

## 30 秒快速上手

### 1. 測試任何正在執行的網站（1 條指令）

```bash
front-test run http://localhost:3000
# 若未全域連結，可於本倉庫根目錄執行：
pnpm front-test run http://localhost:3000
```

自動以無頭 Chromium 爬取並執行確定性 0 Token 健檢：
- **執行期與網路錯誤**：未捕獲 `pageerror`、`console.error`、HTTP `5xx` 與 `requestfailed`
- **斷鏈與資源檢查**：頁面與子資源 HTTP `4xx`/`5xx`、同源 `<a href>` 失效連結與缺失 `#anchor` 錨點（外部連結可選開啟）
- **視覺與響應式破版**：破圖（`naturalWidth === 0`）、桌機（`1280×800`）與手機（`390×844`）橫向溢出，並留存雙端截圖
- **無障礙（WCAG）**：`@axe-core/playwright` 掃描並支援自訂最低影響等級
- **SEO 與文件結構**：`<title>`、meta description、`<html lang>`、單一 `<h1>`、canonical 與 viewport meta
- **安全標頭與混合內容**：CSP、HTTPS HSTS、`X-Content-Type-Options`、`Referrer-Policy`、Frame 防護與 Mixed Content
- **效能與 Web Vitals 預算**：LCP、CLS、TTFB 與頁面總傳輸量

### 2. 掃描本機前端專案（0 Token、唯讀）

```bash
front-test plan ./your-app
```

對 `./your-app` 執行嚴格唯讀靜態分析（絕不寫入目標資料夾），自動偵測框架、路由、表單、按鈕、`data-testid` / `aria-label` 與 `/api/...` 端點，將產出的 `plan.md` 與 `generated.spec.ts` 存於 `~/.front-test/runs/<runId>/`，由你自行檢視或決定是否複製。

若要一併執行唯讀防作弊與個人路徑掃描：

```bash
front-test run ./your-app
```

### 3. 開啟中英雙語可視化介面

```bash
front-test ui
# 或：pnpm front-test ui
```

自動開啟 **`http://127.0.0.1:4180`**（僅綁定本機 Loopback）：
- **Light-first 白色優先 `shadcn/ui` 三欄式介面** — 預設清爽白底並支援 **Light / Dark / System** 主題切換，整合左側歷史紀錄欄、主工作區與乾淨空白起步狀態（零預載假資料）。
- **執行歷史與即時狀態** — 透過 SSE 即時追蹤進度與狀態（`queued → running → passed | failed | error | cancelled`），支援刪除單筆或清理歷史。
- **版本比對（Diff）與 CI 報告下載** — 任選兩次執行檢視「新增／已修復／持續存在」問題、並排比較桌機與手機截圖，一鍵下載 `report.html`、`report.json`、`report.junit.xml` 與 `report.sarif.json`。
- **一鍵複製為 AI 提示詞（免 API Key）** — 每筆問題皆可匯出限長、自動遮罩敏感資訊的 Markdown 證據包，直接貼給任何外部 AI IDE 或對話工具。
- **Claude 風格選用唯讀 AI 測試助手** — 提供全頁對話與隨時以 `⌘J` / `Ctrl+J` 喚出的右側 **Ask AI** 抽屜，內建安全 Markdown 渲染與可點擊問題 ID 晶片、可折疊工具呼叫條，以及 **BYOK 設定視窗**（API Key 僅駐留記憶體、不落地磁碟）。
- **EN / 繁體中文即時切換** — 自動偵測瀏覽器語系並支援隨時切換。

---

## 安裝方式

**環境需求**：Node.js `>= 20.0.0`、pnpm `>= 10.0.0`。

```bash
git clone <repo-url> front-test
cd front-test
pnpm install

# （選用）全域連結指令，之後可在任意目錄直接執行 front-test
pnpm link --global
```

> 若未全域連結，於倉庫根目錄使用 `pnpm front-test <command>` 即可（例如 `pnpm front-test run http://localhost:3000`）。

---

## CLI 指令速查表

所有指令均支援 `--lang en|zh-TW`、`--json` 與 `--no-color`（亦自動遵循 `NO_COLOR` 環境變數）。結束代碼遵守標準 CI 契約：**`0`** = 通過、**`1`** = 發現超過門檻的問題、**`2`** = 執行錯誤或參數無效。

| 指令 | 說明 |
|---|---|
| `front-test run <url \| dir>` | 檢測正在執行的網站（`http://` / `https://`）或對本機專案進行唯讀掃描。支援 `--config`、`--sitemap`、`--urls`、`--max-pages`、`--timeout`、`--diff <baseRunId>`、`--fail-on <any\|new\|severity>`、`--step-summary`、`--out <dir>`（拒絕寫入目標專案內部）。 |
| `front-test plan <dir>`（別名 `scan`） | 0 Token 唯讀靜態掃描，於 Front Test 工作區產出 `plan.md` 與 `generated.spec.ts`。 |
| `front-test runs` | 列出歷史執行紀錄、狀態、耗時與問題統計（`--limit`、`--status`、`--type`）。 |
| `front-test show <runId>` | 檢視指定執行紀錄的摘要、篩選問題（`--issues`、`--severity <level>`）、AI 提示詞證據包（`--prompt <issueId\|all>`）與報告路徑。 |
| `front-test diff <baseRunId> <headRunId>` | 依穩定指紋比對兩次執行的新增、已修復與持續存在問題。 |
| `front-test clean` | 清理 `$FRONT_TEST_HOME` / `~/.front-test` 內的舊紀錄（`--all`、`--older-than <days>`、`--keep <n>`，預設保留最新 50 筆）。 |
| `front-test ui`（別名 `dashboard`） | 啟動中英雙語本機可視化介面 `http://127.0.0.1:4180`（`--port <n>`）。 |
| `front-test chat [runId]` | 選用唯讀 BYOK AI 測試助手，針對既有報告對談（預設關閉；互動 REPL 支援 `/run <id>`、`/runs`、`/usage`、`/clear`、`/help`、`/exit`）。 |
| `front-test check [dir]` | 唯讀防作弊與本機個人路徑洩漏掃描（`--staged`、`--base <ref>`，預設 `--all`）。 |
| `front-test diagnose -- --session <id> -- <args>` | 限額瀏覽器卡關診斷輔助器（`≤ 10` 步、`≤ 2` 次快照；超限標記 `UNVERIFIED`）。 |
| `front-test --help` | 顯示完整指令說明、旗標與範例。 |

---

## 選用唯讀 AI 測試助手（BYOK）

Front Test 的核心測試完全不需要 LLM。若希望以對話方式彙整與解讀既有報告，可自行提供金鑰啟用：

```bash
export FRONT_TEST_LLM_PROVIDER=openai        # openai | anthropic | gemini | openrouter | deepseek | ollama | lmstudio | openai-compatible
export FRONT_TEST_LLM_API_KEY=sk-...         # 使用本機 Ollama / LM Studio 時可省略
export FRONT_TEST_LLM_MODEL=gpt-4o-mini      # 選填；各供應商皆有預設模型
front-test chat <runId>
```

**嚴格安全邊界**：
- **預設關閉**：未設定供應商前不會發出任何 AI 網路請求。
- **金鑰絕不寫入磁碟**：`config.json`（權限 `0600`）僅保存非機密偏好（`provider`、`model`、`baseUrl`、`enabled`）；API Key 僅取自 `FRONT_TEST_LLM_API_KEY` 或介面記憶體工作階段輸入，顯示與錯誤訊息一律遮罩為 `sk-…abcd`。
- **純唯讀工具清單**：僅開放 `list_runs`、`get_run_summary`、`list_issues`、`get_issue`、`get_plan`、`diff_runs` 六個唯讀查詢工具；不存在寫檔、套用 Patch、執行 Shell 指令或操控瀏覽器的工具，也不會改變確定性的通過／失敗判定。
- **省 Token 設計**：優先呈現 0 Token 確定性摘要，限制每輪工具呼叫（≤ 6 次）與單次對話 Token 額度（預設 50,000），且絕不主動上傳截圖或整頁 DOM。

---

## 同類開源產品基準對比

我們針對主流確定性掃描工具（Unlighthouse、Lighthouse CI、pa11y-ci、sitespeed.io、BackstopJS、linkinator / lychee）、AI 瀏覽器與測試工具（Playwright Test Agents、Shortest、Stagehand、browser-use、Skyvern、TestSprite）以及商業 QA 平台（QA Wolf、Bug0、Meticulous、Checkly）進行了完整評比。

詳見 **[docs/COMPETITIVE_ANALYSIS.md](./docs/COMPETITIVE_ANALYSIS.md)**，了解各項 GitHub 指標、功能對照，以及 Front Test 為何刻意堅持「**唯讀報告型＋核心 0 Token 確定性檢查**」而不走向自動改碼或高成本 LLM 執行迴圈。

---

## 倉庫結構

### 產品核心
- `bin/front-test.mjs` — 零外部依賴 Node ESM 統一 CLI。
- `src/` — 唯讀測試引擎（`engine.mjs`、`workspace.mjs`、`readonlyGuard.mjs`、`urlRunner.mjs`、`planner.mjs`、`config.mjs`、`discovery.mjs`、`diff.mjs`）、純確定性檢查模組（`src/checks/`）、CI 與 AI 證據包輸出器（`src/reporters/`）、選用唯讀 AI 助手（`src/assistant/`）與 EN / 繁體中文多語系資源（`src/i18n/`）。
- `apps/dashboard/`（`@front-test/dashboard`）— 本機雙語可視化介面（`127.0.0.1:4180`）與模組化面板註冊器。
- `scripts/` — 唯讀防作弊守門（`check-test-integrity.mjs`）、限額診斷輔助（`playwright-diagnose.mjs`）與自動化回歸測試（`test-scripts.mjs`、`test-checks.mjs`、`test-assistant.mjs`）。
- `templates/` — 可自行手動複製的選用範本（`e2e-fixtures.ts`、`pre-commit`、`ACCEPTANCE_TEMPLATE.md`），Front Test 絕不自動寫入你的專案。

### 內建自我驗證靶場
- `examples/reference-app/` — 僅供本倉庫 `pnpm verify` 驗證 Front Test 自身運作的全棧範例靶場（Unit、PostgreSQL RLS、Storybook A11y、Playwright E2E）；測試你自己的專案時完全不需要它。

---

## 完整文件導覽

- **用戶手冊**：[English](./docs/USER_MANUAL.md) | [繁體中文](./docs/USER_MANUAL.zh-TW.md)
- **競品分析與定位**：[docs/COMPETITIVE_ANALYSIS.md](./docs/COMPETITIVE_ANALYSIS.md)
- **測試與品質防線規範**：[docs/TESTING_SPEC.md](./docs/TESTING_SPEC.md)
- **AI 代理工程入口**：[AGENTS.md](./AGENTS.md)
- **專案工程技能規範**：[.agents/skills/front-test-engineering/SKILL.md](./.agents/skills/front-test-engineering/SKILL.md)
- **手動複製範本說明**：[templates/README.md](./templates/README.md)
