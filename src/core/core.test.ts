import { describe, expect, it } from "vitest";
import { EXAMPLE_IR, SAMPLE_TEXT } from "./example";
import { extractJson } from "./extractJson";
import { normalizeIr } from "./normalize";
import { quoteExists, validate } from "./validate";
import { layout } from "./layout";
import { escapeXml, toBpmnXml } from "./bpmnXml";
import { buildPrompt, PROMPT_VERSION } from "./prompt";
import type { BusinessFlowIR } from "./ir";

const clone = (): BusinessFlowIR => structuredClone(EXAMPLE_IR);

describe("extractJson", () => {
  it("そのままの JSON を読む", () => {
    expect(extractJson('{"a":1}')).toEqual({ a: 1 });
  });
  it("コードブロックの中を読む", () => {
    expect(extractJson('結果です\n```json\n{"a":2}\n```\n以上')).toEqual({ a: 2 });
  });
  it("前後に文があっても、最初の { から最後の } を読む", () => {
    expect(extractJson('はい。{"a":3} です')).toEqual({ a: 3 });
  });
  it("JSON がなければ例外", () => {
    expect(() => extractJson("JSON はありません")).toThrow();
  });
});

describe("normalizeIr", () => {
  it("欠けた項目を空で埋め、inferred は true のときだけ true にする", () => {
    const ir = normalizeIr({ nodes: [{ id: "a", kind: "task", inferred: "yes" }], flows: [{ from: "a" }], extra: 1 });
    expect(ir.title).toBe("業務フロー");
    expect(ir.actors).toEqual([]);
    expect(ir.nodes[0]).toEqual({ id: "a", kind: "task", name: "", actorId: "", description: "", condition: "", sourceQuote: "", inferred: false });
    expect(ir.flows[0]).toEqual({ id: "", from: "a", to: "", label: "" });
  });
  it("オブジェクトでない入力でも空の IR を返す", () => {
    expect(normalizeIr(null).nodes).toEqual([]);
    expect(normalizeIr([1, 2]).nodes).toEqual([]);
  });
});

describe("validate", () => {
  it("手で作った例（正解サンプル）はエラーも警告もない", () => {
    const r = validate(EXAMPLE_IR, SAMPLE_TEXT);
    expect(r.errors).toEqual([]);
    expect(r.warnings).toEqual([]);
  });
  it("原文にない引用は警告にし、そのノードに印を付ける（創作の検出。V-7）", () => {
    const ir = clone();
    ir.nodes[3].sourceQuote = "倉庫担当へ至急の出荷指示を出す";
    const r = validate(ir, SAMPLE_TEXT);
    expect(r.errors).toEqual([]);
    expect(r.issueNodes.has(ir.nodes[3].id)).toBe(true);
    expect(r.warnings.some((w) => w.includes("原文に見つかりません"))).toBe(true);
  });
  it("引用の照合では空白と改行を無視する", () => {
    expect(quoteExists("営業担当が\n注文内容を 確認する", SAMPLE_TEXT)).toBe(true);
    expect(quoteExists("", SAMPLE_TEXT)).toBe(false);
  });
  it("参照切れのフローはエラー", () => {
    const ir = clone();
    ir.flows.push({ id: "fx", from: "pack", to: "nowhere", label: "" });
    expect(validate(ir, SAMPLE_TEXT).errors.some((e) => e.includes("fx"))).toBe(true);
  });
  it("開始イベントが 2 つならエラー", () => {
    const ir = clone();
    ir.nodes.push({ ...ir.nodes[0], id: "start2" });
    expect(validate(ir, SAMPLE_TEXT).errors.some((e) => e.includes("開始イベント"))).toBe(true);
  });
  it("id の重複はエラー", () => {
    const ir = clone();
    ir.nodes.push({ ...ir.nodes[1] });
    expect(validate(ir, SAMPLE_TEXT).errors.some((e) => e.includes("重複"))).toBe(true);
  });
  it("扱えない種類のノードはエラー", () => {
    const ir = clone();
    ir.nodes[1].kind = "parallelGateway";
    expect(validate(ir, SAMPLE_TEXT).errors.some((e) => e.includes("parallelGateway"))).toBe(true);
  });
  it("終了へたどり着けないノードは警告", () => {
    const ir = clone();
    ir.flows = ir.flows.filter((f) => f.id !== "f10");
    const r = validate(ir, SAMPLE_TEXT);
    expect(r.warnings.some((w) => w.includes("行き止まり"))).toBe(true);
    expect(r.warnings.some((w) => w.includes("終了イベントへたどり着けません"))).toBe(true);
  });
  it("推定のノードに理由がなければ警告", () => {
    const ir = clone();
    ir.uncertainties = ir.uncertainties.filter((u) => u.nodeId !== "wait");
    expect(validate(ir, SAMPLE_TEXT).warnings.some((w) => w.includes("推定のノード"))).toBe(true);
  });
  it("推定のノードの不明点が kind: inferred でなければ警告（要件資料 §5.2）", () => {
    const ir = clone();
    ir.uncertainties = ir.uncertainties.map((u) => (u.nodeId === "wait" ? { ...u, kind: "ambiguous" } : u));
    expect(validate(ir, SAMPLE_TEXT).warnings.some((w) => w.includes("推定のノード"))).toBe(true);
  });
  it("例の結果では、推定のノードの警告が出ない", () => {
    expect(validate(clone(), SAMPLE_TEXT).warnings.some((w) => w.includes("推定のノード"))).toBe(false);
  });
});

describe("layout", () => {
  it("差し戻しのフローを戻りの線として見つける", () => {
    const ir = clone();
    ir.flows.push({ id: "back", from: "pack", to: "check-order", label: "差し戻し" });
    const lay = layout(ir);
    expect(lay.backEdges.has("back")).toBe(true);
    expect(lay.backEdges.size).toBe(1);
  });
  it("担当ごとにレーンを作り、担当のない終了イベントは前の要素のレーンに置く", () => {
    const lay = layout(EXAMPLE_IR);
    expect(lay.lanes.map((l) => l.id)).toEqual(["sales", "warehouse"]);
    expect(lay.lane.get("end")).toBe("sales");
    expect(lay.lane.get("pack")).toBe("warehouse");
  });
  it("担当が決まらないタスクがあれば「担当未定」のレーンを足す", () => {
    const ir = clone();
    ir.nodes[4].actorId = "";
    const lay = layout(ir);
    expect(lay.lanes.at(-1)?.name).toBe("担当未定");
  });
});

describe("toBpmnXml", () => {
  it("同じ IR からは同じ XML になる（決定的変換）", () => {
    const a = toBpmnXml(EXAMPLE_IR, layout(EXAMPLE_IR)).xml;
    const b = toBpmnXml(clone(), layout(clone())).xml;
    expect(a).toBe(b);
  });
  it("プール 1 つ、レーン、要素、フロー、座標を含む", () => {
    const { xml } = toBpmnXml(EXAMPLE_IR, layout(EXAMPLE_IR));
    expect(xml.match(/<bpmn:participant /g)).toHaveLength(1);
    expect(xml.match(/<bpmn:lane /g)).toHaveLength(2);
    expect(xml.match(/<bpmn:exclusiveGateway /g)).toHaveLength(1);
    expect(xml.match(/<bpmn:sequenceFlow /g)).toHaveLength(EXAMPLE_IR.flows.length);
    expect(xml.match(/<bpmndi:BPMNEdge /g)).toHaveLength(EXAMPLE_IR.flows.length);
    expect(xml).toContain('name="在庫あり"');
  });
  it("名前に含まれる記号をエスケープし、id は XML で使える形にする", () => {
    const ir = clone();
    ir.nodes[1].name = '<確認> & "注文"';
    ir.nodes[1].id = "確認 1";
    ir.flows.forEach((f) => {
      if (f.from === "check-order") f.from = "確認 1";
      if (f.to === "check-order") f.to = "確認 1";
    });
    ir.uncertainties.forEach((u) => {
      if (u.nodeId === "check-order") u.nodeId = "確認 1";
    });
    const { xml, ids } = toBpmnXml(ir, layout(ir));
    expect(xml).toContain(escapeXml('<確認> & "注文"'));
    expect(ids.get("n:確認 1")).toMatch(/^Node_[A-Za-z0-9_-]+$/);
  });
});

describe("buildPrompt", () => {
  it("指示文（docs/prompt/）に原文を 1 か所だけ差し込む", () => {
    const p = buildPrompt("原文テスト $& $1");
    expect(p).toContain("原文テスト $& $1");
    expect(p).not.toContain("{{SOURCE_TEXT}}");
    expect(p).toContain("sourceQuote");
    expect(PROMPT_VERSION).toBe("1");
  });
});
