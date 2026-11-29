// inline-artifact.mjs の中身（テストできるように分けている）。

/** <script> の中に埋め込むときに、途中でタグが閉じないようにする */
export function escapeScript(js) {
  // "<!--" のあとに "<script" が続くと、HTML の解析で script が正しく閉じなくなる（HTML 仕様の script data の扱い）。
  // 両方を含む JS は、置き換えると JS の意味が変わりうるので止める（bpmn-js は "<!--" を含むが "<script" は含まない）
  if (js.includes("<!--") && /<script/i.test(js)) throw new Error("JS に <!-- と <script の両方が含まれています");
  return js.replace(/<\/script/gi, "<\\/script");
}

/** <style> の中に埋め込むときに、途中でタグが閉じないようにする */
export function escapeStyle(css) {
  return css.replace(/<\/style/gi, "<\\/style");
}

/**
 * Vite が書き出した index.html と、JS・CSS の中身から、Artifact に公開する HTML の中身を作る。
 * <title> と <meta name="claude:..."> を先頭に、続けて CSS、<body> の中身、JS の順に並べる。
 */
export function toArtifactHtml(indexHtml, jsList, cssList) {
  const title = indexHtml.match(/<title>[\s\S]*?<\/title>/)?.[0] ?? "<title>業務文章 BPMN 試作</title>";
  const metas = indexHtml.match(/<meta name="claude:[^>]*>/g) ?? [];
  const bodyMatch = indexHtml.match(/<body[^>]*>([\s\S]*)<\/body>/);
  if (!bodyMatch) throw new Error("index.html に <body> がありません");
  // Vite が差し込んだ外部ファイルの読み込みタグは取り除く（中身を下で埋め込むため）
  const body = bodyMatch[1].replace(/<script[^>]*src="[^"]*"[^>]*><\/script>/g, "").trim();
  if (/<script[^>]*src=|<link[^>]*rel="stylesheet"/.test(body)) throw new Error("外部ファイルの読み込みが残っています");
  const parts = [title, ...metas];
  for (const css of cssList) parts.push(`<style>\n${escapeStyle(css)}\n</style>`);
  parts.push(body);
  for (const js of jsList) parts.push(`<script type="module">\n${escapeScript(js)}\n</script>`);
  return parts.join("\n") + "\n";
}
