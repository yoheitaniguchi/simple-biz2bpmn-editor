# 引き継ぎ：claude/s4-external-parties（S4／V-8、Issue #12）

## 現在のステータス

- [x] IR に任意の `externals` と `contacts` を足した（`src/core/ir.ts`、`normalize.ts`）。v1 の結果の形は変わらない
- [x] 3 案の配置と XML（`src/core/externals.ts`、`src/core/bpmnXml.ts` の `ext` 引数、`layout.ts` の `spaceAbove`）
- [x] 手で作った例（`EXAMPLE_EXT_IR`）と、試行の指示文 ext-1（`docs/prompt/structuring-ext-v1.md`）
- [x] 画面の「外部の相手の表し方（S4）」（`src/externalsView.ts`）。例は Web 版でも出る。Claude で取り出すのは Artifact 版だけ
- [x] テスト 77 件（S4 で 19 件追加）。Playwright で、偽のランタイムで 3 案の描画・Claude の試行・Web 版のスマホ幅を確認
- [x] 設計と③の工数の見込み：`docs/design/s4-external-parties.md`
- [x] S3 の引き継ぎ文書を archive へ移した
- [x] Gemini のレビュー（PR #13）の指摘に対応：一覧の表示の誤り、引用なしの警告、BPMN の制約、③の迂回と名前の位置、テストの判定の補強、工数の見込みの見直し
- [x] 洋平さんの確認と決定：案③を採用（2026-11-29、要件資料 K-7 v0.13）
- [x] マージ後に main（b6979c5）からビルドし、同じ URL の Artifact を版 13 に更新した（Issue #12 に記録）

## 設計上の決定と理由

- **社内の流れは変えない。** §5 の決定（プール 1 つ、担当はレーン）を守ったまま、やり取りだけを描き足す。テストで、3 案とも社内の要素とフローが元と同じことを確かめている
- **相手の中の流れは持たない。** 原文にないことを作らないため。③は閉じたプールにした
- **主の構造化は v1 のまま。** 採る案が決まってから正式の指示文（v2）にする
- **推奨は③。** BPMN の約束を守り、向きが線で分かる。①は控え。②は約束から外れる

## 変更した主要ファイル

`src/core/{ir,normalize,layout,bpmnXml,externals,example,prompt}.ts`、`src/core/externals.test.ts`、`src/externalsView.ts`、`src/main.ts`、`index.html`、`src/app/styles.css`、`docs/prompt/{structuring-ext-v1.md,README.md}`、`docs/design/s4-external-parties.md`、`AGENTS.md`、`README.md`

## 未解決の課題・注意点

- ②で、開始イベントからの線がイベントの名前の上を通る（②は推奨しないので直していない）
- ③の配置は、相手が 4 つ以上のときや、線が込み合うときを、まだ実際の応答で確かめていない（本採用のときの作業に入れた）。込み合った例では、迂回した線の名前がシーケンスフローの名前に近づくことがある
- 開始・終了イベントのメッセージイベント化（`messageEventDefinition`）はしていない（設計文書 §2）
