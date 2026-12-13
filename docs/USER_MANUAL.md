# Front Test 用戶手冊

**Front Test** 是一套獨立開源的 **0 Token 前端自動化測試與可視化驗證工具**——讓你 **30 秒內直接測試任何正在跑的網站或本機前端專案**，免手寫驗收單、免強制人工開工核對，同時內建防作弊與個人路徑洩漏硬守門。

---

## 1. 30 秒測你的產品（3 種零門檻用法）

不需要寫任何設定檔，也不需要人工先寫驗收條件，直接選擇以下任一種方式即可開測：

### 方式 1：測任何正在跑的網站（1 條指令）

```bash
front-test run http://localhost:3000
# 若未全域連結，於工具倉根目錄執行：
pnpm front-test run http://localhost:3000
```

自動以真實 Chromium 掃描目標網站並輸出完整健檢結果：
- **JS 未捕獲例外（`pageerror`）** 與 **`console.error`**
- **HTTP `5xx` 錯誤** 與 **網路請求失敗（`requestfailed`）**
- **破圖偵測**（圖片載入失敗或 `naturalWidth === 0`）
- **桌機（`1280×800`）／手機（`390×844`）橫向溢出** 偵測
- **WCAG 無障礙（`@axe-core/playwright`）** 違規檢查
- **桌機與手機雙端截圖** 自動留存

### 方式 2：測任何本機前端專案（免人工寫驗收條件）

```bash
# 步驟 1：0 Token 靜態掃描專案，自動偵測框架／路由／表單／API，產出計畫與可執行 E2E 測試碼
front-test plan ./your-app

# （選用）一鍵銜接 Playwright 官方 AI Test Agents（Planner / Generator / Healer）
front-test plan ./your-app --agents=claude   # 支援：claude | codex | vscode

# 步驟 2：全自動執行測試
front-test run ./your-app
```

執行 `front-test plan ./your-app` 會自動在目標專案產出：
- `front-test.plan.md`：自動偵測的路由、互動表單、API 端點與驗證計畫（完全免人工起草）
- `front-test.generated.spec.ts`：可直接執行的 Playwright E2E 測試檔

### 方式 3：可視化零指令介面

```bash
front-test ui
# 或：pnpm front-test ui
```

自動啟動本機可視化中控台 **http://127.0.0.1:4180/** ：
- **測網站模式**：貼上任意網址（如 `http://localhost:3000`）→ 點一下即自動健檢並並排查看桌機／手機截圖。
- **測專案模式**：貼上任意本機專案路徑（如 `./your-app`）→ 點一下即自動掃描並生成測試計畫與 Playwright 測試碼。

---

## 2. 安裝與環境需求

### 環境需求
- **Node.js**：`>= 20.0.0`
- **pnpm**：`10.x`

### 一次安裝

```bash
git clone <repo-url> front-test
cd front-test
pnpm install

# （選用）全域連結指令，之後可在任意資料夾直接輸入 `front-test`
pnpm link --global
```

> 若未執行全域連結，可在 `<repo-root>` 內使用 `pnpm front-test <command>` 替代 `front-test <command>`。

---

## 3. CLI 常用指令速查表

於任意目錄執行 `front-test ...`（或於 `<repo-root>` 執行 `pnpm front-test ...`）：

| 指令 | 說明 | 預設輸出／網址 |
|---|---|---|
| `front-test run <url \| 專案路徑>` | 對任意執行中的網站（`http://` / `https://`）或本機前端專案執行全自動測試與健檢 | 終端報告＋雙端截圖 |
| `front-test plan [專案路徑] [--agents=claude\|codex\|vscode]` | 0 Token 靜態分析框架／路由／表單／API，自動產出 `front-test.plan.md` 與 `front-test.generated.spec.ts`（可選一鍵銜接 Playwright 官方 AI Test Agents） | `front-test.plan.md`、`front-test.generated.spec.ts` |
| `front-test ui [專案路徑]` / `front-test dashboard [專案路徑]` | 啟動可視化零指令中控台，支援網址一鍵健檢、專案自動生成測試、截圖／錄影檢視 | `http://127.0.0.1:4180` |
| `front-test init <專案路徑> [--force]` | 將防作弊與個人路徑守門、卡關限額、`pre-commit`、E2E 守門與選用驗收單範本安裝到專案（預設不覆蓋既有檔案） | 目標專案 5 個檔案 |
| `front-test check [專案路徑]` | 執行全倉防作弊與個人路徑洩漏掃描（`check-test-integrity.mjs --all`）；省略路徑則掃描當前目錄 | Exit `0` / 非 `0` |
| `front-test diagnose -- --session <id> -- <args>` | 限額瀏覽器卡關診斷（硬上限 `≤ 10 步`、`≤ 2 次快照`，超限標記 `未驗證`） | 診斷報告與狀態 |
| `front-test report [專案路徑]` | 彙整防作弊、覆蓋率與測試結果，產出結構化 Markdown 報告 | `docs/reports/latest-acceptance-report.md` |
| `front-test --help` | 顯示完整 CLI 指令說明與參數用法 | 終端機 |
| `pnpm verify` | 於 Front Test 工具倉執行全套 0 Token 自我驗證（防作弊、型別、Lint、建置、腳本回歸與內建驗證靶場全套測試） | Exit `0` / 非 `0` |

---

## 4. （選用）為你的專案加上永久防作弊與 CI 守門

如果你希望團隊或 AI 代理在日常提交程式碼時也受到自動保護，只需執行一次初始化：

```bash
front-test init ./your-app
cd ./your-app && git config core.hooksPath .githooks
```

指令會在 `./your-app` 安裝 5 個通用檔案（若已存在預設安全跳過，加 `--force` 才覆蓋）：

| 安裝到目標專案的路徑 | 提供的能力 |
|---|---|
| `scripts/check-test-integrity.mjs` | 防作弊與個人路徑守門：攔截新增 `skip`/`only`/`fixme`/`todo`、空測試體、永真斷言、`eslint-disable`/`@ts-ignore` 繞過，以及硬編碼本機個人路徑（`/Users/<username>/`、`/home/<username>/`、`C:\Users\<username>\`），並標紅同次實作＋測試異動 |
| `scripts/playwright-diagnose.mjs` | 瀏覽器卡關診斷限額包裝器：硬上限 `≤ 10 步`、`≤ 2 次快照`，超限立即中止並標記 `未驗證` |
| `.githooks/pre-commit` | 提交前自動執行防作弊與個人路徑洩漏檢查（已自動設定可執行權限） |
| `e2e/fixtures.ts` | 通用 Playwright 錯誤硬失敗守門（任何 `pageerror`、`console.error`、HTTP `>= 500`、`requestfailed` 自動失敗）與 `@axe-core/playwright` A11y 輔助 |
| `docs/ACCEPTANCE_TEMPLATE.md` | （選用）若團隊需要人工書面驗收紀錄時可用的標準範本 |

---

## 5. 全自動工作流（人工核對與簽核皆為選用）

Front Test 預設採**全自動執行，無需人工介入開工步驟**：

1. **自動規劃與生成（0 Token，全自動）**：透過 `front-test plan ./your-app` 自動偵測路由、表單與 API 並產出測試計畫與可執行 E2E 測試碼，直接跳過傳統人工開工撰寫驗收條件的步驟。
2. **自主開發與測試迴圈（人 0 分鐘，AI 預設 0 次開瀏覽器）**：
   - AI 全程以確定性自動化測試（Unit / DB / UI / E2E）與靜態檢查作為背壓，不主動開啟瀏覽器消耗 Token。
   - 僅在純日誌與測試無法定位的畫面／互動卡關時，於乾淨子對話呼叫 `front-test diagnose`（嚴格上限 **≤ 10 步、≤ 2 次快照**）；超限立即停止並標記為「**未驗證**」，禁止無限重試。
   - 每次 `git commit` 與 CI 皆自動攔截測試作弊與本機個人路徑洩漏。
3. **（選用）檢視結果與批次簽核**：人類完全不需要等待或手動開工；只在**想查看結果時**開啟 `front-test ui`（`http://127.0.0.1:4180/`）檢視綠燈狀態、桌機／手機雙端截圖與錄影，或在需要合規留存時使用「選用簽核（可跳過）」匯出 Markdown 簽核報告。

### 與 AI Skill 的協作
- **全域通用 Skill**（`~/.gemini/config/skills/browser-last-testing/SKILL.md`）：在支援 Skill 的 AI 工具中開啟**任何前端專案**自動生效，約束 AI 預設不開瀏覽器、嚴禁弱化測試、卡關時遵守步數與快照上限，且不強制人類開工核對。
- **專案專屬規範**（`AGENTS.md` 與 `.agents/skills/front-test-engineering/SKILL.md`）：在 Front Test 工具倉或已接入專案中提供完整 CLI 與測試指令契約。

---

## 6. 可視化中控台操作指南（`front-test ui`）

執行 `front-test ui [專案路徑]` 後開啟 **http://127.0.0.1:4180/** ：

- **立即測試（Quick Test）**：零門檻首頁，直接貼上任意網址一鍵自動健檢並看雙端截圖，或貼上本機專案路徑一鍵掃描並生成測試計畫與 Playwright 測試碼。
- **總覽與一鍵執行**：一目了然顯示 `防作弊 Integrity`、`Unit + V8 覆蓋率`、`DB RLS`、`Storybook UI & A11y`、`Playwright E2E` 狀態，點擊白名單動作按鈕透過 SSE 即時串流執行日誌。
- **視覺驗收（雙 Viewport 截圖與錄影）**：並排對比 **桌機（`1280×800`）** 與 **手機（`390×844`）** 截圖，點擊開啟全螢幕 Lightbox，並可直接播放與下載 E2E `.webm` 流程錄影。
- **選用簽核（可跳過）**：若團隊需要人工書面簽核紀錄，可檢視驗收文件、勾選高風險檢查清單並匯出 `docs/reports/signoff-*.md`；一般日常開發可直接跳過。
- **API 契約（OpenAPI 3.1）**：自動載入目標專案的 `openapi.json`，依 HTTP Method 分類與搜尋端點 Schema。

---

## 7. 內建驗證靶場說明（`examples/reference-app/`）

Front Test 倉庫內附有一個完整的內建範例靶場位於 `examples/reference-app/`（包含範例前端、後端 API、PostgreSQL Migration 與 Playwright E2E）。

- **唯一用途**：作為 Front Test 工具本體的**端對端自我驗證靶場**，讓 `pnpm verify` 每次變更都能在真實全棧環境下驗證防作弊腳本、覆蓋率、DB RLS、Storybook A11y、Playwright 守門與中控台皆 100% 正常運作。
- **測試你自己的專案時完全不需要它**：無論使用 `front-test run`、`front-test plan`、`front-test ui` 或 `front-test init`，都不會複製也不會依賴 `examples/reference-app/` 內的任何檔案。

---

## 8. 常見問題排解（FAQ）

**Q1：如何把 Front Test 或自己的專案加入 IDE／Antigravity 工作區？**
在 IDE 或 Antigravity 中選擇 **Open Folder / Projects → `+`**，指向你本機複製的 `<repo-root>` 或你的目標前端專案目錄（例如 `./your-app`）即可。

**Q2：提交程式碼時被 `.githooks/pre-commit` 攔截怎麼辦？**
表示本次變更觸發了硬守門規則，包含：在測試檔新增禁止語法（`test.skip`、`.only`、`test.fixme`、`test.todo`、空測試體、`expect(true).toBe(true)`、`eslint-disable`、`@ts-ignore`），或在任何追蹤檔案中寫死了本機個人路徑（如 `/Users/<username>/`、`/home/<username>/`、`C:\Users\<username>\`）。請直接修正問題，**切勿使用 `git commit --no-verify` 繞過**（CI 端仍會阻擋合併）。

**Q3：本機沒有啟動 Docker，跑 DB 測試（如 `pnpm test:db`）會失敗嗎？**
不會。在工具倉自我驗證時，若本機未啟動 Docker Desktop 但有安裝本機 PostgreSQL（例如 Homebrew `postgresql`），測試腳本會自動在系統暫存目錄啟動隔離的臨時 PostgreSQL 實例、套用 Migration 並以非 superuser 角色執行 RLS 測試，結束後自動關閉並清理。若 Docker 有啟動或於 CI 環境中，則自動使用 Docker Compose。

**Q4：我的專案只有單純的前端網站，沒有 Storybook 或 PostgreSQL，也能用 Front Test 嗎？**
完全可以。直接執行 `front-test run http://localhost:3000` 或 `front-test plan ./your-app && front-test run ./your-app` 即可零設定開測，完全不依賴 Storybook 或 PostgreSQL。

**Q5：什麼時候才需要啟用視覺基準圖比對（`toHaveScreenshot`）與線上監控？**
依 [docs/TESTING_SPEC.md](./TESTING_SPEC.md) 第 9 節：早期開發階段介面變動頻繁，預設以「雙 viewport 截圖＋自動溢出／破圖／A11y 守門」取代高維護成本的 pixel diff 基準圖；待產品**正式上線並有真實流量**後，再啟用 `toHaveScreenshot`、Aria Snapshot 與 Sentry Session Replay。
