---
name: front-test-engineering
description: Front Test 通用 0 Token 前端測試與可視化驗收工具開發與驗證規範（統一 CLI、跨專案範本、可視化中控台、防作弊與限額診斷腳本、以及內建驗證靶場四道 0 Token 指令與必簽清單）。
---

# Front Test 專案開發與驗證技能規範

開始修改本專案任何檔案前，先閱讀 [docs/TESTING_SPEC.md](../../../docs/TESTING_SPEC.md)（若本次任務另有指定 `acceptance.md` 則一併遵循，未指定則預設全自動執行、免人工開工核對），並同時遵守全域 `browser-last-testing` 紀律（預設 0 次開瀏覽器、介面可見實作不可見、禁止 `skip`/`only`/`fixme`/`todo` 與硬編碼本機個人路徑、卡關診斷 ≤10 步／≤2 快照且超限標 `未驗證`）。

---

## 1. 統一 CLI 與 0 Token 驗證指令契約

```bash
# 統一 CLI（跨專案接入與日常操作）
pnpm front-test run <url | targetDir>               # 一鍵自動測試執行中網站或本機前端專案
pnpm front-test plan [targetDir] [--agents=claude|codex|vscode] # 0 Token 靜態掃描並自動產出計畫與 Playwright 測試碼
pnpm front-test ui [targetDir]                      # 啟動可視化零指令介面（http://127.0.0.1:4180）
pnpm front-test init <targetDir> [--force]          # 一鍵安裝防作弊、個人路徑守門、限額診斷、pre-commit、E2E 守門與選用驗收範本
pnpm front-test check [targetDir]                   # 執行防作弊與個人路徑洩漏全倉掃描
pnpm front-test diagnose -- --session <id> -- <args> # 限額瀏覽器卡關診斷（上限 ≤10 步 / ≤2 快照）
pnpm front-test report [targetDir]                  # 產出結構化 Markdown 批次驗收報告
pnpm front-test dashboard [targetDir]               # 啟動統一測試與驗收中控台（同 ui，http://127.0.0.1:4180）

# 工具倉完整自我驗證門禁
pnpm verify              # 一次執行 integrity + typecheck + lint + build + test:unit + test:scripts + test:db + test:ui + test:e2e
pnpm test:scripts        # CLI（bin/front-test.mjs）與 scripts/*.mjs 回歸測試
pnpm check:integrity     # 防作弊掃描
pnpm typecheck           # 全 workspace TypeScript 型別檢查
pnpm lint                # ESLint 靜態檢查

# 內建驗證靶場（examples/reference-app/）四道 0 Token 指令
pnpm test:unit           # 單元與 HTTP 契約測試
pnpm test:db             # 真實 PostgreSQL RLS / CASL 整合測試（嚴禁 mock RLS）
pnpm test:ui             # Storybook 9 + Vitest Browser Mode + addon-a11y
pnpm test:e2e            # Playwright 核心 E2E（錯誤硬失敗＋A11y 守門、雙 viewport 截圖與錄影）
```

---

## 2. 模組分工與強制技術規則

### 2.1 工具本體（`bin/`、`templates/`、`scripts/`、`apps/dashboard/`、`docs/`）

- **零耦合與跨專案通用**：`bin/front-test.mjs`、`templates/*`、`scripts/*` 與 `apps/dashboard/` 嚴禁寫死特定業務名稱或假設只有本倉庫能用；`front-test init` 預設安全跳過已存在檔案（僅在 `--force` 時覆寫）。
- **中控台安全與可讀性**：`apps/dashboard/` 後端僅允許執行白名單指令，拒絕任意 Shell 拼接；回傳終端摘要前剝除 ANSI 色彩跳脫碼，並同時相容外部專案結構與 `examples/reference-app/`。
- **腳本自我回歸**：任何修改 `bin/front-test.mjs`、`templates/` 或 `scripts/*.mjs`，必須補齊並通過 `pnpm test:scripts`（使用 `os.tmpdir()` 隔離並自動清理）。

### 2.2 內建驗證靶場（`examples/reference-app/`）

> `examples/reference-app/` 僅作為 Front Test 本體的端對端驗證靶場，供 `pnpm verify` 驗證五道防線。修改靶場時須維持以下基準不退化：

- **Core（`examples/reference-app/packages/core`）**：維持 DOM＋獨立 Overlay 結構、`DOMPurify` XSS 消毒與 `sandbox=""` iframe 隔離、Schema round-trip 與純 TS 縮放／歷史引擎單測。
- **API 與 DB（`examples/reference-app/packages/api`、`examples/reference-app/db/`）**：嚴禁 mock RLS；維持非 superuser `app_user`、`ENABLE`＋`FORCE ROW LEVEL SECURITY`、fail-closed、`SET LOCAL` 連線池零殘留、CASL／RLS 同矩陣對照與 `/api/billing/*` 501 守門。
- **Web、Storybook 與 E2E（`examples/reference-app/apps/web`、`examples/reference-app/e2e/`）**：元件四態 story 與 `@storybook/addon-a11y`（`test: 'error'`）、編輯器 3 條固定 `play`（IME、Undo/Redo、非 100% 縮放拖曳／resize）、切租戶清快取與雙 viewport（`1280×800`、`390×844`）截圖／錄影。
- **Connector 與 Extension（`examples/reference-app/packages/connector`、`examples/reference-app/apps/extension`）**：真實臨時 Git repo 整合測試（嚴禁 mock `git`）與 Manifest V3 最小權限守門（僅 `activeTab`、`scripting`）。

---

## 3. 自動交付與選用高風險檢查清單

Front Test 預設**全自動完成規劃、實作與確定性驗證**，不強制要求人工開工核對或批次簽核：

1. 執行 `pnpm verify`（或對應防作弊、個人路徑檢查、型別、Lint 與全套 0 Token 測試）確認全綠。
2. （**選用 Optional**）僅當團隊需要書面批次簽核或涉及高風險變更時，可依 [docs/ACCEPTANCE_TEMPLATE.md](../../../docs/ACCEPTANCE_TEMPLATE.md) 與以下 8 項高風險清單檢核（未涉及項目註記 N/A）：
   - [ ] 資料庫 Migration（`db/migrations/*.sql`）
   - [ ] RLS / 權限規則（非 superuser、`FORCE ROW LEVEL SECURITY`、fail-closed）
   - [ ] 正式環境金鑰（確認無寫死密鑰）
   - [ ] 計費骨架路由（`/api/billing/*` 預設關閉回傳 `501`/`404`）
   - [ ] 資料格式向下相容（round-trip PASS）
   - [ ] XSS 消毒規則與 `sandbox=""` iframe 隔離
   - [ ] Chrome Extension `manifest.json` 權限變更
   - [ ] CI 標紅測試檔／`play` 斷言異動審查
