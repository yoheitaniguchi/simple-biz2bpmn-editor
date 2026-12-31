# 引き継ぎ：claude/project-thread-tjf0iw（Issue #32：各欄へ飛べるメニュー）

## 現在のステータス

- [x] 上に残るメニュー（業務の文章／BPMN 図／選択中の要素／不明点・確認事項）を追加
- [x] マージ済みの引き継ぎ文書 `claude-project-thread-barae2.md` を `archive/` へ移す
- [x] 単体テスト、Playwright での確認（幅 1280px・1000px・390px、マウスとキーボード）
- [ ] レビュー（Gemini）、計画との照合（ムー）
- [ ] 洋平さんのプレビューでの確認とマージ
- [ ] マージの後：要件資料 §7 へ反映（別の文書の PR）、Artifact の更新と claude.ai 上での確認、この文書を `archive/` へ移す

## 設計上の決定と理由

- 頁内リンク（`#…`）ではなくボタンと `scrollIntoView` で移る。Artifact の枠の中で、リンクが別の移動として扱われるおそれを避けるため
- 移った先の見出しにフォーカスも移し、枠で示す。続けて Tab を押すとその欄の中へ進める。横に並ぶ幅では画面がほとんど動かないので、どこへ移ったかの目印にもなる
- メニューは折り返さず高さを固定し、その分を `html` の `scroll-padding-top` で空ける。Tab で戻るときも、操作中の部品がメニューの下に隠れない
- `#canvas` に `isolation: isolate` を付け、図の中のロゴなどがメニューの上に重ならないようにした。ロゴ自体の表示は変えていない

## 変更した主要ファイル

`index.html`、`src/main.ts`（`jumpTo`）、`src/app/styles.css`、`src/jump.test.ts`

## 未解決の課題・注意点

- claude.ai の Artifact の中での動作は未確認。Artifact 版のビルドを手元の枠（iframe）に入れて動くことまでは確かめた。claude.ai 側が枠の高さを中身に合わせて伸ばす作りだと、メニューは上に残らない
- 図の表示切替は作っていない（必要なら別の Issue）
