---
name: front-test-engineering
description: front_test 專案專屬 AI coding agent 開發與測試規範（四道 0 Token 指令、Core DOM+Overlay 與 XSS、PostgreSQL RLS/CASL/免費期防線、Storybook 9 四態與 3 條 play、Playwright 核心 E2E 與必簽清單）。
---

# front_test 專案開發與測試技能規範

開始修改本專案任何檔案前，先閱讀 [docs/TESTING_SPEC.md](../../../docs/TESTING_SPEC.md) 與本批 `acceptance.md`，並同時遵守通用的 `browser-last-testing` 紀律（預設 0 次開瀏覽器、介面可見實作不可見、禁止 `skip`/`only`/`fixme`、卡關診斷 ≤10 步／≤2 快照且超限標 `未驗證`）。

---

## 1. 四道 0 Token 指令與工具腳本契約

```bash
# 1. 單元測試（Core Schema/round-trip/XSS/縮放/undo-redo、API CASL/免費配額/rate limit/計費 501）
pnpm test:unit

# 2. 真實 PostgreSQL RLS／CASL／免費期整合測試（非 superuser app_user、FORCE RLS、fail-closed）
pnpm test:db

# 3. Storybook 9 + Vitest Browser Mode + addon-a11y（四態 story + 編輯器 3 條 play）
pnpm test:ui

# 4. Playwright 核心 E2E（切租戶清快取、雙 viewport 1280×800 & 390×844 截圖、錄影與 HTML Report）
pnpm test:e2e

# 靜態與防作弊檢查（每次 commit 與交付前必跑）
pnpm typecheck
pnpm lint
pnpm check:integrity

# 瀏覽器卡關診斷限額 wrapper（僅在真卡關時於乾淨子 session 使用，上限 ≤10 步 / ≤2 快照）
pnpm diagnose:browser -- --session <id> -- <playwright-cli args>
```

---

## 2. 各模組強制技術規則

### 2.1 Core 共用層（`packages/core` / `@front-test/core`）

- **DOM 為主＋獨立 SVG/DOM Overlay 控制層**：外層以 CSS `transform: scale()` 縮放平移，選取框與 resize 把手置於獨立 Overlay 層。
- **XSS 防護**：外部採集 HTML 原型必須以 `DOMPurify`（`isomorphic-dompurify`）嚴格消毒（剝除 `<script>`、`on*` 事件、`javascript:`/`vbscript:`/`data:text/html` URL、巢狀 `<iframe>`/`<object>`/`<embed>`），並渲染於 `sandbox=""` iframe（禁開 `allow-same-origin`）。
- **Schema 與相容性**：變更原型資料格式時，必須維持舊版 JSON 與 Chrome Extension 採集 fixture 的 round-trip 測試全綠。
- **縮放與歷史引擎**：螢幕／畫布座標換算與 undo/redo 引擎維持純 TS 並由 `test:unit` 覆蓋。

### 2.2 Cloud 後端與資料庫（`packages/api`、`db/`、`docker-compose.test.yml`）

- **嚴禁 mock RLS**：`pnpm test:db` 必須連線真實 PostgreSQL，以無 `BYPASSRLS` 的非 superuser 角色 `app_user` 執行。
- **強制 RLS 與 Fail-Closed**：多租戶資料表必須同時啟用 `ENABLE ROW LEVEL SECURITY` 與 `FORCE ROW LEVEL SECURITY`；未設定 `app.current_tenant_id` 時，查詢回傳 0 筆、寫入必拒。
- **連線池零殘留**：所有租戶交易必須使用 `SET LOCAL`（或 `set_config(..., true)`），確保連線歸還不殘留租戶狀態。
- **CASL 與 RLS 同矩陣對照**：`owner` / `editor` / `viewer` 與跨租戶行為須於 `unit.test.ts` 與 `rls.db.test.ts` 保持一致。
- **免費期防濫用與計費骨架**：必測單租戶專案數量上限、HTML 採集包大小上限（`413`）、API rate limit（`429`）；計費骨架路由 `/api/billing/*` 預設關閉並回傳 `501`（或 `404`）。

### 2.3 Cloud 前端、Storybook 9 與 E2E（`apps/web`、`e2e/`）

- **四態覆蓋**：核心元件必備 `Default / Loading / Error / Empty` 四態 story，並通過 `@storybook/addon-a11y`（`test: 'error'`）。
- **編輯器 3 條固定 `play` 互動測試**：
  1. 中文 IME 組字（`compositionstart` / `compositionend` 期間不誤觸快捷鍵與歷史寫入）。
  2. Undo / Redo 快捷鍵（`Ctrl/Cmd+Z`、`Ctrl/Cmd+Shift+Z`、`Ctrl+Y`）。
  3. 非 100% 縮放倍率（如 `0.5x` / `1.5x`）下的拖曳與 resize 命中（含經過 `sandbox=""` iframe 不丟 `pointermove`）。
- **切換租戶清零快取**：切至新租戶前必須同步清空前端 store 與文件快取，並由 E2E 驗證絕無短暫或殘留跨租戶資料。
- **抗脆 E2E**：只鎖 URL、API／狀態與穩定 `data-testid`／語意 ARIA；早期不啟用 `toMatchAriaSnapshot`；必附桌機（`1280×800`）與手機（`390×844`）截圖及流程錄影。

---

## 3. 批次交付與必簽清單

完成每批 2～4 個功能前：

1. 依 [docs/ACCEPTANCE_TEMPLATE.md](../../../docs/ACCEPTANCE_TEMPLATE.md) 核對所有驗收條件。
2. 執行 `pnpm check:integrity`、`pnpm typecheck`、`pnpm lint` 與四道 0 Token 指令確認全綠。
3. 在交付報告中逐項預檢必簽清單：
   - [ ] Flyway migration（`db/migrations/*.sql`）
   - [ ] RLS policy（非 superuser、`FORCE ROW LEVEL SECURITY`、fail-closed）
   - [ ] 正式環境金鑰（確認無寫死密鑰）
   - [ ] 計費骨架路由（`/api/billing/*` 預設關閉回傳 `501`/`404`）
   - [ ] Core 編輯器資料格式向下相容（round-trip PASS）
   - [ ] 採集原型 XSS 消毒規則與 `sandbox=""` iframe 隔離
   - [ ] Chrome Extension `manifest.json` 權限變更
   - [ ] CI 標紅測試檔／`play` 斷言異動審查
