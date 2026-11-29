/// <reference types="vite/client" />

/** ビルドしたコミットの短い番号（vite.config.ts で埋め込む） */
declare const __COMMIT__: string;
/** ビルドの種類："artifact"（Claude Artifact 用の 1 ファイル）か "web"（GitHub Pages など） */
declare const __BUILD_TARGET__: string;

// bpmn-moddle（bpmn-js が使っている XML の読み書きの部品）。使う所だけの型。S3 で XML 直接生成の結果を読むのに使う
declare module "bpmn-moddle" {
  export class BpmnModdle {
    fromXML(xml: string): Promise<unknown>;
  }
}
