# 引き継ぎ：claude/s2-storage-and-ai-ports（S2／V-3・V-4・V-5、Issue #8）

## 現在のステータス

- [x] 保存する中身の形と検証（`src/core/saved.ts`）
- [x] 差し替え口：AI の呼び出し口（`src/app/ai.ts`）、保存先（`src/app/storage.ts`、`storage-db.ts`、`storage-local.ts`）、選ぶ所（`src/app/env.ts`）
- [x] 画面：起動時に保存してある物を読み、結果の表示時と入力の打ち終わりに保存する。保存先と最後に保存した時刻を図の下に出す。Web 版は「構造化する」を隠し、方式 A を開いておく
- [x] テスト 40 件。Playwright で、Web 版の再読み込み、Artifact 版（偽のランタイム）の別の端末からの読み込みを確認
- [x] S1 の引き継ぎ文書を archive へ移した
- [x] claude.ai での確認（洋平さん、2026-11-29 版 6）：図が描ける、再読み込みで残る、別の端末から開いても残る
- [ ] マージ後に main からビルドし、同じ URL の Artifact を更新して Issue #8 に記録する

## 設計上の決定と理由

設計は `docs/design/s2-storage-and-ai.md`。要点：

- **差し替え口はビルドの種類で選ぶ。** `__BUILD_TARGET__` は定数なので、Web 版の bundle にも db の処理は入るが動かない。分けるほどの大きさではない
- **Artifact 版の保存先は `data/users/<id>/` の下。** db の決まりで本人だけが読める（K-10）。そのため `user` の機能も宣言する
- **保存するのは IR。** 図は毎回作り直す（変換は決定的）
- **保存した物も `normalizeIr` を通す。** 形が違う・版が違うときは使わずに例から始める

## 変更した主要ファイル

`src/core/saved.ts`、`src/app/{ai,env,storage,storage-db,storage-local}.ts`、`src/main.ts`、`index.html`、`eslint.config.js`、`docs/design/s2-storage-and-ai.md`、`docs/artifact-publish.md`、`AGENTS.md`、`README.md`

## 未解決の課題・注意点

- 公開のときは、宣言する機能を `sample`、`downloads`、`db`、`user` の 4 つまとめて渡す（書かなかった機能は外れる）
- S1 のレビューで S2・S3 に回した指摘は `docs/handovers/archive/claude-s1-artifact-publish.md` にある。S2 では扱っていない
- db が使えないとき（claude.ai の外で開いたなど）は保存せずに動く
- PR #9 のレビュー（Gemini、2026-11-29）で直したもの：保存できない環境で「保存しました」と出ていた。文章を書き換えて再読み込みすると「根拠を見る」が開き、書きかけの文章が見えなかった。sample の呼び出し口のテストを足した
- 同じレビューで、後に回したもの：`createEnvironment` の分岐のテスト、ファイルの保存（downloads）とエラーの変換も差し替え口へ寄せること（FR-10 の書き出し・S5 のときに）
