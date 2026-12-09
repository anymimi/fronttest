# AGENTS.md

本專案（`front_test`）採用**確定性 0 Token 測試為主、瀏覽器探索為最後手段**的工程規範。所有 AI coding agents（Antigravity、Claude Code、Codex 等）開始任何開發、修改或除錯前，必須先閱讀並遵守以下文件：

1. **唯一真相來源（測試與架構規範）**：[docs/TESTING_SPEC.md](docs/TESTING_SPEC.md)
2. **專案操作技能規範**：[.agents/skills/front-test-engineering/SKILL.md](.agents/skills/front-test-engineering/SKILL.md)
3. **開工驗收單範本**：[docs/ACCEPTANCE_TEMPLATE.md](docs/ACCEPTANCE_TEMPLATE.md)

---

## 必跑指令契約

```bash
pnpm test:unit          # Core & API 單元測試（Schema / XSS / 縮放 / CASL / 免費配額 / 計費 501）
pnpm test:db            # 真實 PostgreSQL RLS / CASL / 免費期整合測試（嚴禁 mock RLS）
pnpm test:ui            # Storybook 9 + Vitest Browser Mode + a11y + 編輯器 3 條 play
pnpm test:e2e           # Playwright 核心 E2E（切租戶清快取、雙 viewport 截圖、錄影報告）
pnpm typecheck          # 全 workspace TypeScript 型別檢查
pnpm lint               # ESLint 靜態檢查
pnpm check:integrity    # 防作弊檢查（阻擋 skip / only / fixme；標紅同次實作+測試異動）
```

## 不可違反之硬規則

- **開發期預設 0 次開啟瀏覽器**：僅在確定性測試與日誌無法定位時，於乾淨子 session 透過 `pnpm diagnose:browser`（上限 ≤10 步、≤2 次快照；超限立即停止並標記 `未驗證`，嚴禁自動重試）診斷。
- **嚴禁弱化測試**：禁止新增 `test.skip` / `it.skip` / `describe.skip` / `.only` / `test.fixme`；禁止使用 `git commit --no-verify`。
- **嚴禁 mock RLS**：所有多租戶權限驗證必須透過 `pnpm test:db` 連真實 PostgreSQL 非 superuser 角色 `app_user` 執行。
- **批次節奏**：每批 2～4 個功能，先產出並獲人類核准 `acceptance.md` 後再實作，交付時附上結構化報告與必簽清單預檢。
