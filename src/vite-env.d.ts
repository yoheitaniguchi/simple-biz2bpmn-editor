/// <reference types="vite/client" />

/** ビルドしたコミットの短い番号（vite.config.ts で埋め込む） */
declare const __COMMIT__: string;
/** ビルドの種類："artifact"（Claude Artifact 用の 1 ファイル）か "web"（GitHub Pages など） */
declare const __BUILD_TARGET__: string;
