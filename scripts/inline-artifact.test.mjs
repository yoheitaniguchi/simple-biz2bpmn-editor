import { describe, expect, it } from "vitest";
import { escapeScript, toArtifactHtml } from "./inline-artifact-lib.mjs";

const index = `<!doctype html><html><head><title>業務文章 BPMN 試作</title><meta name="claude:viewport-fit-sides" content="cover" />
<script type="module" crossorigin src="./assets/index.js"></script><link rel="stylesheet" href="./assets/index.css"></head>
<body><header>見出し</header><div id="canvas"></div></body></html>`;

describe("toArtifactHtml", () => {
  it("タイトル・CSS・本文・JS の順に 1 つにまとめ、外部ファイルの読み込みを残さない", () => {
    const out = toArtifactHtml(index, ["console.log(1)"], ["body{color:red}"]);
    expect(out.startsWith("<title>業務文章 BPMN 試作</title>")).toBe(true);
    expect(out).toContain('<meta name="claude:viewport-fit-sides" content="cover" />');
    expect(out.indexOf("<style>")).toBeLessThan(out.indexOf("<header>"));
    expect(out.indexOf("<header>")).toBeLessThan(out.indexOf('<script type="module">'));
    expect(out).not.toMatch(/src=|<link/);
    expect(out).not.toMatch(/<html|<head[\s>]|<body|<!doctype/i);
  });
  it("JS の中の </script を閉じタグにならない形にする", () => {
    expect(escapeScript('const s = "</script>";')).toBe('const s = "<\\/script>";');
  });
  it("JS に <!-- と <script の両方があれば止める（片方だけなら通す）", () => {
    expect(() => escapeScript('a = "<!--"; b = "<script>"')).toThrow();
    expect(escapeScript('a = "<!--"')).toBe('a = "<!--"');
  });
});
