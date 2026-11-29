# 引き継ぎ：claude/project-thread-k3cch9（運用一式、Issue #4）

## 現在のステータス

- [x] AGENTS.md、CLAUDE.md、README（タスク管理ツールの AGENTS.md v0.2 を踏襲した最小版）
- [x] CI 4 件（test／dependency-audit／secret-scan／build）と PR プレビュー（タスク管理ツールの ci.yml・pr-preview.yml を踏襲）
- [x] Vite + TypeScript の雛形（中身のない最小のページ）、ESLint、Vitest
- [ ] GitHub 側の設定（発注者の作業）：main のルールセットの必須チェック 4 件、GitHub Pages を gh-pages ブランチから配信

## 設計上の決定と理由

- **K-15（2026-11-29 発注者）により、運用一式を S1 から分けた。** もとは PR #3 に S1 と一緒に入れていた。S1 の中身はブランチ `claude/s1-artifact-publish` に移し、本 PR のマージ後に別の PR で出す
- **テストがまだないので、Vitest は `passWithNoTests` にした。** S1 でテストが入ったら外してよい
- **React はまだ入れない。** 入れるかは S1 以降で判断する（要件資料 §8.1 は React を想定）
- **ESLint で、通信・保存（localStorage など）・HTML の挿入を禁じている。** 外部と通信しない方針と、保存の入口を後で 1 か所にするため

## 変更した主要ファイル

`AGENTS.md`、`CLAUDE.md`、`README.md`、`.github/workflows/*`、`package.json`、`eslint.config.js`、`tsconfig.json`、`vite.config.ts`、`index.html`、`src/main.ts`

## 未解決の課題・注意点

- AGENTS.md は最小版。詳細ルール（`docs/ai/`）と `.agents/rules/` はまだない。試し運転の振り返り（要件資料 §15.3）で見直す
