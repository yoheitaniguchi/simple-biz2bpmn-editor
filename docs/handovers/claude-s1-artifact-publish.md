# 引き継ぎ：claude/s1-artifact-publish（S1／V-1、Issue #2）

## 現在のステータス

- [x] Vite + TypeScript の雛形、ESLint、Vitest
- [x] 試作を `src/core/`（検証・配置・XML 生成・指示文）と `src/main.ts`（画面）に分けて移した。テスト 27 件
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
- PR #5 のレビュー（Gemini、2026-11-29）で、S1 では直さず S2・S3 で扱う点：
  - 同じレーンで隣り合うノード間のフローのラベルが、遷移先のタスクの枠に重なる（`bpmnXml.ts` のラベルの位置。S3・S4 の配置の検証で直す）
  - レーンの XML ID が、記号違いや日本語の ID で衝突しうる（`laneXmlId` を `xmlIds` と同じ仕組みにする）
  - 空白や改行をまたぐ引用は、検証は通るが原文のハイライトが出ない（`main.ts` の `quoteRanges`。FR-13 で直す）
  - テストの追加：開始から届かないノード、開始への流入・終了からの流出、分岐の出るフロー不足、未登録の担当者、ID の重複
  - `inline-artifact-lib.mjs` の `<script src>` を除く正規表現を、引用符の違いにも合うようにする
  - 要件資料 §6 の `sourceQuotes`（矛盾のときの両方の引用）は、指示文と IR ではまだ `sourceQuote` 1 つ
- レビューで直したもの：指示文の不明点の種類に `missing-link` を足した。推定のノードの検証で、不明点が `kind: "inferred"` であることも確かめるようにした
