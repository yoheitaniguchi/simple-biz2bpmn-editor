import { describe, expect, it } from "vitest";
import { EXAMPLE_IR } from "./example";
import type { Uncertainty } from "./ir";
import { countUncertainties, uncertaintyLabel } from "./uncertainty";

const unc = (kind: string, nodeId = "a"): Uncertainty => ({ nodeId, kind, detail: "", question: "", sourceQuote: "" });
const total = (list: Uncertainty[]): number => countUncertainties(list).reduce((sum, c) => sum + c.count, 0);

describe("確認事項のタグと件数（Issue #31）", () => {
  it("5 種類の名前を返し、それ以外は「不明」にする", () => {
    expect(["missing", "ambiguous", "inferred", "contradiction", "missing-link"].map(uncertaintyLabel)).toEqual(["記述なし", "曖昧", "推定", "矛盾", "つながりなし"]);
    // constructor は、オブジェクトを表として引いたときに誤って当たる名前
    for (const kind of ["", "other", "Missing", "constructor"]) expect(uncertaintyLabel(kind)).toBe("不明");
  });

  it("0 件の種類も決まった順で出し、「不明」は出さない", () => {
    expect(countUncertainties(EXAMPLE_IR.uncertainties)).toEqual([
      { label: "記述なし", count: 2 },
      { label: "曖昧", count: 2 },
      { label: "推定", count: 1 },
      { label: "矛盾", count: 0 },
      { label: "つながりなし", count: 0 },
    ]);
    expect(countUncertainties([]).map((c) => c.count)).toEqual([0, 0, 0, 0, 0]);
  });

  it("知らない種類は「不明」にまとめ、要素にひもづかないものも数えて、合計が全件数と一致する", () => {
    const list = [unc("other"), unc(""), unc("missing", ""), unc("contradiction", "no-such-node"), unc("missing-link")];
    expect(countUncertainties(list).at(-1)).toEqual({ label: "不明", count: 2 });
    expect(total(list)).toBe(list.length);
    expect(total(EXAMPLE_IR.uncertainties)).toBe(EXAMPLE_IR.uncertainties.length);
  });
});
