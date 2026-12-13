# Front Test 用戶手冊

本手冊說明如何使用 **Front Test（通用 0 Token 前端測試與可視化驗收工具）**，在任意前端專案中建立「**開發期 0 Token 確定性測試為主、收尾批次可視化簽核為輔**」的工程防線。

---

## 1. 產品定位：Front Test 幫你解決什麼問題？

傳統使用 AI 開發前端時，最常見兩大痛點：
1. **狂開瀏覽器燒 Token**：AI 反覆打開瀏覽器、截圖、點按鈕「碰運氣驗收」，耗費大量 Token 卻仍漏掉邊界條件、主控台報錯與無障礙問題。
2. **測試作弊與假綠燈**：AI 卡關時偷偷加上 `test.skip` / `.only`、寫空測試或永真斷言、或同時放寬測試斷言來換取假綠燈。

**Front Test** 是一套**跨任意前端專案通用**的測試守門與可視化驗收工具，核心包含五個本體模組：

| 工具模組 | 路徑 | 職責 |
|---|---|---|
| **統一 CLI 入口** | `bin/front-test.mjs` (`pnpm front-test`) | 一鍵將測試守門接入任意外部專案、執行防作弊掃描、限額瀏覽器診斷、產出驗收報告與啟動中控台 |
| **跨專案標準範本庫** | `templates/` | 零業務耦合的 Playwright 錯誤＋A11y 守門範本、`pre-commit` Hook 與開工驗收單範本 |
| **自動化守門腳本** | `scripts/` | 防作弊靜態掃描（`check-test-integrity.mjs`）、瀏覽器卡關限額包裝器（`playwright-diagnose.mjs`）、Markdown 驗收報告生成器（`generate-acceptance-report.mjs`） |
| **統一測試與驗收中控台** | `apps/dashboard/` | 本機可視化面板（`http://127.0.0.1:4180`），支援跨專案切換、五道防線一鍵執行、雙 viewport 截圖／錄影檢視、8 項必簽清單匯出與 OpenAPI 契約檢視 |
| **規範與 AI 技能** | `docs/`、`.agents/`、`AGENTS.md` | 測試防線唯一真相規範（`TESTING_SPEC.md`）與跨工具 AI 代理約束 |

### 與 Antigravity AI Skill 的協作
- **全域通用 Skill**（`~/.gemini/config/skills/browser-last-testing/SKILL.md`）：在 Antigravity 開啟**任何前端專案**皆自動生效，約束 AI 預設不開瀏覽器、嚴禁弱化測試、卡關時遵守步數與快照上限。
- **專案專屬規範**（`AGENTS.md` 與 `.agents/skills/front-test-engineering/SKILL.md`）：在 Front Test 工具倉或已接入專案中提供具體指令契約與必簽清單。

---

## 2. 1 分鐘接入你的實際專案

### 環境需求
- **Node.js**：`>= 20.0.0`
- **pnpm**：`10.x`（於 Front Test 目錄先執行過一次 `pnpm install`）

### 步驟 1：一鍵初始化接入

在 Front Test 工具倉目錄執行：

```bash
cd /Users/richcat/project/front_test
pnpm front-test init /path/to/your-app
```

> 若目標專案已存在同名檔案，預設會**安全跳過不覆蓋**並印出清單；如需強制覆寫最新版範本，可加上 `--force`。

指令會自動在 `/path/to/your-app` 安裝以下 5 個通用檔案：

| 安裝到目標專案的路徑 | 提供的能力 |
|---|---|
| `scripts/check-test-integrity.mjs` | 防作弊掃描器：攔截新增 `skip`/`only`/`fixme`/`todo`、空測試體、永真斷言、`eslint-disable`/`@ts-ignore` 繞過，並標紅同次實作＋測試異動 |
| `scripts/playwright-diagnose.mjs` | 瀏覽器卡關診斷限額包裝器：硬上限 `≤ 10 步`、`≤ 2 次快照`，超限立即中止並標記 `未驗證` |
| `.githooks/pre-commit` | 提交前自動執行防作弊檢查（已自動設定可執行權限） |
| `e2e/fixtures.ts` | 通用 Playwright 錯誤硬失敗守門（任何 `pageerror`、`console.error`、HTTP `>= 500`、`requestfailed` 自動失敗）與 `@axe-core/playwright` A11y 輔助 |
| `docs/ACCEPTANCE_TEMPLATE.md` | 開工 5～10 分鐘用的標準批次驗收單範本 |

### 步驟 2：啟用 Git Hook 並打開中控台

依照指令結尾提示執行兩行即可開始使用：

```bash
# 1. 在你的專案啟用 pre-commit 防作弊檢查
cd /path/to/your-app && git config core.hooksPath .githooks

# 2. 用 Front Test 中控台開啟你的專案（回到 Front Test 目錄執行）
cd /Users/richcat/project/front_test
pnpm front-test dashboard /path/to/your-app
```

開啟瀏覽器前往 **http://127.0.0.1:4180/** ，即可直接檢視並操作你的專案。

---

## 3. CLI 常用指令速查表

於 `/Users/richcat/project/front_test` 執行（若已全域連結 `front-test` 亦可省略 `pnpm`）：

| 指令 | 說明 | 預設輸出／網址 |
|---|---|---|
| `pnpm front-test --help` | 顯示完整 CLI 指令說明與參數用法 | 終端機 |
| `pnpm front-test init <專案路徑> [--force]` | 一鍵將防作弊掃描、卡關限額、pre-commit、E2E 守門與驗收單範本安裝到任意前端專案 | 目標專案 5 個檔案 |
| `pnpm front-test check [專案路徑]` | 對目標專案執行全倉防作弊掃描（`check-test-integrity.mjs --all`）；省略路徑則掃描當前目錄 | Exit `0` / 非 `0` |
| `pnpm front-test diagnose -- --session <id> -- <args>` | 限額瀏覽器卡關診斷（硬上限 `≤ 10 步`、`≤ 2 次快照`，超限標記 `未驗證`） | 診斷報告與狀態 |
| `pnpm front-test report [專案路徑]` | 彙整防作弊、覆蓋率與測試結果，產出結構化 Markdown 批次驗收報告 | `docs/reports/latest-acceptance-report.md` |
| `pnpm front-test dashboard [專案路徑]` | 啟動統一測試與驗收中控台，並預先鎖定至指定專案路徑 | `http://127.0.0.1:4180` |
| `pnpm verify` | 於 Front Test 本身執行全套 0 Token 自我驗證（防作弊、型別、Lint、建置、腳本回歸與內建驗證靶場全套測試） | Exit `0` / 非 `0` |

> 快捷別名：在 Front Test 根目錄亦可直接使用 `pnpm dashboard`、`pnpm check:integrity`、`pnpm report:acceptance`、`pnpm diagnose:browser`。

---

## 4. 日常 3 步驟工作流

每開發 **2～4 個功能** 為一個批次，維持以下固定節奏，能將人工介入與 Token 消耗降到最低：

### 步驟 1：開工核准（人審 5～10 分鐘）
1. 請 AI 依據 `docs/ACCEPTANCE_TEMPLATE.md` 在 `docs/batches/` 起草本批 `acceptance.md`。
2. 人工快速核對 4 項核心邊界：**功能驗收條件**、**權限／資料隔離異動**、**不可逆或高風險操作**、以及**關鍵 `data-testid` / ARIA 約定**。
3. 確認無誤後核准動工。

### 步驟 2：開發期自主迴圈（人 0 分鐘，AI 0 次開瀏覽器）
- AI 全程以確定性自動化測試（Unit / DB / UI / E2E）與靜態檢查作為背壓，**不主動開啟瀏覽器消耗 Token**。
- 僅在純日誌與測試無法定位的畫面／互動卡關時，AI 才可在乾淨子對話呼叫 `pnpm front-test diagnose`（嚴格上限 **≤ 10 步、≤ 2 次快照**）；超限立即停止並標記為「**未驗證**」，禁止無限重試。
- 每次 `git commit` 皆由 `.githooks/pre-commit` 自動攔截弱化測試行為，並標紅「同次變更同時修改實作與測試檔」供收尾複查。

### 步驟 3：收尾批次簽核（人審 15～30 分鐘）
1. 執行 `pnpm front-test dashboard /path/to/your-app` 開啟 **http://127.0.0.1:4180/** 。
2. 依序檢視 **五道防線綠燈** → **桌機與手機雙 viewport 截圖與 E2E 錄影** → **CI 標紅測試異動** → **勾選 8 項必簽清單並匯出簽核報告**。
3. 確認所有核心條件通過（且無核心項目停留在「未驗證」）後，即可合併並推送至遠端倉庫。

---

## 5. 統一測試與驗收中控台操作指南

執行 `pnpm front-test dashboard [專案路徑]` 後開啟 **http://127.0.0.1:4180/** 。中控台由**頂部控制列**與 **4 大功能分頁**構成：

### 頂部控制列
- **跨專案路徑切換器**：顯示目前監控的專案路徑；隨時可貼入本機**其他前端專案路徑**並點擊「**套用切換**」，無需重啟伺服器即可切換檢視不同專案的防線狀態、截圖與報告。
- **Git 狀態標籤**：即時顯示目標專案目前分支、最新 Commit 與工作區是否乾淨。
- **外部畫面捷徑**：快速開啟目標專案的本地開發頁、Storybook 或 Playwright HTML Report。

### Tab 1：總覽與一鍵執行
- **五道防線狀態卡**：一目了然顯示 `防作弊 Integrity`、`Unit + V8 覆蓋率`（達門檻即顯示綠條）、`DB RLS`、`Storybook UI & A11y`、`Playwright E2E` 的最新通過狀態。
- **一鍵執行與即時終端串流**：點擊白名單動作按鈕（如 `全量驗證`、`防作弊`、`單元測試`、`DB 測試`、`UI 測試`、`E2E 測試`、`覆蓋率`、`產出驗收報告`），下方終端區會透過 SSE 即時串流輸出執行日誌與耗時，結束後自動更新狀態卡。
  > 安全設計：中控台後端僅允許執行預先定義的白名單腳本，拒絕任意 Shell 指令注入。

### Tab 2：視覺驗收（雙 Viewport 截圖與錄影）
- **雙 Viewport 並排對比**：同畫面並排顯示最新 E2E 產出的 **桌機（`1280×800`）** 與 **手機（`390×844`）** 截圖，點擊任一圖片可開啟全螢幕 Lightbox 細查排版、溢位、換行與遮擋。
- **流程錄影播放**：直接在分頁內播放所有 E2E `.webm` 流程錄影，快速確認核心操作流暢度，並支援一鍵下載留存。

### Tab 3：批次簽核（Acceptance & Sign-off）
- **左側驗收文件檢視**：切換閱讀目標專案的 `docs/batches/*.md` 與 `docs/ACCEPTANCE_TEMPLATE.md`，逐條核對驗收條件與未驗證項目。
- **右側 8 項必簽清單與報告匯出**：逐項勾選高風險檢查（資料庫 Migration、權限／RLS 規則、正式環境金鑰、未啟用計費路由狀態、資料格式向下相容、XSS 消毒與隔離、擴充權限變更、CI 標紅測試異動）。填寫審查人與備註後點擊「**儲存並匯出簽核報告**」，即自動寫入 `docs/reports/signoff-<batch>-<timestamp>.md` 並支援一鍵複製 Markdown。

### Tab 4：API 契約（OpenAPI 3.1）
- 自動偵測並載入目標專案的 `openapi.json`，依 HTTP Method（`GET` / `POST` / `PUT` / `PATCH` / `DELETE`）分類與關鍵字搜尋所有端點，展開即可檢視 Request / Response JSON Schema 與狀態碼契約。

---

## 6. 內建驗證靶場說明（`examples/reference-app/`）

Front Test 倉庫內附有一個完整的內建範例靶場位於 `examples/reference-app/`（包含範例前端、後端 API、PostgreSQL Migration 與 Playwright E2E）。

- **唯一用途**：作為 Front Test 工具本體的**端對端自我驗證靶場**，讓 `pnpm verify` 每次變更都能在真實全棧環境下驗證防作弊腳本、覆蓋率、DB RLS、Storybook A11y、Playwright 守門與中控台皆 100% 正常運作。
- **接入自己專案時不需要它**：當你使用 `pnpm front-test init /path/to/your-app` 接入實際專案時，完全不會複製也不會依賴 `examples/reference-app/` 內的任何檔案。

---

## 7. 常見問題排解（FAQ）

**Q1：如何在 Antigravity 將自己的專案或 Front Test 加入 `Projects`？**
在 Antigravity 左側導覽欄點擊 **`Projects`** 旁的 **`+`** → 在 macOS 選取視窗按 `⌘ + Shift + G` → 貼上專案絕對路徑（例如 `/Users/richcat/project/front_test` 或你的實際專案路徑）→ 按 Enter 並打開即可。

**Q2：提交程式碼時被 `.githooks/pre-commit` 攔截怎麼辦？**
表示本次變更在測試檔新增了禁止語法（例如 `test.skip`、`.only`、`test.fixme`、`test.todo`、空測試體、`expect(true).toBe(true)`、`eslint-disable` 或 `@ts-ignore`）。請直接修正測試或實作問題，**切勿使用 `git commit --no-verify` 繞過**（CI 端的 `check-test-integrity.mjs` 仍會阻擋合併）。

**Q3：本機沒有啟動 Docker，跑 DB 測試（如 `pnpm test:db`）會失敗嗎？**
不會。在工具倉自我驗證時，若本機未啟動 Docker Desktop 但有安裝本機 PostgreSQL（例如 macOS Homebrew `postgresql`），測試腳本會自動在系統暫存目錄啟動隔離的臨時 PostgreSQL 實例、套用 Migration 並以非 superuser 角色執行 RLS 測試，結束後自動關閉並清理。若 Docker 有啟動或於 CI 環境中，則自動使用 Docker Compose。

**Q4：我的實際專案目前只有 Vitest 或 Playwright，沒有 Storybook 或 PostgreSQL，也能用 Front Test 嗎？**
可以。Front Test 採漸進式設計：執行 `pnpm front-test init /path/to/your-app` 後，立刻獲得防作弊掃描、`pre-commit` Hook、卡關診斷限額、Playwright 錯誤＋A11y 守門與統一中控台；中控台會針對目標專案實際存在的測試腳本與產出顯示對應狀態，未導入的層不會阻礙其他功能使用。

**Q5：什麼時候才需要啟用視覺基準圖比對（`toHaveScreenshot`）與線上監控？**
依 [docs/TESTING_SPEC.md](./TESTING_SPEC.md) 第 9 節：早期開發階段介面變動頻繁，刻意先以「雙 viewport 截圖＋人工批次檢視」取代高維護成本的 pixel diff 基準圖；待產品**正式上線並有真實流量**後，再啟用 `toHaveScreenshot`、Aria Snapshot 與 Sentry Session Replay。
