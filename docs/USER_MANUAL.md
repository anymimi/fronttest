# Front Test 用戶手冊

本手冊面向使用 **Front Test** 進行日常開發、測試與批次驗收的產品負責人與開發人員，說明如何在 **不浪費 AI 瀏覽器 Token** 的前提下，透過確定性測試防線與可視化中控台完成高品質交付。

---

## 1. 系統總覽：這套工具幫你解決什麼？

傳統 AI 開發前端時，AI 常常反覆開啟瀏覽器、截圖、點擊頁面來「碰運氣驗收」，不只消耗大量 Token，還容易漏掉權限、資料庫隔離與無障礙問題。

**Front Test** 將整個流程重構成「**開發期 0 Token 確定性測試為主、批次收尾可視化驗收為輔**」：

| 模組 | 路徑 | 用途 |
|---|---|---|
| **測試與驗收中控台** | `apps/dashboard` (`pnpm dashboard`) | 本機可視化面板（`http://127.0.0.1:4180`），集中檢視五道防線、V8 覆蓋率、一鍵重跑、並排截圖／錄影檢視、互動必簽清單與 OpenAPI 3.1 文件 |
| **產品本體前端** | `apps/web` (`@front-test/web`) | Cloud 多租戶工作台（登入、租戶切換零殘留、四態清單、DOM＋Overlay 原型編輯器）與 Storybook 9 元件測試套件 |
| **Core 共用引擎** | `packages/core` (`@front-test/core`) | Zod／JSON Schema 契約、DOMPurify XSS 消毒器、Extension 採集解析、縮放座標與 Undo/Redo 歷史引擎、`PrototypeEditor` |
| **Cloud 後端與資料庫防線** | `packages/api` + `db/` | Node.js HTTP API、OpenAPI 3.1 單一真相契約、CASL 權限矩陣、PostgreSQL 非 superuser 強制 RLS、免費期配額與 `/api/billing/*` 501 守門 |
| **本機連接器** | `packages/connector` | ACP JSON-RPC 2.0 訊息契約與安全真實 Git 候選分支同步（零 shell 拼接、防路徑穿越） |
| **Chrome 擴充採集外殼** | `apps/extension` | Manifest V3 最小權限（僅 `activeTab`、`scripting`）網頁採集工具，匯出 JSON 供 Cloud 編輯器安全匯入 |

### 與 Antigravity AI Skill 的配合
- **全域通用 Skill**（`~/.gemini/config/skills/browser-last-testing/SKILL.md`）：你在 Antigravity 開啟**任何專案**都會自動生效，約束 AI 預設不亂開瀏覽器、不作弊跳過測試、卡關時嚴守步數／快照上限。
- **專案專屬 Skill**（`.agents/skills/front-test-engineering/SKILL.md` 與 `AGENTS.md`）：開啟本專案工作區時自動生效，讓 AI 直接遵守四道指令與必簽清單。

---

## 2. 環境需求與快速啟動

### 2.1 環境需求
- **Node.js**：`>= 20.0.0`
- **pnpm**：`10.x`（專案已透過 `packageManager` 鎖定）
- **PostgreSQL**（執行 `pnpm test:db` 用，二選一即可）：
  - 本機有啟動 **Docker Desktop**（預設使用 `docker-compose.test.yml` 啟動 PostgreSQL 16 + Flyway）；或
  - 本機已安裝 **Homebrew PostgreSQL**（無需開 Docker，`pnpm test:db` 會自動啟動隔離臨時 PostgreSQL 並於測完後自動清理）。

### 2.2 首次安裝與一鍵驗證

```bash
cd /Users/richcat/project/front_test
pnpm install
pnpm verify
```

`pnpm verify` 會依序執行全套 0 Token 門禁（約 20～30 秒）：
1. 防作弊掃描（`check:integrity --all`）
2. 全工作區 TypeScript 型別檢查（`typecheck`）
3. 全倉 ESLint 檢查（`lint`）
4. 前端與中控台生產建置（`build`）
5. 腳本自我回歸測試（`test:scripts`）
6. 四大核心套件＋中控台單元與 HTTP 契約測試（`test:unit`）
7. 真實 PostgreSQL RLS／CASL／免費期上限整合測試（`test:db`）
8. Storybook 9 元件四態、無障礙 A11y 與編輯器 `play` 互動測試（`test:ui`）
9. Playwright 核心 E2E、三頁 Axe A11y、錯誤硬失敗守門與雙 viewport 截圖／錄影（`test:e2e`）

### 2.3 常用指令速查表

| 指令 | 說明 | 預設網址 |
|---|---|---|
| `pnpm dashboard` | 啟動統一測試與驗收可視化中控台 | http://127.0.0.1:4180 |
| `pnpm --filter @front-test/web dev` | 啟動產品前端（Cloud Web） | http://127.0.0.1:4173 |
| `pnpm --filter @front-test/web storybook` | 啟動 Storybook 9 元件工作台 | http://127.0.0.1:6006 |
| `pnpm verify` | 一鍵跑完所有 0 Token 檢查與測試 | — |
| `pnpm test:coverage` | 產出 `core` / `api` / `connector` V8 覆蓋率報告（70% 門檻） | — |
| `pnpm report:acceptance` | 產出結構化 Markdown 批次驗收報告（`docs/reports/latest-acceptance-report.md`） | — |
| `pnpm --filter @front-test/api generate:openapi` | 依最新 Zod 契約重新生成 `packages/api/openapi.json` | — |
| `pnpm diagnose:browser -- --session <id>` | 限額瀏覽器診斷（硬上限 ≤10 步、≤2 次快照，超限標記 `未驗證`） | — |

---

## 3. 日常開發與批次驗收工作流（3 步驟）

每開發 **2～4 個功能** 為一個批次，建議嚴格維持以下節奏：

### 步驟 1：開工核准（人審 5～10 分鐘）
1. 讓 AI 依據 [docs/ACCEPTANCE_TEMPLATE.md](./ACCEPTANCE_TEMPLATE.md) 在 `docs/batches/` 起草本批 `acceptance.md`。
2. 你只需快速確認 4 件事：**功能驗收條件**、**RLS 權限異動**、**免費期配額邊界**與**關鍵 `data-testid` / ARIA 約定**，核准後再讓 AI 動工。

### 步驟 2：開發期自主迴圈（人 0 分鐘，AI 0 次開瀏覽器）
- AI 全程在背景依賴 `pnpm test:unit`、`pnpm test:db`、`pnpm test:ui`、`pnpm test:e2e` 進行確定性驗證，**不主動打開瀏覽器消耗 Token**。
- 若遇到純日誌無法定位的渲染／互動卡關，AI 僅能在乾淨子對話使用 `pnpm diagnose:browser`（**≤ 10 步、≤ 2 次快照**）；超限立即停手並標記為「**未驗證**」，絕不無限重試。
- 每次 `git commit` 都會經過 `.githooks/pre-commit` 防作弊檢查（禁止新增 `skip`/`only`/`fixme`/`todo`、空測試體、永真斷言、`eslint-disable`/`@ts-ignore` 繞過）。

### 步驟 3：批次驗收與簽核（人審 15～30 分鐘）
1. 執行 `pnpm dashboard` 打開 http://127.0.0.1:4180/ 。
2. 依序檢視 **五道防線綠燈** → **雙 viewport 截圖與 E2E 錄影** → **勾選 8 項必簽清單並匯出簽核報告**。
3. 確認無誤後即可合併至 `main` 並推送，由 GitHub Actions 執行最終雲端把關。

---

## 4. 統一測試與驗收中控台使用指南

執行 `pnpm dashboard` 後開啟 **http://127.0.0.1:4180/** ，介面由頂部導覽列與 4 個功能分頁組成：

### 頂部控制列
- **Git 狀態標籤**：即時顯示目前分支、最新 Commit 與工作區是否乾淨（Clean）。
- **跨專案路徑切換器**：預設指向 `/Users/richcat/project/front_test`；你也可以輸入本機**其他實際專案路徑**並點擊「**套用切換**」，立即檢視該專案的防作弊狀態、覆蓋率、截圖與驗收文件。
- **外部畫面捷徑**：一鍵另開「產品前端 `:4173`」、「Storybook `:6006`」、「Playwright 報告 `:9323`」。

### Tab 1：總覽與一鍵執行
- **五道防線狀態卡**：即時呈現 `防作弊 Integrity`、`Unit + V8 覆蓋率`（`core`/`api`/`connector` 達 70% 門檻顯示綠條）、`DB RLS`、`Storybook UI & A11y`、`Playwright E2E` 結果。
- **一鍵執行與即時終端機**：點擊任一白名單按鈕（`全量驗證 pnpm verify`、`防作弊`、`單元測試`、`DB RLS`、`Storybook UI`、`Playwright E2E`、`覆蓋率`），下方終端區會透過 SSE 即時串流輸出日誌與耗時，跑完後自動刷新所有卡片數據。
  > 安全設計：後端僅接受預定義的 12 個白名單腳本，拒絕任何任意指令執行。

### Tab 2：視覺驗收（截圖對比與錄影）
- **雙 Viewport 並排對比**：同畫面並排檢視 **桌機（`1280×800`）** 與 **手機（`390×844`）** 最新 E2E 截圖，點擊圖片可開啟全螢幕 Lightbox 細看排版、溢出與遮擋。
- **流程錄影播放**：直接於頁面內播放所有 E2E `.webm` 錄影檔，快速確認登入、切租戶、編輯器操作流暢度，亦支援下載留存。

### Tab 3：批次簽核（Acceptance & Sign-off）
- **左側**：切換閱讀 `docs/batches/*.md` 與標準驗收範本，核對每條 AC 條件。
- **右側**：互動式 **8 項必簽清單**（Flyway migration、RLS policy、正式環境金鑰、計費路由 501、Core 向下相容、XSS 消毒規則、Extension `manifest.json` 權限、CI 標紅測試異動）。填寫審查人與備註後點擊「**儲存並匯出簽核報告**」，系統會將簽核紀錄寫入 `docs/reports/signoff-<batch>-<timestamp>.md` 並提供一鍵複製 Markdown。

### Tab 4：API 契約（OpenAPI 3.1）
- 自動讀取 `packages/api/openapi.json`，依 HTTP Method（`GET` / `POST` / `DELETE`）分類與搜尋所有 API 端點，點擊可展開檢視 Request / Response JSON Schema 與狀態碼（含 `/api/billing/*` 預設 `501`）。

---

## 5. 產品核心功能操作指南

### 5.1 Cloud Web（http://127.0.0.1:4173/）
1. **登入**：使用預填測試帳號（`owner@front-test.dev`）登入進入工作台。
2. **多租戶切換**：透過頂部租戶切換器在租戶間切換；前端 `workspaceStore` 會在發送新請求前**同步清空**所有舊租戶快取與文件，防止任何跨租戶短暫殘留。
3. **原型編輯器（`PrototypeEditor`）**：
   - 支援 **中文 IME 組字**（組字期間不誤觸快捷鍵或提前寫入歷史）。
   - 支援 **Undo / Redo**（`Cmd/Ctrl + Z`、`Cmd/Ctrl + Shift + Z`、`Cmd/Ctrl + Y`）。
   - 支援 **多倍率縮放（如 `50%`～`200%`）下拖曳與邊角 Resize**，拖曳跨過預覽 `iframe` 不遺失指標事件。
   - **安全匯入採集包**：貼入 Chrome Extension 採集的 JSON，系統自動經 Zod Schema 驗證與 DOMPurify 消毒（剝除 `<script>`、`on*` 事件、`javascript:` 與巢狀 `<iframe>`），並隔離渲染於 `sandbox=""` iframe。

### 5.2 Chrome Extension MV3 網頁採集外殼（`apps/extension`）
1. 打開 Chrome 瀏覽器，網址列輸入 `chrome://extensions/`。
2. 開啟右上角 **開發人員模式（Developer mode）**。
3. 點擊 **載入未封裝項目（Load unpacked）**，選擇 `/Users/richcat/project/front_test/apps/extension`。
4. 瀏覽任意目標網頁，點擊擴充圖示 → 點擊 **Capture Active Tab** → 點擊 **Copy JSON**，再貼回 Cloud Web 編輯器的「匯入採集包」即可安全還原為可編輯原型。
   > 權限安全：本擴充僅申請 `activeTab` 與 `scripting`，未申請 `<all_urls>`、`cookies`、`tabs` 或 `webRequest`。

### 5.3 本機連接器（`packages/connector`）
提供給本機 AI 工具與 Cloud 同步專案用：
- **ACP 契約**（`src/acp.ts`）：支援 `status.ping`、`project.sync`、`candidate.apply` 的嚴格 Zod 驗證。
- **安全 Git 工作區**（`src/gitWorkspace.ts`）：建立候選分支、提交變更與產生 diff；內建分支名白名單與路徑穿越／`.git` 覆寫防護。

---

## 6. 如何套用到其他實際專案

1. **在 Antigravity 中加入本專案或你的實際專案**：
   - 點擊左側導航欄 **`Projects`** 旁的 **`+`** → 按 `⌘ + Shift + G` → 貼上專案路徑（如 `/Users/richcat/project/front_test` 或你的實際專案路徑）→ 按 Enter 並打開。
2. **輕量移植到既有專案（3 步零侵入）**：
   - 複製 `scripts/check-test-integrity.mjs`、`scripts/playwright-diagnose.mjs` 與 `.githooks/pre-commit`，並在該專案執行 `git config core.hooksPath .githooks`。
   - 將 `e2e/tests/fixtures.ts` 套用到既有的 2～3 條 Playwright 核心測試，立刻獲得「任何 `console.error` / `pageerror` / HTTP 5xx 自動失敗」與頁面級 A11y 守門。
   - 打開 `pnpm dashboard`，在頂部路徑切換器輸入該實際專案路徑，即可用同一個中控台管理它。

---

## 7. 常見問題排解（FAQ）

**Q1：本機沒有啟動 Docker，跑 `pnpm test:db` 會失敗嗎？**
不會。只要本機有安裝 PostgreSQL（如 macOS Homebrew `postgresql`），`packages/api/scripts/run-db-tests.mjs` 會自動在系統暫存目錄建立隔離資料庫、套用全部 `db/migrations/V*.sql`、以非 superuser `app_user` 執行真實 RLS 測試，並在結束後自動關閉進程與刪除暫存目錄。若 Docker 有啟動（或於 GitHub Actions CI 中），則自動使用 Docker Compose 的 PostgreSQL 16 + Flyway。

**Q2：提交程式碼時被 `.githooks/pre-commit` 擋下來怎麼辦？**
代表本次提交在測試檔新增了禁止項目（例如 `test.skip`、`.only`、`test.todo`、空測試體、`expect(true).toBe(true)`、`eslint-disable` 或 `@ts-ignore`）。請修正測試本身，**切勿使用 `--no-verify` 繞過**（GitHub Actions 的 `integrity-guard` 仍會阻擋合併）。

**Q3：修改 API 欄位或路由後，`openapi.test.ts` 報契約漂移失敗？**
這是正常的保護機制。請在 `packages/api/src/contracts.ts` 更新 Schema 後，執行 `pnpm --filter @front-test/api generate:openapi` 更新 `packages/api/openapi.json` 並一併提交即可。

**Q4：什麼時候才需要啟用視覺基準圖比對（`toHaveScreenshot`）與計費／Sentry 監控？**
依 [docs/TESTING_SPEC.md](./TESTING_SPEC.md) 第 9 節：早期開發介面變動大、且尚無真實付費流量時刻意不啟用，避免高維護噪音。待產品**正式上線有真實流量**後再啟用 Sentry Session Replay 與視覺基準圖；待**開啟付費收款**時，再於 `pnpm test:db` 補齊計費 4 類確定性測試並啟用計費路由。
