import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");

describe("各欄へ飛ぶメニュー（Issue #32）", () => {
  const items = [...html.matchAll(/<button data-jump="([^"]+)">([^<]+)<\/button>/g)].map((m) => ({ id: m[1], label: m[2] }));

  it("行き先は 4 つで、この順に並ぶ", () => {
    expect(items.map((i) => i.label)).toEqual(["業務の文章", "BPMN 図", "選択中の要素", "不明点・確認事項"]);
  });

  it("名前は行き先の見出しと同じで、見出しはフォーカスを受け取れる", () => {
    for (const { id, label } of items) expect(html).toContain(`<h2 id="${id}" tabindex="-1">${label}</h2>`);
  });
});
