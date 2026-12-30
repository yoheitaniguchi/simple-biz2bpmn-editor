import { describe, expect, it } from "vitest";
import { nextZoom, ZOOM_MAX, ZOOM_MIN, ZOOM_STEP, zoomText, type ZoomDirection } from "./zoom";

/** 止まるまで押し続けたときの表示 */
function press(from: number, direction: ZoomDirection): string[] {
  const seen: string[] = [];
  for (let z = nextZoom(from, direction); z !== null; z = nextZoom(z, direction)) seen.push(zoomText(z));
  return seen;
}

describe("図の拡大・縮小の倍率（Issue #30）", () => {
  it("100% の次は 135% か 74%", () => {
    expect(zoomText(nextZoom(1, "in")!)).toBe("135%");
    expect(zoomText(nextZoom(1, "out")!)).toBe("74%");
  });

  it("「全体を表示」の半端な倍率からでも、1 回で約 1.35 倍変わる", () => {
    for (const z of [0.31, 0.62, 0.87]) {
      expect(nextZoom(z, "in")! / z).toBeCloseTo(ZOOM_STEP);
      expect(z / nextZoom(z, "out")!).toBeCloseTo(ZOOM_STEP);
    }
  });

  it("20% と 400% で止まる", () => {
    expect(press(1, "in")).toEqual(["135%", "182%", "246%", "331%", "400%"]);
    expect(press(1, "out")).toEqual(["74%", "55%", "41%", "30%", "22%", "20%"]);
    expect(nextZoom(ZOOM_MAX, "in")).toBeNull();
    expect(nextZoom(ZOOM_MIN, "out")).toBeNull();
  });

  it("下限より小さい倍率では、縮小で図が大きくならず、拡大はできる", () => {
    expect(nextZoom(0.12, "out")).toBeNull();
    expect(nextZoom(0.12, "in")).toBeCloseTo(0.12 * ZOOM_STEP);
  });
});
