# 批次驗收單範本（acceptance.md）

> **使用方式**：每批（2～4 個功能）開工前，由 AI 依本範本起草並交由人類於 5～10 分鐘內核准。未核准前不得進入大規模實作。

---

## 批次基本資訊

- **批次編號**：`BATCH-XXX`
- **目標分支**：`feat/batch-xxx`
- **涵蓋功能（2～4 項）**：
  1. `<功能一>`
  2. `<功能二>`
  3. `<功能三（選填）>`
  4. `<功能四（選填）>`
- **開工核准狀態**：`[ ] 待核准` / `[ ] 已核准`

---

## 1. 功能驗收條件

> 每條條件必須對應明確的 0 Token 驗證層（`test:unit` / `test:db` / `test:ui` / `test:e2e`）。若開發期卡關診斷超限（>10 步或 >2 次快照），狀態一律標記為 `未驗證`。

| 編號 | 功能與行為描述 | 驗證層 | 預期結果（URL／API／DB／元件狀態） | 狀態 |
|---|---|---|---|---|
| AC-1 | `<範例：登入後建立原型文件>` | `test:e2e` | 導向 `/workspace`，API 回傳 201，清單出現新建專案 | `PENDING` |
| AC-2 | `<範例：切換租戶後清空前端快取>` | `test:e2e` | 切至租戶 B 後，畫面上絕不短暫或殘留租戶 A 資料 | `PENDING` |
| AC-3 | `<範例：匯入含 <script> 的外部 HTML>` | `test:unit` | 消毒器剝除 `<script>`、`onerror`、`javascript:`，通過 Zod Schema | `PENDING` |
| AC-4 | `<範例：非 100% 縮放倍率拖曳節點>` | `test:ui` | `0.5x` 與 `1.5x` 下拖曳／resize 命中且座標正確 | `PENDING` |

---

## 2. RLS 與 CASL 權限矩陣

> 凡新增或異動資料表、角色、API 路由，必須於此表填妥並由 `pnpm test:db`（非 superuser `app_user`、`FORCE ROW LEVEL SECURITY`）與 `pnpm -r test:unit`（CASL）雙重驗證一致。

| 資料表／資源 | 角色／上下文 | SELECT | INSERT | UPDATE | DELETE | 備註 |
|---|---|---|---|---|---|---|
| `projects` | 未設 `app.current_tenant_id`（fail-closed） | 回傳 0 筆 | 拒絕 | 拒絕 | 拒絕 | 連線池歸還後亦同 |
| `projects` | 跨租戶（Tenant A 讀寫 Tenant B） | 回傳 0 筆 | 拒絕 | 拒絕 | 拒絕 | RLS 強制阻擋 |
| `projects` | 同租戶 `owner` | 允許 | 允許 | 允許 | 允許 | CASL + RLS 一致 |
| `projects` | 同租戶 `editor` | 允許 | 允許 | 允許 | 拒絕 | CASL + RLS 一致 |
| `projects` | 同租戶 `viewer` | 允許 | 拒絕 | 拒絕 | 拒絕 | 只讀 |

---

## 3. 免費期配額與防濫用邊界

| 防護項目 | 本批邊界值 | 超過上限預期行為 | 驗證層 |
|---|---|---|---|
| 單一租戶專案數量上限 | `<例如：10 個>` | 拒絕建立並回傳 `403` / `429` | `test:unit` + `test:db` |
| 單一用戶 HTML 採集包匯入大小上限 | `<例如：512 KB>` | 拒絕匯入並回傳 `413 Payload Too Large` | `test:unit` + `test:db` |
| API Rate Limit | `<例如：60 req/min>` | 拒絕並回傳 `429 Too Many Requests` | `test:unit` |
| 計費骨架路由（`/api/billing/*`） | 預設關閉 | 一律回傳 `501 Not Implemented`（或 `404`） | `test:unit` |

---

## 4. 不可逆操作與相容性聲明

- **Flyway Migration**：`無` / `<列出新增檔名，例如 db/migrations/V2__xxx.sql>`
- **不可逆資料操作**：`無` / `<說明刪除、欄位降級或資料轉移風險>`
- **Core Schema 向下相容**：`<確認舊版 JSON 與 Extension fixture round-trip 通過>`

---

## 5. 關鍵 `data-testid` 與 ARIA 約定

> E2E 與 Storybook `play` 只依賴此表約定的穩定屬性，禁止依賴易變文案或樣式 class。

| 畫面／元件 | 屬性類型 | 約定值 | 用途說明 |
|---|---|---|---|
| 租戶切換器 | `data-testid` | `tenant-switcher` | 切換當前租戶並觸發 store 清零 |
| 工作台專案清單 | `data-testid` | `workspace-project-list` | 驗證四態與租戶隔離顯示 |
| 編輯器畫布 | `data-testid` | `prototype-editor-canvas` | 驗證 `transform: scale()` 與互動命中 |
| 採集預覽 iframe | `data-testid` | `captured-preview-frame` | 驗證 `sandbox=""` 屬性與消毒結果 |
| `<新增元素>` | `role` / `data-testid` | `<約定值>` | `<用途>` |

---

## 6. 批次結束必簽清單（人工確認 15～30 分鐘）

- [ ] **CI 標紅測試檔變動**：已檢視同 PR 同時修改實作與測試檔／`play` 斷言的摘要，確認無降低測試強度。
- [ ] **驗收條件與未驗證清單**：所有核心 AC 全數 `PASS`，無核心項目殘留 `未驗證`。
- [ ] **Playwright 原生 HTML Report**：已檢視核心流程錄影與桌機（`1280×800`）／手機（`390×844`）截圖。
- [ ] **Chrome Extension 手測（如適用）**：已於 2～3 個真實外部網站手測採集並匯入原型。
- [ ] **Flyway migration**：已審查所有 SQL 遷移腳本。
- [ ] **RLS policy**：已確認非 superuser、`FORCE ROW LEVEL SECURITY` 與 fail-closed 未弱化。
- [ ] **正式環境金鑰**：確認無任何密鑰或憑證寫死於 repo。
- [ ] **計費骨架路由**：確認 `/api/billing/*` 預設關閉（回傳 `404` 或 `501`）。
- [ ] **Core 編輯器資料格式向下相容**：確認舊檔與 Extension round-trip 測試通過。
- [ ] **採集原型 XSS 消毒規則異動**：確認未放寬危險標籤／屬性／協議或 `sandbox` 隔離。
- [ ] **Extension `manifest.json` 權限變更**：確認未新增非必要權限。
