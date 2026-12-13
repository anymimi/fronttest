# AGENTS.md

本倉庫（**Front Test**）為**通用 0 Token 前端測試與可視化驗收工具**，採用「確定性 0 Token 測試為主、瀏覽器探索為最後手段」的工程規範。所有 AI coding agents（Antigravity、Claude Code、Codex 等）開始任何開發、修改或除錯前，必須先閱讀並遵守以下文件：

1. **唯一真相來源（測試與品質防線規範）**：[docs/TESTING_SPEC.md](docs/TESTING_SPEC.md)
2. **工具用戶手冊**：[docs/USER_MANUAL.md](docs/USER_MANUAL.md)
3. **專案操作技能規範**：[.agents/skills/front-test-engineering/SKILL.md](.agents/skills/front-test-engineering/SKILL.md)
4. **開工驗收單範本**：[docs/ACCEPTANCE_TEMPLATE.md](docs/ACCEPTANCE_TEMPLATE.md)

---

## 目錄職責劃分

- **工具本體（通用）**：`bin/`（統一 CLI）、`templates/`（跨專案範本）、`apps/dashboard/`（可視化中控台）、`scripts/`（防作弊／診斷限額／報告與腳本回歸測試）、`docs/`、`.githooks/`、`.github/`、`.agents/`。
- **內建驗證靶場（僅供自我驗證）**：`examples/reference-app/`（含範例 `packages/`、`apps/`、`db/`、`e2e/` 與 `docker-compose.test.yml`），僅用於 `pnpm verify` 驗證工具本體端對端運作，不對外部專案暴露為產品功能。

---

## 必跑指令契約

```bash
# 統一工具 CLI
pnpm front-test init <targetDir>   # 一鍵接入任意外部前端專案
pnpm front-test check [targetDir]  # 執行全倉防作弊掃描
pnpm front-test report [targetDir] # 產出結構化 Markdown 批次驗收報告
pnpm front-test dashboard [dir]    # 啟動可視化中控台（http://127.0.0.1:4180）

# 工具倉自我驗證與品質門禁
pnpm verify                        # 一鍵全量驗證（integrity + typecheck + lint + build + 全套測試）
pnpm check:integrity               # 防作弊檢查（阻擋 skip / only / fixme / todo / 空測試 / 永真斷言）
pnpm test:scripts                  # CLI 與守門腳本自我回歸測試
pnpm typecheck                     # 全 workspace TypeScript 型別檢查
pnpm lint                          # ESLint 靜態檢查

# 內建驗證靶場四道 0 Token 測試（examples/reference-app/）
pnpm test:unit                     # 單元與 HTTP 契約測試
pnpm test:db                       # 真實 PostgreSQL RLS / CASL 整合測試（嚴禁 mock RLS）
pnpm test:ui                       # Storybook 9 + Vitest Browser Mode + addon-a11y
pnpm test:e2e                      # Playwright 核心 E2E（雙 viewport 截圖、錄影與錯誤硬失敗守門）
```

## 不可違反之硬規則

- **開發期預設 0 次開啟瀏覽器**：僅在確定性測試與日誌無法定位時，於乾淨子 session 透過 `pnpm front-test diagnose -- --session <id> -- <args>`（或 `pnpm diagnose:browser`，上限 ≤10 步、≤2 次快照；超限立即停止並標記 `未驗證`，嚴禁自動重試）診斷。
- **嚴禁弱化測試**：禁止新增 `test.skip` / `it.skip` / `describe.skip` / `.only` / `test.fixme` / `test.todo`、空測試體、永真斷言或 `eslint-disable` / `@ts-ignore` 繞過；禁止使用 `git commit --no-verify`。
- **嚴禁 mock RLS**：凡涉及多租戶資料庫權限驗證，必須透過 `pnpm test:db` 連真實 PostgreSQL 非 superuser 角色 `app_user` 執行。
- **批次節奏**：每批 2～4 個功能，先產出並獲人類核准 `acceptance.md` 後再實作，交付時附上結構化報告與必簽清單預檢。
