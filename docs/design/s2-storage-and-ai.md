# S2 の設計：保存先と AI の呼び出し口の差し替え口（V-3・V-4・V-5 の Claude 側）

Issue #1 の計画（S2）と要件資料 v0.9 の V-3・V-4・V-5 に対応する。

## 目的と完了条件

同じソースから、Artifact 版と Web 版（GitHub Pages）の 2 つをビルドし、両方の版で次を満たす。

1. 図が描ける
2. 再読み込み後も入力と結果が残る
3. Artifact 版は、別の端末から開いても残る

## 形

```
src/core/      環境に依存しない部分（IR、検証、配置、XML、指示文、保存する中身の形 saved.ts）
src/app/env.ts ビルドの種類（__BUILD_TARGET__）で差し替え口を選ぶ
  ├ AI の呼び出し口（ai.ts の Structurer）
  │   artifact：方式 B（sample で Claude を呼ぶ）
  │   web     ：なし（方式 A＝依頼文のコピーと JSON の貼り付けだけ）
  └ 保存先（storage.ts の StateStore）
      artifact：db（storage-db.ts）
      web     ：localStorage（storage-local.ts）
```

画面（`src/main.ts`）は `Structurer` と `StateStore` の形だけを使い、どの環境かを知らない。S5（Muse の環境）は、この 2 つの実装を足す形で入れる想定。

## 保存する中身（`src/core/saved.ts`）

| 項目 | 中身 |
|---|---|
| `format` | 形の版（今は 1）。違う版は読まずに例から始める |
| `sourceText` | 入力欄の文章 |
| `result` | 最後に表示した結果：IR、その結果を作ったときの文章、出どころ（例・方式 B・方式 A）、モデルの区分、所要時間、指示文の版 |
| `savedAt` | 保存した日時 |

- 読み込むときも、AI の出力と同じ `normalizeIr` を通し、検証し直してから描く（保存した物も信用しない）
- 結果は IR で保存し、図（XML）は毎回作り直す。変換は決定的なので、同じ IR からは同じ図になる（要件資料 §1.6 の「再生成は明示操作」）

## 保存先ごとの決定

| | Artifact 版（db） | Web 版（localStorage） |
|---|---|---|
| 場所 | `data/users/<本人の id>/biz2bpmn-state` の 1 件の文書 | キー `simple-biz2bpmn-editor:v1:state` |
| 読める人 | 本人だけ（db の決まりで、所有者を含め他の人は読めない。K-10） | そのブラウザだけ |
| 端末をまたぐか | またぐ（サーバー側に残る） | またがない |
| 使えないとき | 保存せずに動く（画面に理由を出す） | 同じ |

- 宣言する機能：`sample`、`downloads`、`db`、`user`（`user` は本人の id を得るため）
- 書くとき：結果を表示したとき、入力欄の文章を打ち終えて 0.8 秒たったとき。db の「同じ文書への書き込みは 1 つずつ」に合わせ、書いている間に来た依頼は最後の 1 件だけを次に書く（`serialWriter`）
- localStorage は ESLint で禁じたまま、`src/app/storage-local.ts` でだけ許す

## 確かめ方

- テスト：保存する中身の往復と検証、各保存先（偽物の db と localStorage）、書き込みの絞り込み
- Playwright：Web 版は再読み込みで残ること。Artifact 版は偽のランタイムで、別のブラウザ文脈（＝別の端末の代わり）から残ること
- claude.ai での確認（洋平さん）：Artifact 版を開いて構造化 → 再読み込み → 別の端末（スマートフォンなど）で開いて残っていること

## やらないこと（S2 の範囲外）

- JSON・Markdown の書き出しと読み込み（FR-10 の残り）
- 複数の結果の履歴（今は最後の 1 件だけ）
