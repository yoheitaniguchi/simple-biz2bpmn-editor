# 引き継ぎ：claude/s3-compare-methods（S3／V-2・V-7・V-6、Issue #10）

## 現在のステータス

- [x] 架空のサンプル 3 件（`src/core/samples.ts`）と、XML 直接生成の指示文（`docs/prompt/structuring-xml-v1.md`）
- [x] XML の読み込み（`src/core/xmlImport.ts`）、崩れの判定（`src/core/layoutCheck.ts`）、物差しとまとめ（`src/core/bench.ts`）
- [x] 比較の記録の置き場所（`src/app/runlog.ts`、db と localStorage）
- [x] 画面の「方式の比較（S3）」（`src/benchView.ts`）。Artifact 版だけに出す
- [x] テスト 58 件。Playwright で、偽のランタイムで 12 回の実行・記録・再読み込み・消去・図の表示を確認
- [x] S2 の引き継ぎ文書を archive へ移した
- [x] 洋平さんの claude.ai での実行（36 回、版 9）。利用枠 36% → 39%（V-6）
- [x] 結果の表と所見を Issue #10 に書いた。推奨は IR 経由の継続（品質は同等、XML 直接は不明点・推定を運べず、引用なしが出た）。bpmn-moddle の明記は洋平さんが承認（2026-11-29）
- [ ] マージ後に main からビルドし、同じ URL の Artifact を更新する

## 設計上の決定と理由

設計は `docs/design/s3-compare-methods.md`。要点：

- **XML 直接も IR に直して測る。** 検証と崩れの判定を同じ物差しにするため
- **XML の読み込みは bpmn-moddle。** bpmn-js が中で使っている部品で、パッケージは増えない。package.json に版を固定して明記した（K-13 の承認をお願いする）
- **座標つきは任意にした。** 利用枠を食うため、既定は IR 経由と XML 直接（座標なし）の 2 方式
- **応答の全文を記録に残す。** あとで見直し、物差しを変えても測り直せるようにするため（記録の行から図を出すときは、保存した応答から測り直している）

## 変更した主要ファイル

`src/core/{samples,xmlImport,layoutCheck,bench,prompt}.ts`、`src/app/{runlog,env,storage-db,storage-local}.ts`、`src/benchView.ts`、`src/main.ts`、`index.html`、`src/app/styles.css`、`docs/prompt/*`、`docs/design/s3-compare-methods.md`、`package.json`

## 未解決の課題・注意点

- 利用枠の残りはアプリから読めない。V-6 は洋平さんの目視の記録になる
- `[hidden]` が `.panel` の `display: flex` に負けていたので、styles.css の先頭で `display: none !important` にした
- S1 のレビューから回した課題（ラベルの重なり、レーン ID の衝突など）は、S3 では扱っていない（`docs/handovers/archive/claude-s1-artifact-publish.md`）
- PR #11 のレビュー（Gemini、2026-11-29）で直したもの：XML の指示文で「説明」と根拠の引用（documentation）がぶつかりうる書き方を直した（まだ本番の実行前なので、版は xml-1 のまま）。座標つきでレーンの座標が無いときを「座標なし」に数える。Markdown の「答えたモデル」を日本語に。記録の図を出すときに打ちかけの保存を止める。図を描けなかったときに前の図を消す
