# Artifact への公開の手順（V-1）

リポジトリのソースから Artifact 版をビルドし、既存の Claude Artifact を**同じ URL のまま**更新する手順です。Issue #2（S1）で作りました。

## 前提

- 公開先：Artifact「業務文章 BPMN 試作」。URL は公開リポジトリには書かない（K-10：利用は発注者本人のみ）。発注者と Claude のプロジェクトの記録で管理する
- Artifact の共有設定は、発注者が Artifact の共有メニューで決める。K-10 のとおり、本人だけが開ける設定にしておく
- 公開できるのは、Artifact の公開機能を持つ **Claude のセッション**（Claude Code のクラウドのセッション、または手元の Claude Code）です。GitHub Actions など Claude 以外から公開する手段があるかは不明です（Issue #1 の K-2 の 5）
- Node.js 22

## 手順

1. 公開したいコミットを取り出す。原則は **main のマージ済みのコミット**。PR の確認のために PR のブランチから公開するときは、PR にそう書く

   ```sh
   git clone https://github.com/yoheitaniguchi/simple-biz2bpmn-editor.git
   cd simple-biz2bpmn-editor
   git checkout <コミット>
   ```

2. 依存を入れて、Artifact 版をビルドする

   ```sh
   npm ci
   npm run build:artifact
   ```

   `dist-artifact/artifact.html`（1 ファイル。JS と CSS と bpmn-js を同梱）ができる。作業中の変更が残っていると、画面の版の表示に「+未コミットの変更」と付く。公開するのは、これが付いていないものだけにする

3. Claude に、次の内容で公開を頼む
   - 公開するファイル：`dist-artifact/artifact.html`
   - 公開先の URL：上の「前提」の URL（**新しい URL を作らない**）
   - 宣言する機能：`sample`（ページから Claude を呼ぶ）、`downloads`（BPMN の保存）、`db` と `user`（入力と結果の保存。S2 から）。一度宣言すれば、次からの公開では引き継がれる。宣言を変えるときは、全部をまとめて書き直す（書かなかった機能は外れる）

4. 公開した Artifact を開き、確かめる
   - 図の下の「版 xxxxxxx（artifact）・指示文 vN」のコミット番号が、手順 1 のコミットと一致する
   - 「例の結果を表示」で図が出る
   - 「構造化する」で Claude の呼び出しから図の描画まで通る（claude.ai でだけ確かめられる）
   - 図の下の「保存先」が Artifact の保存領域になっていて、再読み込みしても入力と結果が残る

5. 公開したコミットと日時を、作業の Issue に記録する

## CI の成果物から公開するとき

CI の build ジョブは、PR ごとに `artifact-html`（`artifact.html`）を成果物として 7 日間残す。手元でビルドしない場合は、これをダウンロードして手順 3 から行う。PR のビルドでも、画面のコミット番号は PR の先頭のコミットになる。

## 戻し方

前の版に戻すときは、戻したいコミットで手順 1〜4 をやり直す。Artifact 側の版の履歴もあるが、**リポジトリを正とする**ため、コミットからビルドし直す方法を基本にする。

## Artifact 側で直したくなったら

Artifact 側では直さない。リポジトリで直し、PR を通してから公開し直す（AGENTS.md 1 章）。
