# 引き継ぎ：claude/issue18-externals（Issue #18 の PR 1）

## 現在のステータス

- [x] 指示文 v2（`docs/prompt/structuring-v2.md`）、`PROMPT_VERSION` = 2
- [x] 主の図を③で描く（`drawFlow`）。警告、原文の印、選んだときの詳細、指標
- [x] S4 の描き比べの欄を外した（`src/externalsView.ts` を削除）
- [x] 回帰：v1 の結果からの XML が変わらないこと、v1 で保存した結果を読み込めることをテストで固定
- [x] テスト 82 件。Playwright で、例の表示、プールとメッセージフローの選択、Claude の結果の引用の印、Web 版の v1 の復元とスマホ幅を確認
- [x] Gemini のレビュー（対応は a22bd23）、洋平さんの確認・マージ（PR #20）
- [ ] PR 2（サンプル、物差し、配置の詰め、メッセージイベント化、12 回前後の実行）

## 設計上の決定と理由

設計は `docs/design/s4-external-parties.md` §7。

- 選択の id は、社内の要素が IR の id、外部の要素が「@」＋ XML の id。IR の id は英小文字・数字・ハイフンだけなので重ならない
- 比較の欄（S3）の「IR 経由」も v2 で動く。記録の `promptVersion` が 2 になる。まとめを版ごとに分けるかは PR 2 で扱う

## 変更した主要ファイル

`src/core/{externals,prompt}.ts`、`src/main.ts`、`index.html`、`src/app/styles.css`、`docs/prompt/{structuring-v2.md,README.md}`、`docs/design/s4-external-parties.md`、`AGENTS.md`、テスト

## 未解決の課題・注意点

- ムーの Space に写した `src/core/` とずれる（`externals.ts`、`prompt.ts` の版）。PR 2 の後にまとめて知らせる
