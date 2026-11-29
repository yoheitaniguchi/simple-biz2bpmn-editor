# CLAUDE.md — Claude Code 固有ルール

@AGENTS.md

- クラウドの環境で動く前提で、ネットワークの制限や使えない GUI があることを意識する。その分、テスト（Vitest）とビルドの検証を徹底する
- Artifact への公開は `docs/artifact-publish.md` の手順で行う。公開するのは `npm run build:artifact` の出力（`dist-artifact/artifact.html`）だけ。Artifact 側で直接コードを直さない
- 既存の Artifact を更新するときは、同じ URL を指定して公開する。新しい URL を作らない
- ブラウザでの見た目の確認は、Playwright でのスクリーンショットまで。claude.ai 上での動作（Artifact の中での Claude の呼び出しなど）は、洋平さんに確かめてもらい、結果を Issue に記録する
- 計画や設計は PR の形で出す。会話の中だけで完結させない
- コンテキストの上限が近づいたら、引き継ぎ文書に設計の概要と状態を書き出す
