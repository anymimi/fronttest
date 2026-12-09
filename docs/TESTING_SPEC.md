# 測試與品質防線規範（TESTING_SPEC）

本文件為本專案測試體系的唯一真相來源（Single Source of Truth），適用於所有 AI coding agents 與開發／審查人員。所有程式碼變更、測試撰寫與批次驗收均須嚴格遵循本規範。

---

## 1. 核心架構與設計原則

本專案採用**確定性 0 Token 測試為主、瀏覽器探索為最後手段**的分層防線：

1. **單元與契約層（`pnpm -r test:unit`）**：以 TypeScript 型別檢查、ESLint 與 Vitest 覆蓋純邏輯、Zod／JSON Schema 契約、縮放座標換算、歷史引擎、HTML/CSS 消毒器與 Extension 採集純解析。
2. **真實資料庫與權限層（`pnpm test:db`）**：透過 Docker Compose 啟動真實 PostgreSQL 與 Flyway，驗證非 superuser 角色的 RLS（Row-Level Security）、CASL 權限矩陣與免費期防濫用邊界。
3. **元件與編輯器互動層（`pnpm test:ui`）**：透過 Storybook 9（`@storybook/addon-vitest` + `@storybook/addon-a11y`）在真實瀏覽器中 0 Token 執行元件四態、無障礙檢查與編輯器互動 `play` 測試。
4. **核心端對端防線（`pnpm test:e2e`）**：以 Playwright Test 針對每批 3～5 條抗脆核心路徑執行全棧驗證，產出原生 HTML Report、流程錄影與雙 viewport 截圖。
5. **CI 防作弊硬閘門（`node scripts/check-test-integrity.mjs`）**：強制阻擋新增跳過／聚焦測試標記，並對同一次變更同時異動實作與測試檔／`play` 斷言輸出標紅審查清單。

---

## 2. 專案目錄契約

```text
.
├── AGENTS.md                    # 跨工具 AI coding agent 統一入口（Antigravity／Claude Code／Codex）
├── .agents/
│   └── skills/
│       └── front-test-engineering/
│           └── SKILL.md         # 本專案 AI coding agent 操作技能規範
├── docs/
│   ├── TESTING_SPEC.md          # 本規範（唯一真相來源）
│   ├── ACCEPTANCE_TEMPLATE.md   # 每批開工用 acceptance.md 標準範本
│   └── batches/                 # 各批次開工與驗收紀錄（如 batch-02-acceptance.md）
├── packages/
│   ├── core/                    # @front-test/core：Schema、消毒器、採集解析、DOM+Overlay 編輯器
│   ├── api/                     # @front-test/api：後端 API、CASL、租戶連線池、免費期配額防線
│   └── connector/               # @front-test/connector：本機連接器（ACP JSON-RPC 契約、真實 Git CLI 封裝）
├── apps/
│   ├── web/                     # @front-test/web：Cloud 前端（React 18 + Vite + Tailwind + Storybook 9）
│   └── extension/               # @front-test/extension：Chrome Extension MV3（最小權限採集外殼與純 JS DOM 採集器）
├── db/
│   └── migrations/              # Flyway SQL migrations（含 RLS policy）
├── e2e/                         # Playwright 核心 E2E 測試與 playwright.config.ts
├── scripts/
│   ├── check-test-integrity.mjs # 防作弊檢查腳本（CI 與 pre-commit 共用）
│   └── playwright-diagnose.mjs  # 瀏覽器卡關診斷限額 wrapper（≤10 步、≤2 快照、超限標未驗證）
├── .githooks/
│   └── pre-commit               # 本機提交前防作弊提醒與檢查
├── .github/workflows/
│   └── ci.yml                   # CI 流程（防作弊 + 四道 0 Token 指令）
└── docker-compose.test.yml      # 測試用 PostgreSQL + Flyway 環境
```

---

## 3. 技術棧分批納管表

| 模組／技術棧 | 納管階段 | 測試手段（全 0 Token） | 架構規則與測試邊界 |
|---|---|---|---|
| **Core 共用層**<br>TypeScript、React 18（契約、UI 元件、編輯器與專案引擎） | **第一批** | `Vitest` + `Storybook 9`（`addon-vitest` + `addon-a11y`） | 採用 **DOM 為主（HTML/CSS + React）＋獨立 SVG/DOM Overlay 控制層**；必測 Zod／JSON Schema、舊檔與 Extension round-trip、XSS 消毒 fixture、縮放座標換算、IME／undo／非 100% 縮放互動（詳見第 4 節）。 |
| **Cloud 前端**<br>React 18、TS、Vite、Tailwind | **第一批** | `Storybook 9`（四態 story）+ `Playwright Test`（每批 3～5 條核心 E2E、`page.screencast`、雙 viewport 截圖） | 元件必備 `default / loading / error / empty` 四態；早期不啟用 `toMatchAriaSnapshot`；核心 E2E 只鎖 URL、API／DB 結果與約定 `data-testid`，不鎖易變文案與 CSS；**必測「切換租戶後前端快取／store 清零」**。 |
| **Cloud 後端＋DB／權限**<br>Node.js/TS、PostgreSQL、Flyway、CASL、RLS、Git | **第一批** | `Vitest` + `Docker Compose`（真實 PostgreSQL + Flyway）跑 `pnpm test:db` | **嚴禁 mock RLS**。強制非 superuser 角色 `app_user`、`ENABLE`＋`FORCE ROW LEVEL SECURITY`、fail-closed（未設 tenant context 必拒）、連線池 `SET LOCAL` 切租戶無殘留、CASL 與 RLS 同矩陣對照；必測免費期配額、HTML 採集包大小上限與 API rate limit。 |
| **本機連接器**<br>Node.js/TS、ACP、Git（`packages/connector`） | **第二批（已納入 `pnpm -r test:unit`）** | `Vitest` + 真實臨時 Git repo 純 Node 整合測試（嚴禁 mock `git`） | 覆蓋 ACP JSON-RPC 訊息契約（Zod 驗證）、真實 `git` CLI 工作流（初始化、候選分支、提交、diff、清理臨時目錄）以及 `execFileSync` 陣列傳參與分支名／路徑穿越防護。 |
| **Chrome Extension MV3**<br>JavaScript、`// @ts-check`（`apps/extension`） | **第二批（已納入 `pnpm -r test:unit`）** | `Vitest`（靜態 HTML fixture + `manifest.json` 權限守門）+ `tsc --noEmit`（`checkJs`） | 覆蓋 Manifest V3 最小權限守門（僅 `activeTab`、`scripting`，禁 `<all_urls>`／`cookies`／`tabs`／`webRequest`／`unsafe-eval`）與純函式 `captureElementTree` → `@front-test/core` `parseExtensionCapture` round-trip 與 XSS 剝除；並於每批人工確認階段在 2～3 個真實外部網站手測採集與匯入。 |
| **macOS 原生介面**<br>Swift、AppKit | **排除** | 獨立使用 Xcode `XCTest`／`XCUITest` | 不納入本 repo 的 `pnpm`／Playwright 測試管線。 |

---

## 4. Core 編輯器、XSS 與縮放規則

### 4.1 編輯器架構（DOM 為主＋獨立 Overlay 控制層）

- 編輯器主體採 **HTML/CSS + React DOM** 渲染，直接複用瀏覽器原生排版與中文輸入法（IME）。
- 選取框、拖曳把手、resize 控制點與輔助線置於**獨立 SVG/DOM Overlay 控制層**，與文件內容分離。
- 外層畫布使用 CSS `transform: scale()` 進行縮放與平移。

### 4.2 採集原型 XSS 防護（防 Stored XSS）

- 所有從外部網頁採集匯入的 HTML 原型預覽，必須隔離於 **`sandbox=""` iframe** 中渲染（禁止開啟 `allow-same-origin`，或改走獨立靜態網域）。
- 匯入與渲染前必須經過嚴格 HTML/CSS 消毒器（如 DOMPurify），強制剝除：
  - `<script>` 標籤與內嵌腳本
  - 事件屬性（`onerror`、`onload`、`onclick` 等 `on*` 屬性）
  - 危險協議（`javascript:`、`vbscript:`、`data:text/html` URL）
  - 巢狀 `<iframe>`、`<object>`、`<embed>`
- `pnpm -r test:unit` 必須包含針對上述 payload 的 XSS 消毒 fixture 測試。

### 4.3 編輯器互動與縮放規則

- 所有螢幕座標與畫布邏輯座標的轉換必須抽為純 TypeScript 函式，並於 `test:unit` 覆蓋多種縮放倍率（如 `0.5x`、`1x`、`1.5x`、`2x`）。
- Storybook 9 `play` 互動測試必須固定覆蓋以下 3 項：
  1. **中文 IME 組字**：正確處理 `compositionstart` / `compositionend`，組字期間不誤觸快捷鍵或提前寫入 undo 歷史。
  2. **Undo / Redo 快捷鍵**：`Ctrl+Z` / `Cmd+Z` 與 Redo 狀態切換正確。
  3. **非 100% 縮放倍率下的拖曳與 resize 命中**：驗證 `transform: scale()` 下座標無偏移，且拖曳經過 iframe 時不遺失 `pointermove` 事件。
- **效能警戒線**：單頁節點數超過約 500～1,000 個且出現掉幀時，再導入視口虛擬化或靜態預覽圖快取（前期不預支實作）。

---

## 5. Cloud 後端、RLS 與免費期防線規則

- **非 superuser 連線**：應用與 `test:db` 連線必須使用無 `BYPASSRLS` 權限的 `app_user` 角色。
- **強制 RLS 與 Fail-Closed**：多租戶資料表必須同時啟用 `ENABLE ROW LEVEL SECURITY` 與 `FORCE ROW LEVEL SECURITY`；未設定 `app.current_tenant_id` 時，查詢回傳 0 筆、寫入一律拒絕。
- **連線池零殘留**：所有租戶查詢必須在交易內使用 `SET LOCAL app.current_tenant_id = ...`，確保連線歸還連線池後不殘留上一租戶上下文。
- **CASL 與 RLS 一致性**：`owner` / `editor` / `viewer` 權限矩陣須同時在應用層（CASL）與資料庫層（RLS）驗證一致。
- **免費期防濫用邊界**：`test:unit` 與 `test:db` 必須驗證單一租戶專案數量上限、單一用戶 HTML 採集包匯入大小上限，以及 API rate limit。
- **計費骨架預設關閉**：若 repo 內存在計費路由（如 `/api/billing/*`），在正式開啟付費前必須保持關閉並回傳 `404` 或 `501 Not Implemented`，且由自動化測試鎖定。
- **資料庫測試重置策略**：`test:db` 使用單一測試交易回滾或 `TRUNCATE ... RESTART IDENTITY CASCADE` 確保每次重跑完全乾淨。

---

## 6. 四道 0 Token 指令契約

所有指令均須在 CI 與本機以 0 Token 確定性執行：

| 指令 | 涵蓋範圍 | 執行環境 | 失敗處置 |
|---|---|---|---|
| `pnpm -r test:unit` | TypeScript 型別檢查、ESLint、Vitest（Core Schema／round-trip／XSS 消毒／縮放座標／undo-redo、API CASL／免費配額／rate limit／計費 501、Extension 純解析） | 純 Node.js（無需 Docker） | 立即阻擋合併 |
| `pnpm test:db` | Docker Compose 真實 PostgreSQL 16 + Flyway → RLS 防假綠燈、fail-closed、連線池切租戶零殘留、CASL／RLS 對照、免費期配額與匯入上限 | Docker Compose | 立即阻擋合併 |
| `pnpm test:ui` | Storybook 9 + `@storybook/addon-vitest` + `@storybook/addon-a11y`（Core UI＋編輯器 3 條 `play`＋Cloud 元件四態） | 真實瀏覽器（Playwright provider） | 立即阻擋合併 |
| `pnpm test:e2e` | 全棧環境（Flyway 預建 template DB 快速重置）→ Playwright Test 執行每批 3～5 條核心 E2E（含切租戶清快取）＋流程錄影＋桌機（`1280×800`）與手機（`390×844`）截圖 | Playwright + 全棧 | 立即阻擋合併 |

補充防作弊指令：
- `node scripts/check-test-integrity.mjs`（或 `pnpm check:integrity`）：偵測新增 `test.skip` / `it.skip` / `describe.skip` / `.only` / `test.fixme` 時回傳非 0 exit code；偵測同一次 commit/PR 同時修改實作與測試檔／`play` 斷言時輸出標紅警告清單。

---

## 7. 每批 2～4 個功能的工作流

| 階段 | 負責方 | 具體動作 | 節奏與約束 |
|---|---|---|---|
| **1. 開工** | AI 起草 → **人核准** | 依 `docs/ACCEPTANCE_TEMPLATE.md` 產出本批 `acceptance.md`，明定功能條件、RLS 權限異動表、不可逆操作、免費期配額邊界與關鍵 `data-testid`／ARIA 約定 | 人審 5～10 分鐘（不可省略） |
| **2. 開發期** | AI 自主迴圈 | 邏輯與 RLS 採「介面可見、實作不可見」；僅跑 `test:unit`、`test:db`、`test:ui` 作為背壓。預設 0 次開啟瀏覽器；僅在真卡關時於乾淨子 session 執行限額診斷（≤10 步、≤2 次快照，超限標「未驗證」） | 人 0 分鐘；內循環 0 Token |
| **3. 批次打包** | CI 全自動 | 依序執行防作弊檢查、`test:unit`、`test:db`、`test:ui`、`test:e2e`，產出 Playwright 原生 HTML Report（含短片與雙 viewport 截圖）。任何測試失敗或核心條件標記「未驗證」均阻擋合併 | 人 0 分鐘；全 0 Token |
| **4. 批次確認** | **人看與簽** | 依序檢視並簽核：① `acceptance.md` 結果與「未驗證」清單；② Playwright HTML Report 錄影與雙 viewport 截圖（另於 2～3 個真實網站手測 Extension 採集）；③ CI 標紅的測試檔變動摘要；④ 必簽清單（第 8 節） | 人審 15～30 分鐘 |

---

## 8. 必簽清單（批次確認強制檢查）

每批合併前，審查人必須逐項確認以下高風險變動：

- [ ] **Flyway migration**：所有 `db/migrations/*.sql` 變更無破壞性資料遺失且可重複套用。
- [ ] **RLS policy**：多租戶表維持 `ENABLE` + `FORCE ROW LEVEL SECURITY`、非 superuser 隔離與 fail-closed。
- [ ] **正式環境金鑰與敏感設定**：無任何密鑰寫死於程式碼或設定檔。
- [ ] **計費骨架路由狀態**：若 repo 內存在計費路由（如 `/api/billing/*`），確認預設關閉並回傳 `404` 或 `501`。
- [ ] **Core 編輯器資料格式向下相容**：既有版本原型 JSON 與 Extension 採集格式通過 round-trip 測試。
- [ ] **採集原型 XSS 消毒規則異動**：任何消毒器白名單放寬或 `sandbox` iframe 屬性變更均經人工審閱。
- [ ] **Chrome Extension `manifest.json` 權限變更**：未新增非必要主機權限或敏感權限。
- [ ] **CI 標紅測試檔變動**：凡同 PR 同時修改實作與測試檔／`play` 斷言，已確認非為降低斷言強度而修改。

---

## 9. 未來演進觸發條件

以下項目於初期刻意不啟用，待明確達到對應觸發條件後再行補齊：

| 觸發條件 | 補上的層／項目 |
|---|---|
| **開始有真實流量（正式上線）** | 1. 導入 **Feature Flag 灰度發布**與 **Sentry Session Replay**（監測線上 JS 錯誤、rage click 與 dead click）。<br>2. UI 趨於穩定後，啟用 `toMatchAriaSnapshot` 與本機 Docker `toHaveScreenshot`（視覺基準圖於批次確認時由人核准）。 |
| **未來開啟付費／金流** | 1. 於 `pnpm test:db` 補齊**計費 4 類確定性測試**：冪等鍵重送、webhook 重複／亂序送達與簽章失敗必拒、併發扣額度防超賣、方案降級／取消後權限即時回收。<br>2. 必簽清單加回「計費 API 與金流頁外部 script 盤點」；優先採用金流商託管付款頁（如 Stripe Checkout／Hosted iframe）以縮小 PCI DSS 6.4.3／11.6.1 合規範圍。 |
