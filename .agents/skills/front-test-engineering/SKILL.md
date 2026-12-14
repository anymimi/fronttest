---
name: front-test-engineering
description: Front Test 獨立、唯讀報告型（Report-Only）、低 Token 前端測試產品開發與驗證規範（統一 CLI、工作區狀態機、P0/P1 確定性檢查、選用唯讀 AI 助手、EN/繁體中文雙語介面、防作弊與限額診斷，以及內建驗證靶場四道 0 Token 指令）。
---

# Front Test 專案開發與驗證技能規範

開始修改本專案任何檔案前，先閱讀 [docs/TESTING_SPEC.md](../../../docs/TESTING_SPEC.md)（若本次任務另有指定 `acceptance.md` 則一併遵循，未指定則預設全自動執行、人工審核為選用），並同時遵守全域 `browser-last-testing` 紀律（預設 0 次開瀏覽器、介面可見實作不可見、禁止 `skip`/`only`/`fixme`/`todo` 與硬編碼本機個人路徑、卡關診斷 ≤10 步／≤2 快照且超限標 `UNVERIFIED`）。

---

## 1. 統一 CLI 與 0 Token 驗證指令契約

```bash
# 統一產品 CLI（純報告、絕不寫入目標專案；產物存於 $FRONT_TEST_HOME 或 ~/.front-test）
pnpm front-test run <url | targetDir>                 # 檢測網站或對本機專案唯讀掃描（支援 --config/--sitemap/--urls/--diff/--fail-on/--step-summary/--out）
pnpm front-test plan <targetDir>                      # 0 Token 唯讀靜態掃描，於工作區產出 plan.md 與 generated.spec.ts（別名 scan）
pnpm front-test runs                                  # 列出歷史執行與狀態（--limit / --status / --type）
pnpm front-test show <runId>                          # 顯示指定執行摘要、問題與報告路徑
pnpm front-test diff <baseRunId> <headRunId>          # 依穩定指紋比對兩次執行（新增／已修復／持續存在）
pnpm front-test clean                                 # 清理工作區舊執行（--keep / --older-than / --all）
pnpm front-test ui                                    # 啟動本機雙語可視化介面（http://127.0.0.1:4180，空白起步；別名 dashboard）
pnpm front-test chat [runId]                          # 選用唯讀 BYOK AI 測試助手（預設關閉）
pnpm front-test check [targetDir]                     # 唯讀防作弊與個人路徑洩漏掃描
pnpm front-test diagnose -- --session <id> -- <args>  # 限額瀏覽器卡關診斷（上限 ≤10 步 / ≤2 快照）

# 倉庫完整自我驗證門禁
pnpm verify              # 一次執行 integrity + typecheck + lint + build + test:unit + test:scripts + test:db + test:ui + test:e2e
pnpm test:scripts        # CLI、狀態機、確定性檢查模組與唯讀 AI 助手回歸測試
pnpm check:integrity     # 防作弊與個人路徑洩漏掃描
pnpm typecheck           # 全 workspace TypeScript 型別檢查
pnpm lint                # ESLint 靜態檢查

# 內建驗證靶場（examples/reference-app/）四道 0 Token 指令
pnpm test:unit           # Dashboard 與靶場套件單元與 HTTP 契約測試
pnpm test:db             # 真實 PostgreSQL RLS / CASL 整合測試（嚴禁 mock RLS）
pnpm test:ui             # Storybook 9 + Vitest Browser Mode + addon-a11y
pnpm test:e2e            # Playwright 核心 E2E（錯誤硬失敗＋A11y 守門、雙 viewport 截圖與錄影）
```

---

## 2. 模組分工與強制技術規則

### 2.1 產品本體（`bin/`、`src/`、`apps/dashboard/`、`scripts/`、`templates/`、`docs/`）

- **純報告、零目標專案寫入**：`bin/front-test.mjs`、`src/` 與 `apps/dashboard/` 嚴禁對目標專案執行任何檔案寫入／刪除；所有檔案輸出必經 `src/workspace.mjs` 與 `src/readonlyGuard.mjs`（拒絕 `--out` 指向目標專案內部），並由 `test-scripts.mjs` 以目錄樹 SHA-256 驗證零異動。`templates/` 僅作手動複製範本。
- **確定性檢查與狀態機**：`src/checks/` 維持純函式、0 Token、附穩定 `fingerprint`；`src/workspace.mjs` 強制驗證 `queued → running → passed | failed | error | cancelled` 狀態轉移與 `resolveArtifact` 路徑穿越／Symlink 防護。
- **選用唯讀 AI 助手邊界（`src/assistant/`）**：預設關閉、凍結唯讀工具清單（絕無寫檔／改碼／Shell／瀏覽器工具）；`apiKey` 嚴禁寫入磁碟（`config.json` 僅存非密鑰設定且權限 `0600`），所有輸出與錯誤均遮罩金鑰。
- **本機可視化介面安全與雙語守門（`apps/dashboard/`）**：僅綁定 `127.0.0.1`、檢查本機 `Host`/`Origin`、空白起步不預載任何範例靶場資料；人工審查筆記僅寫入 run 目錄內；EN / 繁體中文鍵值與佔位符須 100% 對等且 `.tsx` 零中文硬編碼。
- **隔離回歸測試**：所有測試必須使用臨時 `FRONT_TEST_HOME`（`os.tmpdir()`）並在結束後清理，絕不污染真實 `~/.front-test` 或寫死本機個人路徑。

### 2.2 內建驗證靶場（`examples/reference-app/`）

> `examples/reference-app/` 僅作為 Front Test 本體的端對端自我驗證靶場，供 `pnpm verify` 驗證五道防線。修改靶場時須維持以下基準不退化：

- **Core（`examples/reference-app/packages/core`）**：維持 DOM＋獨立 Overlay 結構、`DOMPurify` XSS 消毒與 `sandbox=""` iframe 隔離、Schema round-trip 與純 TS 縮放／歷史引擎單測。
- **API 與 DB（`examples/reference-app/packages/api`、`examples/reference-app/db/`）**：嚴禁 mock RLS；維持非 superuser `app_user`、`ENABLE`＋`FORCE ROW LEVEL SECURITY`、fail-closed、`SET LOCAL` 連線池零殘留、CASL／RLS 同矩陣對照與 `/api/billing/*` 501 守門。
- **Web、Storybook 與 E2E（`examples/reference-app/apps/web`、`examples/reference-app/e2e/`）**：元件四態 story 與 `@storybook/addon-a11y`（`test: 'error'`）、編輯器 3 條固定 `play`（IME、Undo/Redo、非 100% 縮放拖曳／resize）、切租戶清快取與雙 viewport（`1280×800`、`390×844`）截圖／錄影。
- **Connector 與 Extension（`examples/reference-app/packages/connector`、`examples/reference-app/apps/extension`）**：真實臨時 Git repo 整合測試（嚴禁 mock `git`）與 Manifest V3 最小權限守門（僅 `activeTab`、`scripting`）。

---

## 3. 唯讀交付與選用人工審核清單

Front Test 預設**唯讀產出報告、全自動驗證**，不強制要求人工開工核對或簽核：

1. 執行 `pnpm verify`（或對應 `node scripts/check-test-integrity.mjs --all`、`typecheck`、`lint`、`test:scripts`、`test:unit`）確認全綠與 0 筆個人路徑洩漏。
2. （**選用 Optional**）僅當團隊需要書面批次審核或涉及高風險變更時，可於 run 目錄紀錄筆記或依 [docs/ACCEPTANCE_TEMPLATE.md](../../../docs/ACCEPTANCE_TEMPLATE.md) 檢核以下高風險項目（未涉及項目註記 N/A）：
   - [ ] 資料庫 Migration（`db/migrations/*.sql`）
   - [ ] RLS / 權限規則（非 superuser、`FORCE ROW LEVEL SECURITY`、fail-closed）
   - [ ] 正式環境金鑰與 AI 助手設定（確認無寫死密鑰、無 API Key 寫入磁碟）
   - [ ] 計費骨架路由（`/api/billing/*` 預設關閉回傳 `501`/`404`）
   - [ ] 資料格式向下相容（round-trip PASS）
   - [ ] XSS 消毒規則與 `sandbox=""` iframe 隔離
   - [ ] Chrome Extension `manifest.json` 權限變更
   - [ ] CI 標紅測試檔／`play` 斷言異動審查
