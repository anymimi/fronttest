[English](./USER_MANUAL.md) | [繁體中文](./USER_MANUAL.zh-TW.md)

# Front Test 用戶手冊

**Front Test** 是一套獨立、**唯讀報告型（Report-Only）**、低 Token 的前端測試產品——讓你 **30 秒內**完成任何執行中網站或本機前端專案的確定性測試，且**絕不在目標專案新增、修改或刪除任何檔案**。

---

## 1. 安裝與環境需求

### 環境需求
- **Node.js**：`>= 20.0.0`
- **pnpm**：`>= 10.0.0`

### 一次安裝

```bash
git clone <repo-url> front-test
cd front-test
pnpm install

# （選用）全域連結 `front-test`，之後可在任意目錄直接執行
pnpm link --global
```

> 若未執行全域連結，於 Front Test 倉庫根目錄以 `pnpm front-test <command>` 替代即可（例如 `pnpm front-test run http://localhost:3000`）。

### 專屬工作區與純報告原則（Report-Only）

Front Test 嚴格遵守**純報告、不改碼**原則：
- **絕不寫入你的目標專案**：不論報告、截圖、測試計畫或設定檔，皆不會落地到目標專案目錄。
- 所有執行產物（`run.json`、`report.json`、`report.md`、`report.html`、`report.junit.xml`、`report.sarif.json`、`screenshots/`、`plan.md`、`generated.spec.ts` 與選用 `notes.md`）皆存於 **`$FRONT_TEST_HOME`**（預設 **`~/.front-test`**）。
- 若使用 `--out <dir>` 將報告額外匯出到指定目錄，Front Test 會主動拒絕任何位於目標專案內的路徑（`EINSIDETARGET`）。
- 每次執行的生命週期狀態皆記錄於 `run.json`：`queued → running → passed | failed | error | cancelled`。

---

## 2. 30 秒快速開始

### 方式 A：檢測任何正在執行的網站

```bash
front-test run http://localhost:3000
```

透過無頭 Chromium 爬取同源頁面（或讀取 `--sitemap` / `--urls` 清單）並執行 0 Token 確定性檢查：
- **執行期與網路錯誤**：未捕獲 `pageerror`、`console.error`、HTTP `5xx`、`requestfailed`
- **斷鏈與錨點檢查**：頁面與子資源 HTTP `4xx`/`5xx`、失效同源 `<a href>`、缺失 `#fragment` 錨點（外部連結可選開啟）
- **版面與圖片完整度**：破圖（`naturalWidth === 0`）、桌機（`1280×800`）與手機（`390×844`）橫向溢出，並留存雙端截圖
- **無障礙（WCAG）**：`@axe-core/playwright` 檢查（可依 `a11y.minImpact` 過濾）
- **SEO 與文件結構**：`<title>`、meta description、`<html lang>`、單一 `<h1>`、canonical 連結、viewport meta
- **安全標頭與混合內容**：CSP、HTTPS HSTS、`X-Content-Type-Options`、`Referrer-Policy`、Frame 防護與 Mixed Content
- **Web Vitals 與效能預算**：LCP、CLS、TTFB 與頁面總傳輸量

### 方式 B：掃描本機前端專案（0 Token、唯讀）

```bash
# 0 Token 靜態掃描 -> 將 plan.md 與 generated.spec.ts 存於 ~/.front-test/runs/<runId>/
front-test plan ./your-app

# 或同時執行靜態規劃＋唯讀防作弊與個人路徑掃描
front-test run ./your-app
```

你的目標專案資料夾保持 100% 原封不動（掃描前後目錄樹 SHA-256 完全一致）；你可以檢視報告後再自行決定是否複製 `plan.md` 或 `generated.spec.ts`。

### 方式 C：開啟雙語可視化介面

```bash
front-test ui
```

自動開啟 **`http://127.0.0.1:4180`**，採用 Light-first 白色優先 `shadcn/ui` 三欄式版面並支援 Light / Dark / System 主題切換。首次啟動即為乾淨空白首頁（無預載假資料），可直接貼上網址或本機專案路徑、透過 SSE 觀看即時進度、進行版本比對（Diff）、一鍵複製 AI 提示詞，或按 `⌘J` / `Ctrl+J` 喚出 Claude 風格唯讀 AI 測試助手。

---

## 3. CLI 指令完整速查表

### 結束代碼（Exit Codes）

| 代碼 | 意義 |
|---:|---|
| `0` | 通過（無任何達到或超過失敗門檻的問題） |
| `1` | 未通過（發現一筆以上達到或超過門檻的問題） |
| `2` | 錯誤（指令用法錯誤、目標無法連線、設定檔驗證失敗或執行中止／例外） |

### 指令列表

| 指令 | 說明 | 常用選項 |
|---|---|---|
| `front-test run <url \| dir>` | 檢測執行中的 `http(s)://` 網站，或對本機專案執行唯讀掃描。 | `--config <file>`、`--sitemap <url\|file>`、`--urls <file>`、`--max-pages <n>`、`--timeout <ms>`、`--diff <baseRunId>`、`--fail-on <any\|new\|critical\|serious\|moderate\|minor\|none>`、`--step-summary`、`--out <dir>`、`--no-integrity`、`--lang <en\|zh-TW>`、`--json` |
| `front-test plan <dir>`<br>（別名 `front-test scan <dir>`） | 0 Token 唯讀靜態掃描：偵測框架、路由、表單、按鈕、測試選擇器與 API 端點，於工作區產出 `plan.md` 與 `generated.spec.ts`。 | `--out <dir>`、`--lang <en\|zh-TW>`、`--json` |
| `front-test runs` | 列出歷史執行紀錄（最新優先），顯示狀態、類型、耗時與嚴重度統計。 | `--limit <n>`（預設 `20`）、`--status <status>`、`--type <url\|project>`、`--lang <en\|zh-TW>`、`--json` |
| `front-test show <runId>` | 顯示指定執行的摘要、篩選後問題清單、AI 提示詞證據包與報告檔案路徑。 | `--issues`、`--severity <level>`、`--prompt <issueId\|all>`、`--limit <n>`、`--lang <en\|zh-TW>`、`--json`、`--no-color` |
| `front-test diff <baseRunId> <headRunId>` | 依穩定問題指紋（`fingerprint`）比對兩次執行，列出**新增（New）**、**已修復（Fixed）**與**持續存在（Persisting）**問題。 | `--lang <en\|zh-TW>`、`--json`、`--no-color` |
| `front-test clean` | 清理 `$FRONT_TEST_HOME` / `~/.front-test` 內的舊執行紀錄。除非加上 `--all`，否則不會刪除進行中的 `queued`/`running` 紀錄。 | `--all`、`--older-than <days>`、`--keep <n>`（預設保留最新 `50` 筆）、`--lang <en\|zh-TW>`、`--json`、`--no-color` |
| `front-test ui`<br>（別名 `front-test dashboard`） | 啟動中英雙語本機可視化介面（僅綁定 `127.0.0.1`）。 | `--port <n>`（預設 `4180` 或 `DASHBOARD_PORT`）、`--lang <en\|zh-TW>` |
| `front-test chat [runId]` | 啟動選用唯讀 BYOK AI 測試助手的互動 REPL（支援 `/run <id>`、`/runs`、`/usage`、`/clear`、`/help`、`/exit`）或單輪查詢。預設關閉；未設定時會顯示純文字啟用指引。 | `-m, --message <text>`、`--lang <en\|zh-TW>`、`--json`、`--no-color` |
| `front-test check [dir]` | 執行唯讀防作弊與個人路徑洩漏掃描（`scripts/check-test-integrity.mjs`），預設掃描 `--all`。 | `--staged`、`--base <ref>`、`--lang <en\|zh-TW>` |
| `front-test diagnose -- --session <id> -- <args>` | 限額瀏覽器卡關診斷輔助器（硬上限 `≤ 10` 步、`≤ 2` 次快照；超限中止並標記 `UNVERIFIED`）。 | `--session <id>`、`-- <playwright args>` |
| `front-test --help` | 依目前語系印出完整 CLI 使用說明。 | `--lang <en\|zh-TW>` |

### 輸出色彩控制
- 任意 CLI 指令皆可加上 `--no-color`，或設定標準環境變數 `NO_COLOR`，即可關閉 ANSI 色彩碼，方便 CI 日誌與管線處理。

### 語言選擇優先順序（CLI 與報告）

1. CLI 旗標 `--lang en` 或 `--lang zh-TW`
2. 環境變數 `FRONT_TEST_LANG`
3. 工作區設定 `~/.front-test/config.json` 內的 `lang`
4. 作業系統語系（`LC_ALL` / `LANG`），無法辨識時預設為 `en`

---

## 4. 設定檔參考（`front-test.config.json`）

Front Test 預設零設定即可開跑。若需要自訂爬取頁數上限、URL 過濾、失敗門檻或白名單規則，可在專案根目錄放置 `front-test.config.json`，或以 `--config <file>` 指定路徑。**Front Test 僅以唯讀方式讀取此檔案，絕不建立或修改它。**

```json
{
  "maxPages": 10,
  "include": ["/**", "!/admin/**"],
  "exclude": ["/legacy/**", "/^\\/debug\\//i"],
  "viewports": [
    { "name": "desktop", "width": 1280, "height": 800 },
    { "name": "mobile", "width": 390, "height": 844 }
  ],
  "thresholds": {
    "severity": "serious",
    "categories": {
      "broken-link": true,
      "seo": true,
      "security": true,
      "performance": true,
      "a11y": true
    },
    "performance": {
      "lcpMs": { "moderate": 2500, "serious": 4000 },
      "cls": { "moderate": 0.1, "serious": 0.25 },
      "ttfbMs": { "moderate": 800, "serious": 1800 },
      "transferBytes": { "moderate": 1500000, "serious": 3000000 }
    }
  },
  "a11y": {
    "minImpact": "moderate"
  },
  "ignore": {
    "console": ["/ResizeObserver loop/i"],
    "issues": ["fp_example123456"]
  },
  "externalLinks": false,
  "auth": {
    "storageState": null,
    "headers": {}
  },
  "failOn": "any"
}
```

### 欄位說明

| 欄位 | 型別 | 預設值 | 說明 |
|---|---|---|---|
| `maxPages` | 正整數 `>= 1` | `10` | 單次網站檢測最多爬取的頁面數量。 |
| `include` | `string[]` | `[]` | 允許納入爬取的 URL Glob（`*`、`**`、`?`）或 `/regex/flags`；空陣列表示不限制。 |
| `exclude` | `string[]` | `[]` | 排除不爬取的 URL Glob 或 `/regex/flags`。 |
| `viewports` | `{ name, width, height }[]` | `desktop (1280×800)`、`mobile (390×844)` | 不可重複名稱的視窗設定（`width`：200–7680，`height`：200–4320）。 |
| `thresholds.severity` | `'critical' \| 'serious' \| 'moderate' \| 'minor' \| 'none'` | `'serious'` | 觸發 Exit Code `1` 的最低嚴重度；設為 `'none'` 可只產出報告不阻擋 CI。 |
| `thresholds.categories` | `Record<string, boolean>` | `{}` | 將特定檢查分類（如 `seo`、`security`、`performance`、`broken-link`、`a11y`）設為 `false` 即可停用。 |
| `thresholds.performance` | object | Web Vitals 預設值 | 自訂 `lcpMs`、`cls`、`ttfbMs`、`transferBytes` 的 `moderate` 與 `serious` 門檻。 |
| `a11y.minImpact` | `'critical' \| 'serious' \| 'moderate' \| 'minor'` | `'minor'` | 過濾低於此影響等級的 axe-core 無障礙問題。 |
| `ignore.console` | `string[]` | `[]` | 忽略已知無害 `console.error` 的正規表示式白名單。 |
| `ignore.issues` | `string[]` | `[]` | 依穩定問題指紋（`fingerprint`）忽略特定問題。 |
| `externalLinks` | `boolean` | `false` | 設為 `true` 時額外檢查跨來源 `<a href>` 外部連結（同源連結一律檢查）。 |
| `auth.storageState` | `string \| null` | `null` | （選用）指向 Playwright Storage State JSON 的唯讀路徑，用於需登入頁面。 |
| `auth.headers` | `Record<string, string>` | `{}` | 附加於檢測請求的自訂 HTTP 標頭（送往 AI 助手或證據包時一律自動遮罩）。 |
| `failOn` | `'any' \| 'new'` | `'any'` | `'any'` 表示任何達到門檻的問題皆失敗；`'new'`（搭配 `--diff`）僅在出現新回歸問題時失敗。 |

> 任何未定義的欄位名稱皆會被嚴格驗證攔截並回報 `ECONFIGINVALID`，避免拼字錯誤悄悄失效。

---

## 5. 可視化介面操作指南（`front-test ui`）

執行 `front-test ui`（或 `front-test ui --port 4200`）後開啟 **`http://127.0.0.1:4180`**。後端僅綁定 `127.0.0.1`、檢查本機 `Host`/`Origin`，並只允許存取 Front Test 工作區內的產物。

### 三欄式介面、主題切換與發起測試
- 採用 **`shadcn/ui`** 打造 **Light-first 白色優先**三欄式介面：可折疊左側導覽與歷史欄、中央詳情工作區，以及可隨時開啟的右側 **Ask AI** 抽屜。
- 介面內隨時可切換 **Light / Dark / System** 主題與 **EN / 繁體中文** 語系。
- 首次進入時介面完全空白，**不預載任何假資料或內建範例靶場**。
- 可直接貼上正在執行的網址（如 `http://localhost:3000`）開始瀏覽器健檢，或填入本機專案路徑（如 `./your-app`）執行唯讀靜態掃描。
- 執行期間透過 SSE 即時更新狀態與進度（`queued → running → passed | failed | error | cancelled`）。

### 歷史紀錄與清理
- 首頁歷史列表顯示狀態標籤、目標、類型、耗時與嚴重度統計（`critical` / `serious` / `moderate` / `minor`）。
- 支援單筆刪除，也可在 **設定（Settings）** 頁面調整保留策略（`keep` 筆數／`olderThanDays` 天數）或一鍵清理歷史紀錄。

### 執行詳情頁（Run Detail）
- **摘要（Summary）**：顯示通過／失敗狀態、嚴重度分布、逐頁結果表，以及 **`report.html`**、**`report.json`**、**`report.junit.xml`**、**`report.sarif.json`** 一鍵下載鈕。
- **問題清單與「複製為 AI 提示詞」**：支援依嚴重度、分類與關鍵字篩選。每筆問題均附 **「複製為 AI 提示詞（Copy as Prompt）」** 按鈕（**免 API Key**），一鍵複製限長且已自動遮罩敏感資訊的 Markdown 證據包，直接貼到 Claude Code、Codex、Cursor 或任何對話工具。
- **版本比對（Diff）**：在詳情頁的 Diff 選擇器挑選任一歷史基準執行，即時查看**新增（New）**、**已修復（Fixed）**與**持續存在（Persisting）**問題。
- **截圖（Screenshots）**：並排比較桌機（`1280×800`）與手機（`390×844`）截圖，支援鍵盤操作的全螢幕 Lightbox。
- **測試計畫與產出腳本（Plan）**：專案掃描模式下可直接檢視與複製 `plan.md` 與 `generated.spec.ts`（絕不寫入你的專案）。
- **審查筆記（Notes，選用）**：可選填人工備註，僅存於 `~/.front-test/runs/<runId>/notes.md`，絕不觸碰目標專案。

### Claude 風格選用唯讀 AI 測試助手
- 支援獨立 **AI 測試助手全頁視圖**，亦可在檢視任何報告時透過 `⌘J` / `Ctrl+J` 喚出右側 **Ask AI** 抽屜（明確標示「選用 · 唯讀 · 僅分析報告不改碼」）。
- 透過 **BYOK 設定視窗** 選擇供應商（**OpenAI**、**Anthropic**、**Google Gemini**、**OpenRouter**、**DeepSeek**、**Ollama**、**LM Studio** 或 **OpenAI 相容端點**）、模型與選填 Base URL。
- **API Key 僅駐留記憶體**：非機密設定存於 `~/.front-test/config.json`（`0600`），而 API Key **僅存於目前伺服器行程記憶體、絕不寫入磁碟**；清空金鑰或重啟服務即立即清除。
- 回覆支援**安全 Markdown 渲染**與**可點擊問題 ID 晶片**（點擊直達對應問題）、**可折疊工具呼叫條**（透明呈現 `list_runs`、`get_run_summary`、`list_issues`、`get_issue`、`get_plan`、`diff_runs` 唯讀呼叫），並優先顯示 0 Token 確定性摘要與 Token 用量／額度上限。

### 主題與雙語切換
- 隨時可切換 **Light / Dark / System** 主題與 **EN / 繁體中文** 介面語系；首次進入自動偵測瀏覽器設定並記憶偏好。

---

## 6. CI 整合指南

Front Test 每次執行皆會在工作區自動產出標準 CI 報告（亦可用 `--out ./ci-reports` 複製到目標專案外的資料夾）：
- **`report.junit.xml`**：標準 JUnit XML 1.0，原生相容 GitHub Actions、GitLab CI、Jenkins 與 CircleCI。
- **`report.sarif.json`**：SARIF 2.1.0，可直接上傳至 GitHub Code Scanning / Security 分頁。
- **`--step-summary`**：於 GitHub Actions 中自動將本地化 Markdown 摘要寫入 `$GITHUB_STEP_SUMMARY`。
- **`--diff <baseRunId> --fail-on new`**：在 PR 門禁僅針對「本次新增的回歸問題」阻擋合併，逐步消化歷史債務。

### GitHub Actions 範例

```yaml
name: Front Test Audit
on: [pull_request]

jobs:
  audit:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: pnpm/action-setup@v4
        with:
          version: 10
      - uses: actions/setup-node@v4
        with:
          node-version: 20

      # 啟動待測網站（例如 http://localhost:3000）並執行 Front Test
      - name: Run Front Test URL audit
        env:
          FRONT_TEST_HOME: ${{ runner.temp }}/front-test-home
        run: |
          front-test run http://localhost:3000 \
            --config ./front-test.config.json \
            --max-pages 10 \
            --step-summary \
            --out ${{ runner.temp }}/front-test-artifacts

      - name: Upload reports
        if: always()
        uses: actions/upload-artifact@v4
        with:
          name: front-test-reports
          path: ${{ runner.temp }}/front-test-artifacts
```

---

## 7. 選用手動複製範本

因 Front Test 恪守純報告原則，已移除會寫入目標專案的自動安裝指令。若你想自行採用通用 Playwright 錯誤硬失敗 Fixtures、Git `pre-commit` 防作弊守門或選用人工驗收清單，請參閱 **[templates/README.md](../templates/README.md)** 並依需手動複製。

---

## 8. 常見問題（FAQ）

**Q1：Front Test 會修改我專案裡的任何檔案嗎？**
絕不會。所有執行狀態、報告、截圖、測試計畫與筆記都存於 `~/.front-test`（或 `$FRONT_TEST_HOME`）；即使指定 `--out <dir>`，只要目的地落在目標專案內就會被拒絕。

**Q2：歷史紀錄存在哪裡？怎麼清理？**
預設存於 `~/.front-test/runs/`（可透過環境變數 `FRONT_TEST_HOME` 變更）。隨時執行 `front-test clean --keep 20`、`front-test clean --older-than 30` 或 `front-test clean --all`，或在 `front-test ui` 的設定頁清理。

**Q3：沒有 LLM API Key 可以使用 Front Test 嗎？**
完全可以。所有網站檢測、專案掃描、版本 Diff、CI 報告、雙端截圖與 **「複製為 AI 提示詞」** 都是 0 Token 確定性功能，不需任何 API Key。AI 測試助手為選用功能且預設關閉。

**Q4：我的 LLM API Key 會被寫到硬碟或報告裡嗎？**
絕不會。`config.json` 只記錄非機密設定（`provider`、`model`、`baseUrl`、`enabled`）；API Key 僅來自環境變數 `FRONT_TEST_LLM_API_KEY` 或 UI 當次執行期間的記憶體暫存，所有狀態回傳與錯誤日誌皆自動遮罩（`sk-…abcd`）。

**Q5：AI 測試助手會自動幫我改程式碼嗎？**
不會，這是刻意設計的硬邊界。Front Test 是純報告型測試產品；AI 助手僅能呼叫唯讀報告查詢工具，提供繁中／英文問題解讀、附帶問題 ID 的根因推測與文字修復建議，絕不寫入或修補任何程式碼。

**Q6：倉庫裡的 `examples/reference-app/` 是做什麼用的？**
它是 Front Test 工具本體的內建自我驗證靶場，僅供 `pnpm verify` 驗證 Unit、PostgreSQL RLS、Storybook A11y 與 Playwright E2E 防線。測試你自己的網站或專案時完全不需要它。

**Q7：為什麼執行 `front-test check` 或 `.githooks/pre-commit` 時被攔截？**
防作弊守門會阻擋測試檔新增 `test.skip`、`.only`、`test.fixme`、`test.todo`、空測試體、永真斷言（`expect(true).toBe(true)`）、`eslint-disable` / `@ts-ignore` 繞過，以及在任何追蹤檔案硬編碼本機個人路徑（`/Users/<username>/`、`/home/<username>/`、`C:\Users\<username>\`）。請直接修正，切勿以 `--no-verify` 繞過。
