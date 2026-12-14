# AGENTS.md

本倉庫（**Front Test**）為**獨立、唯讀報告型（Report-Only）、低 Token 前端測試產品**，採用「純報告不改碼、確定性 0 Token 測試為主、瀏覽器探索為最後手段、選用唯讀 AI 助手」的工程規範。所有 AI coding agents（Antigravity、Claude Code、Codex 等）開始任何開發、修改或除錯前，必須先閱讀並遵守以下文件：

1. **唯一真相來源（測試與品質防線規範）**：[docs/TESTING_SPEC.md](docs/TESTING_SPEC.md)
2. **中英雙語用戶手冊**：[docs/USER_MANUAL.md](docs/USER_MANUAL.md) | [docs/USER_MANUAL.zh-TW.md](docs/USER_MANUAL.zh-TW.md)
3. **競品分析與定位邊界**：[docs/COMPETITIVE_ANALYSIS.md](docs/COMPETITIVE_ANALYSIS.md)
4. **專案操作技能規範**：[.agents/skills/front-test-engineering/SKILL.md](.agents/skills/front-test-engineering/SKILL.md)
5. **（選用）手動複製範本說明**：[templates/README.md](templates/README.md)

---

## 目錄職責劃分

- **產品本體（通用）**：`bin/front-test.mjs`（統一 CLI）、`src/`（唯讀引擎、`workspace.mjs`、`readonlyGuard.mjs`、`config.mjs`、`discovery.mjs`、`diff.mjs`、`checks/`、`reporters/`、選用唯讀 `assistant/`、雙語 `i18n/`）、`apps/dashboard/`（本機雙語可視化介面 `127.0.0.1:4180`）、`scripts/`（防作弊／限額診斷／回歸測試）、`templates/`（僅供手動複製的選用範本）、`docs/`、`.githooks/`、`.github/`、`.agents/`。
- **內建驗證靶場（僅供自我驗證）**：`examples/reference-app/`（含範例 `packages/`、`apps/`、`db/`、`e2e/` 與 `docker-compose.test.yml`），僅用於 `pnpm verify` 驗證產品本體端對端運作，不預載於 UI、也不暴露為外部產品內容。

---

## 必跑指令契約

```bash
# 統一產品 CLI（所有產物皆存於 $FRONT_TEST_HOME 或 ~/.front-test，絕不寫入目標專案）
pnpm front-test run <url | dir>          # 檢測執行中網站或對本機專案進行唯讀掃描（支援 --config/--sitemap/--urls/--diff/--fail-on/--step-summary）
pnpm front-test plan <targetDir>         # 0 Token 唯讀靜態掃描，於工作區產出 plan.md 與 generated.spec.ts
pnpm front-test runs                     # 檢視歷史執行紀錄與狀態
pnpm front-test show <runId>             # 檢視指定執行摘要與問題清單
pnpm front-test diff <baseId> <headId>   # 依穩定指紋比對兩次執行（新增／已修復／持續存在）
pnpm front-test clean                    # 清理舊執行紀錄（--keep / --older-than / --all）
pnpm front-test ui                       # 啟動本機雙語可視化介面（http://127.0.0.1:4180，空白起步）
pnpm front-test chat [runId]             # 選用唯讀 BYOK AI 測試助手（預設關閉）
pnpm front-test check [targetDir]        # 唯讀防作弊與個人路徑洩漏掃描
pnpm front-test diagnose -- --session <id> -- <args> # 限額瀏覽器卡關診斷（≤10 步 / ≤2 快照）

# 倉庫自我驗證與品質門禁
pnpm verify                              # 一鍵全量驗證（integrity + typecheck + lint + build + 全套測試）
pnpm check:integrity                     # 防作弊與個人路徑洩漏檢查（阻擋 skip / only / fixme / todo / 空測試 / 永真斷言 / 硬編碼個人路徑）
pnpm test:scripts                        # CLI、確定性檢查模組與選用唯讀 AI 助手回歸測試
pnpm typecheck                           # 全 workspace TypeScript 型別檢查
pnpm lint                                # ESLint 靜態檢查

# 內建驗證靶場四道 0 Token 測試（examples/reference-app/）
pnpm test:unit                           # Dashboard 與靶場套件單元與 HTTP 契約測試
pnpm test:db                             # 真實 PostgreSQL RLS / CASL 整合測試（嚴禁 mock RLS）
pnpm test:ui                             # Storybook 9 + Vitest Browser Mode + addon-a11y
pnpm test:e2e                            # Playwright 核心 E2E（雙 viewport 截圖、錄影與錯誤硬失敗守門）
```

---

## 不可違反之硬規則

- **嚴格唯讀報告原則（Report-Only）**：產品核心（`bin/`、`src/`、`apps/dashboard/`）**絕不可向目標專案寫入、修改或刪除任何檔案**；所有執行紀錄、報告、截圖、產出計畫與選用人工筆記一律存於 `$FRONT_TEST_HOME`（預設 `~/.front-test`），且拒絕 `--out` 指向目標專案內部。
- **AI 測試助手安全邊界**：預設關閉、嚴格唯讀（無寫檔／套用 Patch／執行 Shell／驅動瀏覽器工具）；API Key 僅允許透過環境變數或執行期記憶體傳入，**嚴禁寫入 `config.json` 或任何報告／日誌**。
- **EN / 繁體中文雙語一致性**：新增或修改任何使用者可見字串時，必須同步更新 `en` 與 `zh-TW` 翻譯檔，並禁止於 `apps/dashboard/src/components/*.tsx` 硬編碼中文。
- **開發期預設 0 次開啟瀏覽器**：僅在確定性測試與日誌無法定位時，於乾淨子 session 透過 `pnpm front-test diagnose -- --session <id> -- <args>`（上限 ≤10 步、≤2 次快照；超限立即停止並標記 `UNVERIFIED`）診斷。
- **嚴禁弱化測試與個人路徑洩漏**：禁止新增 `test.skip` / `it.skip` / `describe.skip` / `.only` / `test.fixme` / `test.todo`、空測試體、永真斷言或 `eslint-disable` / `@ts-ignore` 繞過；禁止在任何追蹤檔案中寫死本機個人路徑（如 `/Users/<username>/`、`/home/<username>/`、`C:\Users\<username>\`）；禁止使用 `git commit --no-verify`。
- **嚴禁 mock RLS**：凡涉及多租戶資料庫權限驗證，必須透過 `pnpm test:db` 連真實 PostgreSQL 非 superuser 角色 `app_user` 執行。
- **選用人工審核（Optional）**：預設全自動產出報告，無需強制人工開工核對或簽核；人類按需開啟 `front-test ui` 檢視或記錄選用筆記（存於 run 目錄內）。
