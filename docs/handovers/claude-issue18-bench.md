# 引き継ぎ：claude/issue18-bench（Issue #18 の PR 2）

PR 1（`claude/issue18-externals`、PR #20）の上に積んでいる。PR 1 の内容は `docs/design/s4-external-parties.md` §7。

## 現在のステータス

- [x] PR 1：指示文 v2、主の図を③で描く、S4 の欄を外す、v1 の回帰（PR #20）
- [x] サンプル 5 つ（外部の相手の期待つき）、比較の記録とまとめに外部の相手の欄、版ごとのまとめ
- [x] 崩れの判定に横切りと名前の重なり。名前の置き場所の探索
- [x] メッセージイベント化（開始で受け取る、終了で送る）
- [x] テスト 89 件。Playwright で比較の欄（偽の Claude、5 サンプル）を確認
- [ ] レビュー、洋平さんの確認
- [ ] 洋平さんの実行（5 サンプル × IR 経由 × 標準 × 3 回 ＝ 15 回）と、結果の Issue #18 への記録

## 設計上の決定と理由

`docs/design/s4-external-parties.md` §7 の PR 2。

- まとめの鍵に指示文の版を入れた。v1 の記録と v2 の記録を混ぜると、外部の相手の数え方が比べられないため
- 外部の相手の期待は部分一致（どちら向きでも）。「お客様」と「顧客」のような言い換えは数え漏れになりうるので、結果を見て判断する
- 既定から XML 直接生成を外した（K-3）

## 変更した主要ファイル

`src/core/{externals,bpmnXml,layoutCheck,bench,samples,example}.ts`、`src/benchView.ts`、`index.html`、テスト、`docs/design/s4-external-parties.md`

## 未解決の課題・注意点

- 分岐から下へ向かう 2 本の線が重なる配置の癖（③以前から）。別の提案にする
- ムーの Space に写した `src/core/` とずれる（`externals.ts`、`prompt.ts`、`bpmnXml.ts`、`layoutCheck.ts`、`bench.ts`、`samples.ts`）。マージの後にまとめて知らせる
