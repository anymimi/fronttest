# 批次驗收單（BATCH-02：本機連接器 + Chrome Extension MV3）

> 依 [docs/ACCEPTANCE_TEMPLATE.md](../ACCEPTANCE_TEMPLATE.md) 建立，涵蓋第二批模組（`@front-test/connector` 與 `@front-test/extension`）之功能條件、安全／權限邊界與必簽檢核點。

---

## 批次基本資訊

- **批次編號**：`BATCH-02`
- **目標分支**：`feat/batch-02-connector-extension`
- **涵蓋功能（2 項）**：
  1. 本機連接器（`packages/connector` / `@front-test/connector`）：ACP JSON-RPC 訊息契約與真實 Git CLI 工作區操作封裝
  2. Chrome Extension MV3（`apps/extension` / `@front-test/extension`）：最小權限 MV3 採集外殼、純 JS DOM 採集器與 Core Schema／XSS 消毒對接
- **開工核准狀態**：`[x] 已核准`

---

## 1. 功能驗收條件

> 所有條件均由 `pnpm -r test:unit` 與 `pnpm typecheck` 以 0 Token 確定性執行。若開發期卡關診斷超限（>10 步或 >2 次快照），狀態一律標記為 `未驗證`。

| 編號 | 功能與行為描述 | 驗證層 | 預期結果（契約／Git／Manifest／XSS） | 狀態 |
|---|---|---|---|---|
| AC-1 | **ACP JSON-RPC 訊息契約驗證**：支援 `project.sync`、`candidate.apply`、`status.ping` 等請求、回應與錯誤碼（純 TS + Zod） | `test:unit` | 合法訊息解析通過；缺少必要欄位、未知方法或型別錯誤回傳結構化驗證失敗／標準錯誤碼 | `PENDING` |
| AC-2 | **本機連接器真實 Git 工作流與注入防護**：嚴禁 mock `git`，於 `os.tmpdir()` 建立真實臨時 Git repo 執行初始化、建立候選分支、寫入與提交變更、產出 base diff、列出分支，並於 `afterEach` 清理臨時目錄 | `test:unit` | 完整 Git 工作流通過；非法分支名（含 shell 元字元或控制字元）與路徑穿越（`..`）必遭阻擋；所有 `git` 參數皆以 `execFileSync` 陣列傳遞 | `PENDING` |
| AC-3 | **Chrome Extension MV3 `manifest.json` 最小權限守門**：驗證 Manifest V3 宣告與安全邊界 | `test:unit` | `manifest_version === 3`；權限僅含 `activeTab`、`scripting`；明確不含 `<all_urls>`、`cookies`、`tabs`、`webRequest`、`debugger`；CSP 不含 `unsafe-eval` | `PENDING` |
| AC-4 | **Extension DOM 採集靜態 HTML Fixture Round-Trip + XSS 消毒**：`captureElementTree(root, meta)` 輸出接入 `@front-test/core` `parseExtensionCapture` | `test:unit` | 合法結構節點完整保留並通過 Zod Schema；惡意 `<script>`、`onerror`、`javascript:` URL、巢狀 `<iframe>` 等 XSS 向量 100% 剝除；純 JS 檔以 `// @ts-check` 通過 `tsc --noEmit` | `PENDING` |

---

## 2. 安全、權限與隔離邊界

### 2.1 本機連接器（`@front-test/connector`）

| 安全項目 | 強制邊界 | 違規／非法輸入預期行為 | 驗證層 |
|---|---|---|---|
| Git CLI 參數傳遞 | 一律使用 `execFileSync('git', [...args])` 陣列，禁止 shell 字串拼接 | 杜絕指令注入 | `test:unit` |
| 分支名稱白名單 | 僅允許安全字元集（如英數、`-`、`_`、`/`，禁止以 `-` 開頭、`..`、空白與 shell 元字元） | 拋出驗證錯誤並拒絕執行 `git` | `test:unit` |
| 工作區檔案路徑 | 必須解析落於指定臨時／工作區根目錄之內，禁止 `..` 路徑穿越 | 拒絕寫入並拋出錯誤 | `test:unit` |
| 臨時目錄清理 | 測試於 `os.tmpdir()` 建立隔離 repo 並於 `afterEach` 刪除 | 無殘留臨時目錄污染本機 | `test:unit` |

### 2.2 Chrome Extension MV3（`@front-test/extension`）

| 安全項目 | 強制邊界 | 預期行為 | 驗證層 |
|---|---|---|---|
| Manifest 版本 | `manifest_version: 3` | 固定為 3 | `test:unit` |
| 最小權限白名單 | 僅宣告 `activeTab`、`scripting` | 禁止 `<all_urls>`、`cookies`、`tabs`、`webRequest`、`debugger` | `test:unit` |
| Content Security Policy | 遵循 MV3 嚴格 CSP | 禁止 `unsafe-eval` | `test:unit` |
| 採集階段腳本安全 | `captureElementTree` 不執行任何內嵌 script | 輸出交由 `@front-test/core` `parseExtensionCapture` 強制執行 Zod + DOMPurify 消毒 | `test:unit` |

### 2.3 RLS／CASL 與免費期防線（本批無異動）

- 本批不修改 `db/migrations/*.sql`、RLS policy、CASL 矩陣、免費期配額與計費骨架路由 `/api/billing/*`；既有 `test:db` 與 API `test:unit` 須維持全綠。

---

## 3. 不可逆操作與相容性聲明

- **Flyway Migration**：無。
- **不可逆資料操作**：無。
- **Core Schema 向下相容**：`@front-test/extension` 採集輸出必須符合 `@front-test/core` 既有 `ExtensionCapturePayloadSchema`（`schemaVersion: "1.0.0"`），既有舊版 JSON 與 round-trip 測試維持全綠。

---

## 4. 批次結束必簽清單（人工確認 15～30 分鐘）

- [ ] **CI 標紅測試檔變動**：已檢視同次提交／PR 實作與測試檔異動摘要，確認無弱化斷言或新增 `skip`/`only`/`fixme`。
- [ ] **驗收條件與未驗證清單**：AC-1 ~ AC-4 全數 `PASS`，無核心項目殘留 `未驗證`。
- [ ] **Chrome Extension `manifest.json` 權限變更（本批重點必簽）**：已逐項核對 `apps/extension/manifest.json`，確認僅含 `activeTab`、`scripting`，無 `<all_urls>`、`cookies`、`tabs`、`webRequest`、`debugger` 或 `unsafe-eval`。
- [ ] **Chrome Extension 真實網站手測（本批重點必簽）**：已於 2～3 個真實外部網站手測 popup 觸發採集並將產出 JSON 匯入 Cloud 編輯器。
- [ ] **採集原型 XSS 消毒與 Core 資料格式相容**：確認 `captureElementTree` → `parseExtensionCapture` round-trip 與 XSS 剝除測試全過。
- [ ] **本機連接器安全邊界**：確認無 shell 字串拼接、分支名與路徑穿越阻擋測試通過、真實臨時 Git repo 測試無殘留。
- [ ] **既有防線回歸**：`pnpm typecheck`、`pnpm lint`、`pnpm check:integrity`、`pnpm test:unit`、`pnpm test:db`、`pnpm test:ui`、`pnpm test:e2e` 全綠。
- [ ] **正式環境金鑰與計費骨架路由**：確認無寫死密鑰且 `/api/billing/*` 維持關閉（`501`/`404`）。
