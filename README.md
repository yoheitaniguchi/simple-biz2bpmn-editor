# simple-biz2bpmn-editor

業務要件の文章から、BPMN の業務フロー図と「不明点・確認事項」の一覧を作る PoC です。今は技術検証の段階です（要件資料 §2.4）。

- 文章の構造化は Claude が行い、アプリは結果を検証して図にします。**生成される図は叩き台です。** 業務担当者の確認を経る前のものを、正式な業務フローとして扱わないでください（要件資料 §12.1）
- 名前に "editor" と付いていますが、図を画面上で編集する機能はありません。直したいときは文章を直して作り直します（要件資料 §2.2）
- 入力例とテストには、架空の業務文章だけを使っています

## 動かし方

| 目的 | コマンド | 備考 |
|---|---|---|
| 開発用のサーバー | `npm run dev` | Web 版として動きます。Claude は呼べません。「例の結果を表示」と方式 A（JSON の貼り付け）で確かめます。保存先は localStorage |
| Web 版のビルド | `npm run build` | `dist/` に出力。PR プレビュー（GitHub Pages）で使います。方式 A だけ、保存先は localStorage |
| Artifact 版のビルド | `npm run build:artifact` | `dist-artifact/artifact.html`（1 ファイル）に出力。方式 B、保存先は Artifact の db。公開の手順は `docs/artifact-publish.md` |
| 検証 | `npm run lint && npm run typecheck && npm test` | |

## 文書

- 要件資料：`docs/要件定義-BPMN化アプリ_要件資料.md`
- Artifact への公開の手順：`docs/artifact-publish.md`
- 構造化の指示文：`docs/prompt/`
- 設計：`docs/design/`（S2：保存と AI の差し替え口、S3：方式の比較、S4：外部の相手の表し方）
- AI 向けのルール：`AGENTS.md`、`CLAUDE.md`

## ライセンスについての注意

図の表示に [bpmn-js](https://github.com/bpmn-io/bpmn-js) を使っています。bpmn.io のライセンスにより、図に表示される bpmn.io のロゴを消したり隠したりしてはいけません。
