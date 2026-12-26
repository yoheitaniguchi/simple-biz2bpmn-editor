import { describe, expect, it } from "vitest";
import { extractXml, xmlToIr } from "./xmlImport";
import { checkDiagram, layoutToDiagram } from "./layoutCheck";
import { evaluate, externalsMatch, isRunRecord, structureOf, summarize, toMarkdown, type RunRecord } from "./bench";
import { layout } from "./layout";
import { buildPrompt, promptVersionOf } from "./prompt";
import { BENCH_SAMPLES } from "./samples";
import { EXAMPLE_IR, EXT4_IR, SAMPLE_TEXT } from "./example";

const NS = 'xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI"';
const LOOP = BENCH_SAMPLES.find((s) => s.id === "loop")!;

/** 差し戻しのある、Claude が書いたような XML（座標なし） */
const xmlNoDi = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions ${NS} id="d1">
  <bpmn:process id="p1" name="経費の精算">
    <bpmn:laneSet id="ls"><bpmn:lane id="staff" name="社員"><bpmn:flowNodeRef>s</bpmn:flowNodeRef><bpmn:flowNodeRef>submit</bpmn:flowNodeRef><bpmn:flowNodeRef>fix</bpmn:flowNodeRef></bpmn:lane>
      <bpmn:lane id="acct" name="経理担当"><bpmn:flowNodeRef>check</bpmn:flowNodeRef><bpmn:flowNodeRef>gw</bpmn:flowNodeRef><bpmn:flowNodeRef>pay</bpmn:flowNodeRef><bpmn:flowNodeRef>e</bpmn:flowNodeRef></bpmn:lane></bpmn:laneSet>
    <bpmn:startEvent id="s" />
    <bpmn:userTask id="submit" name="精算書を提出する"><bpmn:documentation>社員が経費の精算書を提出する</bpmn:documentation></bpmn:userTask>
    <bpmn:task id="check" name="確認する"><bpmn:documentation>経理担当が領収書と金額を確認する</bpmn:documentation></bpmn:task>
    <bpmn:exclusiveGateway id="gw" name="不備は？"><bpmn:documentation>不備がある場合</bpmn:documentation></bpmn:exclusiveGateway>
    <bpmn:task id="fix" name="修正して再提出する"><bpmn:documentation>社員が修正して再提出する</bpmn:documentation></bpmn:task>
    <bpmn:task id="pay" name="支払う"><bpmn:documentation>経理担当が支払いの手続きをして</bpmn:documentation></bpmn:task>
    <bpmn:endEvent id="e" />
    <bpmn:sequenceFlow id="f1" sourceRef="s" targetRef="submit" />
    <bpmn:sequenceFlow id="f2" sourceRef="submit" targetRef="check" />
    <bpmn:sequenceFlow id="f3" sourceRef="check" targetRef="gw" />
    <bpmn:sequenceFlow id="f4" name="不備あり" sourceRef="gw" targetRef="fix" />
    <bpmn:sequenceFlow id="f5" sourceRef="fix" targetRef="check" />
    <bpmn:sequenceFlow id="f6" name="不備なし" sourceRef="gw" targetRef="pay" />
    <bpmn:sequenceFlow id="f7" sourceRef="pay" targetRef="e" />
  </bpmn:process>
</bpmn:definitions>`;

/** 座標つき。check と pay を重ね、pay は担当（経理）のレーンの外に置く。f7 の線は書かない */
const withDi = (body: string): string =>
  xmlNoDi.replace(
    "</bpmn:definitions>",
    `<bpmndi:BPMNDiagram id="dg"><bpmndi:BPMNPlane id="pl" bpmnElement="p1">${body}</bpmndi:BPMNPlane></bpmndi:BPMNDiagram></bpmn:definitions>`,
  );
const shape = (id: string, x: number, y: number, w = 100, h = 80): string =>
  `<bpmndi:BPMNShape id="${id}_di" bpmnElement="${id}"><dc:Bounds x="${x}" y="${y}" width="${w}" height="${h}" /></bpmndi:BPMNShape>`;
const edge = (id: string): string => `<bpmndi:BPMNEdge id="${id}_di" bpmnElement="${id}"><di:waypoint x="0" y="0" /><di:waypoint x="10" y="0" /></bpmndi:BPMNEdge>`;
const xmlDi = withDi(
  [
    shape("staff", 0, 0, 1000, 200),
    shape("acct", 0, 200, 1000, 200),
    shape("s", 20, 50, 36, 36),
    shape("submit", 100, 50),
    shape("fix", 300, 50),
    shape("check", 100, 250),
    shape("gw", 250, 260, 50, 50),
    shape("pay", 120, 260),
    shape("e", 600, 250, 36, 36),
    ...["f1", "f2", "f3", "f4", "f5", "f6"].map(edge),
  ].join(""),
);

describe("XML 直接生成の読み込み（core/xmlImport）", () => {
  it("応答から XML の部分だけを取り出す（コードブロックや前置きがあっても）", () => {
    expect(extractXml("はい。\n```xml\n" + xmlNoDi + "\n```\n以上")).toBe(xmlNoDi);
    expect(extractXml('<bpmn:definitions id="x"></bpmn:definitions>')).toBe('<bpmn:definitions id="x"></bpmn:definitions>');
    expect(() => extractXml("JSON です {}")).toThrow("見つかりません");
    expect(() => extractXml(xmlNoDi.slice(0, 300))).toThrow("途中で切れて");
  });
  it("レーンを担当に、documentation を根拠の引用に、userTask をタスクに直す", async () => {
    const { ir, di } = await xmlToIr(xmlNoDi);
    expect(di).toBeNull();
    expect(ir.title).toBe("経費の精算");
    expect(ir.actors).toEqual([{ id: "staff", name: "社員" }, { id: "acct", name: "経理担当" }]);
    expect(ir.nodes.find((n) => n.id === "submit")).toMatchObject({ kind: "task", actorId: "staff", sourceQuote: "社員が経費の精算書を提出する" });
    expect(ir.nodes.find((n) => n.id === "gw")?.kind).toBe("xorGateway");
    expect(ir.flows.find((f) => f.id === "f4")).toEqual({ id: "f4", from: "gw", to: "fix", label: "不備あり" });
    expect(ir.uncertainties).toEqual([]);
  });
  it("存在しない id を指すフローも id を残す（検証で参照切れとして出す）", async () => {
    const { ir, warnings } = await xmlToIr(xmlNoDi.replace('targetRef="e"', 'targetRef="nowhere"'));
    expect(ir.flows.find((f) => f.id === "f7")?.to).toBe("nowhere");
    expect(warnings.some((w) => w.includes("nowhere"))).toBe(true);
  });
  it("対応していない種類は種類名のまま残す", async () => {
    const { ir } = await xmlToIr(xmlNoDi.replace('<bpmn:exclusiveGateway id="gw" name="不備は？">', '<bpmn:parallelGateway id="gw" name="不備は？">').replace("</bpmn:exclusiveGateway>", "</bpmn:parallelGateway>"));
    expect(ir.nodes.find((n) => n.id === "gw")?.kind).toBe("bpmn:ParallelGateway");
  });
  it("XML として読めない・プロセスが無いときは理由つきで失敗する", async () => {
    await expect(xmlToIr("<bpmn:definitions")).rejects.toThrow("読めません");
    await expect(xmlToIr(`<bpmn:definitions ${NS} id="d"></bpmn:definitions>`)).rejects.toThrow("プロセス");
  });
});

describe("図の崩れの判定（core/layoutCheck）", () => {
  it("Claude の座標：重なり・レーンからのはみ出し・座標なしを数える", async () => {
    const { ir, di } = await xmlToIr(xmlDi);
    expect(di?.lanes.size).toBe(2);
    // check と pay が重なる（1 組）。f7 の線が無い（座標なし 1）。はみ出しは、pay を社員のレーンへ動かして作る
    expect(checkDiagram(ir, di!)).toEqual({ overlaps: 1, outsideLane: 0, missing: 1 });
    const moved = await xmlToIr(xmlDi.replace(shape("pay", 120, 260), shape("pay", 700, 50)));
    expect(checkDiagram(moved.ir, moved.di!)).toEqual({ overlaps: 0, outsideLane: 1, missing: 1 });
    // レーンの座標が無いときは、はみ出しを測れないので「座標なし」に数える
    const noLane = await xmlToIr(xmlDi.replace(shape("acct", 0, 200, 1000, 200), ""));
    expect(checkDiagram(noLane.ir, noLane.di!)).toEqual({ overlaps: 1, outsideLane: 0, missing: 2 });
  });
  it("アプリの配置は、例でも差し戻しのある入力でも崩れない", async () => {
    expect(checkDiagram(EXAMPLE_IR, layoutToDiagram(layout(EXAMPLE_IR)))).toEqual({ overlaps: 0, outsideLane: 0, missing: 0 });
    const { ir } = await xmlToIr(xmlNoDi);
    expect(checkDiagram(ir, layoutToDiagram(layout(ir)))).toEqual({ overlaps: 0, outsideLane: 0, missing: 0 });
  });
});

describe("方式の比較（core/bench）", () => {
  it("構造の特徴：分岐・合流・差し戻し", async () => {
    expect(structureOf(EXAMPLE_IR)).toEqual({ branch: true, merge: true, loop: false });
    const { ir } = await xmlToIr(xmlNoDi);
    expect(structureOf(ir)).toEqual({ branch: true, merge: true, loop: true });
  });
  it("IR 経由：例の結果を測る", async () => {
    const ev = await evaluate("ir", "```json\n" + JSON.stringify(EXAMPLE_IR) + "\n```", SAMPLE_TEXT, { branch: true, merge: true, loop: false });
    expect(ev.record).toMatchObject({ parsed: true, errors: [], quoteMismatch: 0, nodes: 10, gateways: 1, expectMet: true, layout: { overlaps: 0, outsideLane: 0, missing: 0 } });
    expect(ev.xml).toContain("bpmn:definitions");
  });
  it("XML 直接（座標なし）：アプリで配置し、引用の不一致を数える", async () => {
    const text = xmlNoDi.replace("経理担当が領収書と金額を確認する", "経理担当が書類を細かく点検する");
    const ev = await evaluate("xml", text, LOOP.text, LOOP.expect);
    expect(ev.record).toMatchObject({ parsed: true, errors: [], quoteMismatch: 1, quoteMissing: 0, expectMet: true, inferred: 0, uncertainties: 0 });
    expect(ev.record.layout).toEqual({ overlaps: 0, outsideLane: 0, missing: 0 });
  });
  it("XML 直接（座標つき）：Claude の座標をそのまま測る。座標が無ければすべて「座標なし」", async () => {
    const ev = await evaluate("xml-di", xmlDi, LOOP.text, LOOP.expect);
    expect(ev.record.layout).toEqual({ overlaps: 1, outsideLane: 0, missing: 1 });
    expect(ev.xml).toBe(xmlDi);
    const none = await evaluate("xml-di", xmlNoDi, LOOP.text, LOOP.expect);
    expect(none.record.layout?.missing).toBe(7 + 7 + 2);
  });
  it("期待した構造が出ないとき・読めないとき", async () => {
    const noLoop = await evaluate("xml", xmlNoDi.replace('<bpmn:sequenceFlow id="f5" sourceRef="fix" targetRef="check" />', ""), LOOP.text, LOOP.expect);
    expect(noLoop.record.expectMet).toBe(false);
    const bad = await evaluate("ir", "すみません、できません。", LOOP.text, LOOP.expect);
    expect(bad.record).toMatchObject({ parsed: false, layout: null });
    expect(bad.record.failure).not.toBe("");
    expect(bad.ir).toBeNull();
  });
  it("まとめ：方式と区分ごとに数え、Markdown にする", () => {
    const base = { format: 1 as const, at: "2026-11-29T00:00:00Z", sampleId: "loop", truncated: false, promptVersion: "1", failure: "", quoteMissing: 0, flows: 5, gateways: 1, inferred: 0, uncertainties: 0, structure: { branch: true, merge: false, loop: true }, responseText: "", warnings: [] as string[] };
    const recs: RunRecord[] = [
      { ...base, id: "1", method: "ir", tierRequested: "quick", tierApplied: "quick", seconds: 4, parsed: true, errors: [], quoteMismatch: 0, nodes: 6, expectMet: true, layout: { overlaps: 0, outsideLane: 0, missing: 0 } },
      { ...base, id: "2", method: "ir", tierRequested: "quick", tierApplied: "quick", seconds: 6, parsed: true, errors: ["x"], quoteMismatch: 2, nodes: 8, expectMet: false, layout: null },
      { ...base, id: "3", method: "xml-di", tierRequested: "default", tierApplied: "default", seconds: 10, parsed: true, errors: [], quoteMismatch: 0, nodes: 7, expectMet: true, layout: { overlaps: 2, outsideLane: 0, missing: 0 } },
      { ...base, id: "4", method: "ir", tierRequested: "default", tierApplied: "", seconds: 3, parsed: false, errors: [], quoteMismatch: 0, nodes: 0, expectMet: false, layout: null },
    ];
    expect(recs.every(isRunRecord)).toBe(true);
    expect(isRunRecord({ format: 1, id: "x" })).toBe(false);
    const rows = summarize(recs);
    expect(rows.map((r) => `${r.method}|${r.tier}`)).toEqual(["ir|quick", "ir|default", "xml-di|default"]);
    expect(rows[0]).toMatchObject({ runs: 2, parsed: 2, passed: 1, expectMet: 1, quoteMismatch: 2, quoteMismatchRuns: 1, secondsAvg: 5, secondsMax: 6, nodesMin: 6, nodesMax: 8, tiersApplied: ["quick"] });
    expect(rows[1]).toMatchObject({ runs: 1, parsed: 0, passed: 0, tiersApplied: [] });
    expect(rows[2].layoutBroken).toBe(1);
    const md = toMarkdown(rows, recs);
    expect(md).toContain("| IR 経由（v1） | 速い | 2 | 1/2 | 1/2 | — | 0 | 2／1 |");
    expect(md).toContain("| XML 直接（座標つき） | 標準 | 1 | 1/1 |");
    expect(md).toContain("記録 4 件");
    expect(md).toContain("| 速い |\n");
  });
});

describe("指示文（S3 の方式ごと）", () => {
  it("方式ごとに指示文と版が変わり、原文が 1 回だけ入る", () => {
    const t = "原文 $& の例";
    expect(buildPrompt(t)).toContain('nodes: { id: string; kind: "start"');
    const x = buildPrompt(t, "xml");
    const d = buildPrompt(t, "xml-di");
    for (const p of [x, d]) {
      expect(p.split(t)).toHaveLength(2);
      expect(p).not.toContain("{{");
      expect(p).toContain("bpmn:documentation");
    }
    expect(x).toContain("図の座標（bpmndi:BPMNDiagram）は書かない");
    expect(d).toContain("bpmndi:BPMNShape");
    expect([promptVersionOf("ir"), promptVersionOf("xml"), promptVersionOf("xml-di")]).toEqual(["2", "xml-1", "xml-1-di"]);
  });
  it("サンプルは 5 件（S3 の 3 件と、外部の相手が多い 2 件）で、分岐・合流・差し戻しをそれぞれ求める", () => {
    expect(BENCH_SAMPLES.map((s) => s.id)).toEqual(["branch", "merge", "loop", "ext4", "ext-loop"]);
    expect(BENCH_SAMPLES.filter((s) => (s.expect.externals?.length ?? 0) >= 3).length).toBe(2);
    // 期待する相手の名前は、どれも原文に書かれている（架空のサンプルの書き損じを防ぐ）
    for (const s of BENCH_SAMPLES) for (const name of s.expect.externals ?? []) expect(s.text).toContain(name);
    expect(BENCH_SAMPLES.some((s) => s.expect.merge) && BENCH_SAMPLES.some((s) => s.expect.loop)).toBe(true);
  });
});

describe("外部の相手の物差し（Issue #18）", () => {
  const EXT4 = BENCH_SAMPLES.find((x) => x.id === "ext4")!;
  it("名前の一致は言い換えを許す。期待が空なら外部の相手を作らないときだけ一致", () => {
    expect(externalsMatch(["顧客", "決済代行会社", "仕入先", "運送会社"], EXT4.expect.externals)).toBe(true);
    expect(externalsMatch(["お客様（顧客）", "決済代行", "仕入先", "運送会社"], EXT4.expect.externals)).toBe(true);
    expect(externalsMatch(["顧客", "仕入先", "運送会社"], EXT4.expect.externals)).toBe(false);
    expect(externalsMatch([], [])).toBe(true);
    expect(externalsMatch(["社員"], [])).toBe(false);
    expect(externalsMatch(["顧客"], undefined)).toBeNull();
    // 名前の無い外部の相手は、どの期待とも一致させない（作ったことには数える）
    expect(externalsMatch(["", " "], EXT4.expect.externals)).toBe(false);
    expect(externalsMatch(["", "決済代行会社", "仕入先", "運送会社"], EXT4.expect.externals)).toBe(false);
    expect(externalsMatch(["", "顧客", "決済代行会社", "仕入先", "運送会社"], EXT4.expect.externals)).toBe(true);
    expect(externalsMatch([""], [])).toBe(false);
  });
  it("IR 経由の応答から、外部の相手・やり取り・根拠の問題・込み合いを数える", async () => {
    const ev = await evaluate("ir", JSON.stringify(EXT4_IR), EXT4.text, EXT4.expect);
    expect(ev.record).toMatchObject({ parsed: true, errors: [], externals: 4, contacts: 8, contactIssues: 0, externalsMet: true, expectMet: true });
    expect(ev.record.layout).toEqual({ overlaps: 0, outsideLane: 0, missing: 0, crossings: 0, labelOverlaps: 0 });
    expect(ev.xml).toContain("Participant_ext_4");
    const bad = structuredClone(EXT4_IR);
    bad.contacts![0].sourceQuote = "原文にない";
    bad.contacts!.push({ nodeId: "has-stock", externalId: "customer", direction: "send", label: "x", sourceQuote: "在庫がない場合は" });
    const ev2 = await evaluate("ir", JSON.stringify(bad), EXT4.text, EXT4.expect);
    expect(ev2.record).toMatchObject({ contacts: 8, contactIssues: 2 });
    // 描けず（分岐とのやり取り）、根拠の引用にも問題がある 1 件は、二重に数えない
    const both = structuredClone(EXT4_IR);
    both.contacts!.push({ nodeId: "has-stock", externalId: "customer", direction: "send", label: "在庫の案内", sourceQuote: "原文に無い引用" });
    const ev3 = await evaluate("ir", JSON.stringify(both), EXT4.text, EXT4.expect);
    expect(ev3.record).toMatchObject({ contacts: 8, contactIssues: 1 });
  });
  it("外部の相手の無い応答は、S3 と同じ配置で測る（込み合いは 0）", async () => {
    const ev = await evaluate("ir", JSON.stringify(EXAMPLE_IR), SAMPLE_TEXT, { branch: true, merge: false, loop: false, externals: [] });
    expect(ev.record).toMatchObject({ externals: 0, contacts: 0, externalsMet: true });
    expect(ev.record.layout).toEqual({ overlaps: 0, outsideLane: 0, missing: 0, crossings: 0, labelOverlaps: 0 });
  });
  it("まとめは指示文の版ごとに分け、外部の相手の欄を数える", async () => {
    const ev = await evaluate("ir", JSON.stringify(EXT4_IR), EXT4.text, EXT4.expect);
    const mk = (id: string, promptVersion: string): RunRecord => ({ ...ev.record, format: 1, id, at: "2026-11-30T00:00:00Z", sampleId: "ext4", method: "ir", tierRequested: "default", tierApplied: "default", seconds: 10, truncated: false, promptVersion, responseText: "" });
    const old = { ...mk("a", "1") };
    delete old.externalsMet;
    delete old.externals;
    const rows = summarize([old, mk("b", "2"), mk("c", "2")]);
    expect(rows.map((r) => `${r.method}|${r.tier}|${r.promptVersion}`)).toEqual(["ir|default|1", "ir|default|2"]);
    expect(rows[1]).toMatchObject({ runs: 2, externalsRuns: 2, externalsMet: 2 });
    expect(rows[0].externalsRuns).toBe(0);
    expect(toMarkdown(rows, [])).toContain("| IR 経由（v2） | 標準 | 2 | 2/2 | 2/2 | 2/2 | 0 |");
  });
});
