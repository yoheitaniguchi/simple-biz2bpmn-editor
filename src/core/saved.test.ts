import { describe, expect, it } from "vitest";
import { parseSaved, SAVED_FORMAT, toSaved, type SavedResult } from "./saved";
import { EXAMPLE_IR, SAMPLE_TEXT } from "./example";

const result: SavedResult = { ir: EXAMPLE_IR, sourceText: SAMPLE_TEXT, label: "手で作った例", tier: "default", seconds: 12.5, promptVersion: "1" };

describe("保存する中身（core/saved）", () => {
  it("書いた物を JSON にして戻すと、同じ中身になる", () => {
    const saved = toSaved("入力中の文章", result, "2026-11-29T06:00:00.000Z");
    expect(parseSaved(JSON.parse(JSON.stringify(saved)))).toEqual(saved);
  });
  it("結果がなくても、入力の文章だけを戻せる", () => {
    expect(parseSaved(toSaved("文章", null, ""))).toEqual({ format: SAVED_FORMAT, sourceText: "文章", result: null, savedAt: "" });
  });
  it("形が違う・版が違う物は使わない", () => {
    expect(parseSaved(null)).toBeNull();
    expect(parseSaved("文字列")).toBeNull();
    expect(parseSaved({ sourceText: "a" })).toBeNull();
    expect(parseSaved({ format: 2, sourceText: "a" })).toBeNull();
    expect(parseSaved({ format: SAVED_FORMAT, sourceText: 1 })).toBeNull();
  });
  it("結果の IR は normalizeIr を通し、数でない所要時間は捨てる", () => {
    const back = parseSaved({ format: SAVED_FORMAT, sourceText: "a", result: { ir: { nodes: [{ id: "x", inferred: "yes" }] }, seconds: "3" } });
    expect(back?.result?.ir.nodes[0]).toMatchObject({ id: "x", kind: "", inferred: false });
    expect(back?.result?.seconds).toBeNull();
    expect(back?.result?.label).toBe("");
  });
});
