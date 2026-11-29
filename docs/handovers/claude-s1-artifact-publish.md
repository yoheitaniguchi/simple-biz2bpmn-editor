# 引き継ぎ：claude/s1-artifact-publish（S1／V-1、Issue #2）

## 現在のステータス

- [x] Vite + TypeScript の雛形、ESLint、Vitest
- [x] 試作を `src/core/`（検証・配置・XML 生成・指示文）と `src/main.ts`（画面）に分けて移した。テスト 25 件
- [x] 指示文を `docs/prompt/structuring-v1.md` に置き、ビルドで取り込む
- [x] Artifact 用の 1 ファイルのビルド（`npm run build:artifact` → `dist-artifact/artifact.html`）
- [x] 画面にコミット番号を出す
- [x] 運用一式（CI 4 件、PR プレビュー、AGENTS.md など）は PR #3（Issue #4）で main に入った。このブランチはその上に S1 を足す（K-15）
- [x] AGENTS.md・CLAUDE.md・README の S1 向けの追記、公開の手順（`docs/artifact-publish.md`）
- [x] きれいな clone（3bd0dda）から Artifact を同じ URL で更新した（2026-11-29、版 3）
- [ ] 発注者による claude.ai 上での確認（「構造化する」まで）
- [ ] マージ後に main からビルドし、同じ URL の Artifact を更新して Issue #2 に記録する
- [ ] GitHub 側の設定（発注者の作業）：main のルールセットの必須チェック 4 件、GitHub Pages を gh-pages ブランチから配信

## 設計上の決定と理由

- **React はまだ使わない。** S1 の目的は V-1（反映の手順）で、画面は試作をそのまま移せば足りるため。React 化は S2 以降で判断する（要件資料 §8.1 は React を想定している）
- **bpmn-js はビルドで同梱する。** 試作の初版で、CDN からの読み込みが Artifact 上で動かなかったため（Issue #1 の K-2 の 2）
- **Artifact 用は中身だけの HTML にする。** Artifact は公開時に `<!doctype>`・`<html>`・`<head>`・`<body>` を付けるため。`scripts/inline-artifact-lib.mjs`
- **Google Fonts は使わない。** 外部と通信しない方針に合わせ、システムの書体にした（試作は Google Fonts を使っていた）
- **保存はまだしない。** 保存は S2 の「保存先の差し替え口」で入れる。ESLint で localStorage などを禁じている

## 変更した主要ファイル

`src/core/*`、`src/main.ts`、`src/app/*`、`index.html`、`vite.config.ts`、`scripts/inline-artifact*.mjs`、`docs/prompt/*`、`docs/artifact-publish.md`、`.github/workflows/*`、`AGENTS.md`、`CLAUDE.md`、`README.md`

## 未解決の課題・注意点

- Artifact へ Claude 以外から公開する手段は不明。今は Claude のセッションが公開する
- CDN からの読み込みが動かなかった原因は不明
- AGENTS.md は最小版。詳細ルール（`docs/ai/`）と `.agents/rules/` はまだない
