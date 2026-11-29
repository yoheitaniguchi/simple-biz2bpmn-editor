// Artifact 用のビルド結果（dist-artifact/）を、1 つの HTML にまとめる。
// - JS と CSS をページの中に埋め込む（Artifact は外部のファイルを読みにくいため。Issue #1 の K-2 の 2）
// - Artifact は公開のときに <!doctype>・<html>・<head>・<body> を自分で付けるので、ここでは中身だけを書き出す
// 出力：dist-artifact/artifact.html
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { toArtifactHtml } from "./inline-artifact-lib.mjs";

const dir = "dist-artifact";
const html = readFileSync(join(dir, "index.html"), "utf8");
const assets = join(dir, "assets");
const files = readdirSync(assets);
const read = (ext) => files.filter((f) => f.endsWith(ext)).map((f) => readFileSync(join(assets, f), "utf8"));
const out = toArtifactHtml(html, read(".js"), read(".css"));
writeFileSync(join(dir, "artifact.html"), out);
console.log(`dist-artifact/artifact.html を書き出しました（${(Buffer.byteLength(out) / 1024).toFixed(0)} KB）`);
