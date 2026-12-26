import { describe, expect, it } from "vitest";
import { BpmnModdle } from "bpmn-moddle";
import { EXAMPLE_EXT_IR, EXAMPLE_IR, EXT4_IR, SAMPLE_TEXT } from "./example";
import { EXT4_TEXT } from "./samples";
import { normalizeIr } from "./normalize";
import { layout } from "./layout";
import { toBpmnXml } from "./bpmnXml";
import { checkExternalLayout, checkExternals, contactText, drawFlow, EXTERNAL_STYLES, layoutWithExternals, type Box } from "./externals";
import { buildPrompt, PROMPT_VERSION } from "./prompt";
import v1 from "../../docs/prompt/structuring-v1.md?raw";
import ext1 from "../../docs/prompt/structuring-ext-v1.md?raw";
import { parseSaved } from "./saved";
import { xmlToIr } from "./xmlImport";
import { validate } from "./validate";
import v1Xml from "./fixtures/example-v1.bpmn?raw";
import savedV1 from "./fixtures/saved-v1.json?raw";
import type { BusinessFlowIR } from "./ir";

const clone = (): BusinessFlowIR => structuredClone(EXAMPLE_EXT_IR);
const draw = (ir: BusinessFlowIR, style: (typeof EXTERNAL_STYLES)[number]) => {
  const chk = checkExternals(ir, SAMPLE_TEXT);
  const { lay, ext } = layoutWithExternals(ir, style, chk);
  return { chk, lay, ext, xml: toBpmnXml(ir, lay, ext).xml };
};
const overlap = (a: Box, b: Box): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
type Moddle = { rootElements: { $type: string; id: string; participants?: { id: string; processRef?: unknown }[]; messageFlows?: { sourceRef: { id: string }; targetRef: { id: string } }[]; flowElements?: { $type: string }[]; artifacts?: { $type: string }[]; laneSets?: { lanes: { name: string }[] }[] }[] };
const parse = async (xml: string) => {
  const r = (await new BpmnModdle().fromXML(xml)) as unknown as { rootElement: Moddle; warnings: unknown[] };
  return r;
};

describe("外部の相手（S4）：IR と検証", () => {
  it("normalizeIr は、応答に無ければ externals と contacts を付けない（v1 の結果の形のまま）", () => {
    const ir = normalizeIr({ nodes: [] });
    expect("externals" in ir).toBe(false);
    expect("contacts" in ir).toBe(false);
  });
  it("normalizeIr は externals と contacts を揃える", () => {
    const ir = normalizeIr({ externals: [{ id: "c", name: "顧客" }, 1], contacts: [{ nodeId: "a", externalId: "c", direction: "send" }] });
    expect(ir.externals).toEqual([{ id: "c", name: "顧客" }]);
    expect(ir.contacts).toEqual([{ nodeId: "a", externalId: "c", direction: "send", label: "", sourceQuote: "" }]);
  });
  it("手で作った例は警告なしで、やり取りがすべて描ける", () => {
    const chk = checkExternals(EXAMPLE_EXT_IR, SAMPLE_TEXT);
    expect(chk.warnings).toEqual([]);
    expect(chk.contacts).toHaveLength(6);
  });
  it("参照切れ・向きの誤り・引用の不一致・担当との重なり・やり取りのない相手を警告し、描けないやり取りは外す", () => {
    const ir = clone();
    ir.externals!.push({ id: "sales", name: "営業担当" }, { id: "bank", name: "銀行" });
    ir.contacts!.push(
      { nodeId: "nope", externalId: "customer", direction: "send", label: "a", sourceQuote: "" },
      { nodeId: "notify", externalId: "nope", direction: "send", label: "b", sourceQuote: "" },
      { nodeId: "notify", externalId: "customer", direction: "both", label: "c", sourceQuote: "" },
      { nodeId: "notify", externalId: "customer", direction: "send", label: "d", sourceQuote: "原文にない言葉" },
    );
    const chk = checkExternals(ir, SAMPLE_TEXT);
    expect(chk.contacts).toHaveLength(7);
    const w = chk.warnings.join("\n");
    for (const t of ["担当の id と同じ", "「営業担当」が担当と外部の相手の両方", "要素「nope」がありません", "相手「nope」", "向き「both」", "原文に見つかりません", "「銀行」とのやり取りがありません"]) expect(w).toContain(t);
  });
  it("BPMN でメッセージフローをつなげない組み合わせ（分岐、開始から送る、終了で受け取る）は警告して描かない", () => {
    const ir = clone();
    ir.contacts = [
      { nodeId: "stock", externalId: "customer", direction: "receive", label: "在庫の問い合わせ", sourceQuote: "在庫がある場合は" },
      { nodeId: "start", externalId: "customer", direction: "send", label: "受付", sourceQuote: "顧客から注文が届く" },
      { nodeId: "end", externalId: "customer", direction: "receive", label: "返事", sourceQuote: "顧客へ完了連絡をする" },
      { nodeId: "end", externalId: "customer", direction: "send", label: "完了", sourceQuote: "顧客へ完了連絡をする" },
    ];
    const chk = checkExternals(ir, SAMPLE_TEXT);
    expect(chk.contacts.map((c) => c.label)).toEqual(["完了"]);
    const w = chk.warnings.join("\n");
    for (const t of ["分岐で受け取る", "開始イベントから送る", "終了イベントで受け取る"]) expect(w).toContain(t);
  });
  it("やり取りの根拠の引用が空（空白だけを含む）なら、引用なしとして警告する", () => {
    const ir = clone();
    ir.contacts![0].sourceQuote = "";
    ir.contacts![1].sourceQuote = "   ";
    const w = checkExternals(ir, SAMPLE_TEXT).warnings;
    expect(w.filter((x) => x.includes("根拠の引用がありません"))).toHaveLength(2);
    expect(w.some((x) => x.includes("見つかりません"))).toBe(false);
  });
  it("やり取りの文は、向きで「へ」と「から」を使い分ける", () => {
    const [recv, send] = EXAMPLE_EXT_IR.contacts!;
    expect(contactText(recv, EXAMPLE_EXT_IR.externals!)).toBe("顧客から：注文");
    expect(contactText(send, EXAMPLE_EXT_IR.externals!)).toBe("仕入先へ：発注");
  });
});

describe("外部の相手（S4）：3 案の XML と配置", () => {
  it.each(EXTERNAL_STYLES)("%s：bpmn-moddle が警告なしで読め、社内の流れは変わらない", async (style) => {
    const { xml } = draw(EXAMPLE_EXT_IR, style);
    const r = await parse(xml);
    expect(r.warnings).toEqual([]);
    const back = await xmlToIr(xml);
    const base = await xmlToIr(toBpmnXml(EXAMPLE_IR, layout(EXAMPLE_IR)).xml);
    // ②は相手のタスクとレーンが増えるので、社内の要素とフローだけを比べる
    const inner = (ids: string[]) => ids.filter((id) => !id.startsWith("Ext_"));
    expect(inner(back.ir.nodes.map((n) => n.id))).toEqual(base.ir.nodes.map((n) => n.id));
    expect(back.ir.flows).toEqual(base.ir.flows);
  });

  it("①：要素ごとに注記を 1 つ付け、注記は要素のすぐ上で、ほかの要素や注記と重ならない", () => {
    const { lay, ext } = draw(EXAMPLE_EXT_IR, "note");
    if (ext.style !== "note") throw new Error();
    expect(ext.notes).toHaveLength(5); // 完了連絡には 2 件のやり取りをまとめる
    expect(ext.notes.find((n) => n.nodeId === "notify")!.text).toBe("配送業者から：配送完了\n顧客へ：完了連絡");
    const shapes = [...lay.shapes.values()];
    for (const n of ext.notes) {
      const s = lay.shapes.get(n.nodeId)!;
      expect(n.box.y + n.box.h).toBeLessThanOrEqual(s.y);
      for (const o of shapes) expect(overlap(n.box, o)).toBe(false);
      for (const m of ext.notes) if (m !== n) expect(overlap(n.box, m.box)).toBe(false);
      // 注記はその要素のレーンの中に収まる
      const lane = lay.lanes.find((l) => l.id === s.lane)!;
      expect(n.box.y).toBeGreaterThanOrEqual(lane.y);
    }
  });

  it("②：相手ごとのレーンを同じプールの下に足し、相手のタスクは流れにつながない", async () => {
    const { lay, ext, xml } = draw(EXAMPLE_EXT_IR, "lane");
    if (ext.style !== "lane") throw new Error();
    expect(ext.lanes.map((l) => l.external.name)).toEqual(["顧客", "配送業者", "仕入先"]);
    const last = ext.lanes[ext.lanes.length - 1].box;
    expect(lay.pool.y + lay.pool.h).toBe(last.y + last.h);
    const tasks = ext.lanes.flatMap((l) => l.tasks);
    expect(tasks).toHaveLength(6);
    for (const l of ext.lanes) for (const t of l.tasks) {
      expect(t.box.y).toBeGreaterThanOrEqual(l.box.y);
      expect(t.box.y + t.box.h).toBeLessThanOrEqual(l.box.y + l.box.h);
      for (const o of [...lay.shapes.values(), ...tasks.map((x) => x.box)]) if (o !== t.box) expect(overlap(t.box, o)).toBe(false);
    }
    const root = (await parse(xml)).rootElement;
    const proc = root.rootElements.find((e) => e.$type === "bpmn:Process")!;
    expect(proc.laneSets![0].lanes.map((l) => l.name)).toEqual(["営業担当", "倉庫担当", "顧客（外部）", "配送業者（外部）", "仕入先（外部）"]);
    expect(proc.artifacts!.filter((a) => a.$type === "bpmn:Association")).toHaveLength(6);
  });

  it("③：相手ごとに中身のないプールを作り、向きどおりにメッセージフローで結ぶ。プールどうし・社内のプールと重ならない", async () => {
    const { lay, ext, xml } = draw(EXAMPLE_EXT_IR, "pool");
    if (ext.style !== "pool") throw new Error();
    const boxes = [lay.pool, ...ext.pools.map((p) => p.box)];
    for (const a of boxes) for (const b of boxes) if (a !== b) expect(overlap(a, b)).toBe(false);
    // 社内の上のレーンとやり取りする顧客と仕入先は上、倉庫担当とも関わる配送業者は下
    const pos = Object.fromEntries(ext.pools.map((p) => [p.external.name, p.box.y < lay.pool.y ? "上" : "下"]));
    expect(pos).toEqual({ 顧客: "上", 配送業者: "下", 仕入先: "上" });
    const root = (await parse(xml)).rootElement;
    const collab = root.rootElements.find((e) => e.$type === "bpmn:Collaboration")!;
    expect(collab.participants!.filter((p) => !p.processRef)).toHaveLength(3);
    const msgs = collab.messageFlows!;
    expect(msgs).toHaveLength(6);
    // 受け取り（receive）は相手のプールから社内の要素へ、送り（send）は社内の要素から相手へ
    expect(msgs[0].sourceRef.id).toMatch(/^Participant_ext_/);
    expect(msgs[0].targetRef.id).toBe("Node_start");
    expect(msgs[1].sourceRef.id).toBe("Node_purchase");
  });

  it("③：線はやり取りする要素の辺から相手のプールの辺までで、途中で別の要素を横切らない", () => {
    const { lay, ext } = draw(EXAMPLE_EXT_IR, "pool");
    if (ext.style !== "pool") throw new Error();
    for (const m of ext.links) {
      const s = lay.shapes.get(m.contact.nodeId)!;
      const q = ext.pools.find((p) => p.external.id === m.contact.externalId)!.box;
      const pts = m.contact.direction === "send" ? m.points : [...m.points].reverse();
      const [a, z] = [pts[0], pts[pts.length - 1]];
      expect([s.y, s.y + s.h]).toContain(a[1]);
      expect([q.y, q.y + q.h]).toContain(z[1]);
      for (let i = 1; i < pts.length; i++) {
        const [p0, p1] = [pts[i - 1], pts[i]];
        const seg: Box = { x: Math.min(p0[0], p1[0]), y: Math.min(p0[1], p1[1]), w: Math.abs(p1[0] - p0[0]) + 1, h: Math.abs(p1[1] - p0[1]) + 1 };
        for (const [id, o] of lay.shapes) if (id !== m.contact.nodeId) expect(overlap(seg, o), `${m.contact.label} が ${id} を横切る`).toBe(false);
        for (const p of ext.pools) if (p.box !== q) expect(overlap(seg, p.box), `${m.contact.label} が ${p.external.name} を横切る`).toBe(false);
      }
    }
  });

  it("③：やり取りが込み合っても、線は別の要素・別のプールを横切らず、相手のプールの幅の中に着き、名前は要素に重ならない", () => {
    const ir = clone();
    ir.contacts!.push(
      { nodeId: "purchase", externalId: "customer", direction: "send", label: "納期の連絡", sourceQuote: "仕入先へ発注し" },
      { nodeId: "notify", externalId: "customer", direction: "send", label: "請求", sourceQuote: "顧客へ完了連絡をする" },
      { nodeId: "notify", externalId: "customer", direction: "receive", label: "受領の返事", sourceQuote: "顧客へ完了連絡をする" },
      { nodeId: "check-order", externalId: "supplier", direction: "send", label: "在庫の問い合わせ", sourceQuote: "営業担当が注文内容を確認する" },
      { nodeId: "pack", externalId: "carrier", direction: "receive", label: "集荷の予定", sourceQuote: "倉庫担当が梱包して" },
      { nodeId: "check-order", externalId: "carrier", direction: "send", label: "配送の予約", sourceQuote: "営業担当が注文内容を確認する" },
    );
    const { lay, ext, xml } = draw(ir, "pool");
    if (ext.style !== "pool") throw new Error();
    const nodeBoxes = [...lay.shapes.entries()];
    ext.links.forEach((m, i) => {
      const q = ext.pools.find((p) => p.external.id === m.contact.externalId)!.box;
      const pts = m.contact.direction === "send" ? m.points : [...m.points].reverse();
      const z = pts[pts.length - 1];
      expect(z[0], `${m.contact.label} の終点`).toBeGreaterThanOrEqual(q.x);
      expect(z[0], `${m.contact.label} の終点`).toBeLessThanOrEqual(q.x + q.w);
      for (let j = 1; j < pts.length; j++) {
        const [p0, p1] = [pts[j - 1], pts[j]];
        const seg: Box = { x: Math.min(p0[0], p1[0]), y: Math.min(p0[1], p1[1]), w: Math.abs(p1[0] - p0[0]) + 1, h: Math.abs(p1[1] - p0[1]) + 1 };
        for (const [id, o] of nodeBoxes) if (id !== m.contact.nodeId) expect(overlap(seg, o), `${m.contact.label} が ${id} を横切る`).toBe(false);
        for (const p of ext.pools) if (p.box !== q) expect(overlap(seg, p.box), `${m.contact.label} が ${p.external.name} を横切る`).toBe(false);
      }
      const lb = new RegExp(`id="Msg_${i + 1}_di"[^]*?<bpmndi:BPMNLabel><dc:Bounds x="(-?\\d+)" y="(-?\\d+)" width="(\\d+)" height="(\\d+)"`).exec(xml);
      expect(lb).not.toBeNull();
      const label: Box = { x: +lb![1], y: +lb![2], w: +lb![3], h: +lb![4] };
      for (const [id, o] of nodeBoxes) expect(overlap(label, o), `${m.contact.label} の名前が ${id} に重なる`).toBe(false);
    });
  });

  it("③：同じ段に並ぶプールどうしには横の間をあける", () => {
    const { ext } = draw(EXAMPLE_EXT_IR, "pool");
    if (ext.style !== "pool") throw new Error();
    for (const a of ext.pools) for (const b of ext.pools) {
      if (a === b || a.box.y !== b.box.y) continue;
      expect(a.box.x + a.box.w + 20 <= b.box.x || b.box.x + b.box.w + 20 <= a.box.x).toBe(true);
    }
  });

  it("やり取りが無い IR でも 3 案とも描ける（外部の相手なし）", async () => {
    for (const s of EXTERNAL_STYLES) expect((await parse(draw(EXAMPLE_IR, s).xml)).warnings).toEqual([]);
  });

  it("同じ IR からは同じ XML になる", () => {
    for (const s of EXTERNAL_STYLES) expect(draw(clone(), s).xml).toBe(draw(clone(), s).xml);
  });
});

describe("指示文 v2（K-7）", () => {
  it("v2 は v1 に外部の相手の約束を足した版で、v1 との違いは約束 6 と形式の 2 項目だけ。原文が入る", () => {
    expect(PROMPT_VERSION).toBe("2");
    const p = buildPrompt("原文テキスト$&");
    expect(p).toContain("原文テキスト$&");
    expect(p).toContain("externals に入れる");
    expect(p).toContain("contacts: {");
    const old = v1.replace("{{SOURCE_TEXT}}", "x").split("\n");
    const diff = buildPrompt("x").split("\n").filter((l) => !old.includes(l));
    expect(diff).toHaveLength(3);
  });
  it("v2 は S4 の試行の ext-1 と同じ中身", () => {
    expect(buildPrompt("x")).toBe(ext1.replace("{{SOURCE_TEXT}}", "x"));
  });
});

describe("主の図（K-7：案③）", () => {
  // 期待値は本採用の前（main の be3b565）の toBpmnXml で書き出して固定したもの。layout や toBpmnXml を変えても追従しない
  const V1_XML = v1Xml;
  it("外部の相手もやり取りも無い IR（v1 の結果）からは、本採用の前と 1 文字も変わらない XML になる", () => {
    const r = drawFlow(EXAMPLE_IR, SAMPLE_TEXT);
    expect(r.xml).toBe(V1_XML);
    expect(r.parts.size).toBe(0);
    expect(r.check.warnings).toEqual([]);
  });
  it("v1 で保存した結果（固定の JSON）を読み込んでも、版が残り、警告も外部の要素も増えない", () => {
    const raw: unknown = JSON.parse(savedV1);
    const saved = parseSaved(raw);
    const result = saved!.result!;
    expect(result.promptVersion).toBe("1");
    const ir = result.ir;
    expect("externals" in ir).toBe(false);
    expect("contacts" in ir).toBe(false);
    const v = validate(ir, result.sourceText);
    expect(v.errors).toEqual([]);
    expect(v.warnings).toEqual([]);
    const r = drawFlow(ir, result.sourceText);
    expect(r.xml).toBe(V1_XML);
    expect(r.check.warnings).toEqual([]);
  });
  it("外部の相手を別プールとメッセージフローで描き、XML の id から相手とやり取りを引ける", async () => {
    const r = drawFlow(EXAMPLE_EXT_IR, SAMPLE_TEXT);
    expect((await parse(r.xml)).warnings).toEqual([]);
    const kinds = [...r.parts.entries()].map(([id, p]) => `${id}:${p.kind === "external" ? p.external.name : p.contact.label}`);
    expect(kinds).toEqual(["Participant_ext_1:顧客", "Participant_ext_2:配送業者", "Participant_ext_3:仕入先", "Msg_1:注文", "Msg_2:発注", "Msg_3:入荷", "Msg_4:商品の引き渡し", "Msg_5:配送完了", "Msg_6:完了連絡"]);
    for (const id of r.parts.keys()) expect(r.xml).toContain(`id="${id}"`);
  });
  it("根拠の引用が無い・原文に無いやり取りは、印を付ける対象になる", () => {
    const ir = clone();
    ir.contacts![0].sourceQuote = "原文にない言葉";
    ir.contacts![1].sourceQuote = "";
    const r = drawFlow(ir, SAMPLE_TEXT);
    expect([...r.check.issueContacts].map((c) => c.label)).toEqual(["注文", "発注"]);
  });
});

describe("配置の詰め（Issue #18）", () => {
  it("外部の相手から受け取って始まる開始・外部の相手へ送って終わる終了は、メッセージイベントにする", async () => {
    const r = drawFlow(EXAMPLE_EXT_IR, SAMPLE_TEXT);
    expect(r.xml).toMatch(/<bpmn:startEvent id="Node_start"[^]*?<bpmn:messageEventDefinition id="MsgDef_Node_start" \/>[^]*?<\/bpmn:startEvent>/);
    expect(r.xml).not.toContain("MsgDef_Node_end");
    const ir = clone();
    ir.contacts!.push({ nodeId: "end", externalId: "customer", direction: "send", label: "完了", sourceQuote: "顧客へ完了連絡をする" });
    const r2 = drawFlow(ir, SAMPLE_TEXT);
    expect(r2.xml).toContain('<bpmn:messageEventDefinition id="MsgDef_Node_end" />');
    expect((await parse(r2.xml)).warnings).toEqual([]);
    // 外部の相手が無ければ、メッセージイベントにしない（v1 の結果の XML は変わらない）
    expect(drawFlow(EXAMPLE_IR, SAMPLE_TEXT).xml).not.toContain("messageEventDefinition");
  });
  it("外部の相手 4 つ・やり取り 8 件の例でも、線は別の要素やプールを横切らず、名前はどれとも重ならない", () => {
    const chk = checkExternals(EXT4_IR, EXT4_TEXT);
    expect(chk.warnings).toEqual([]);
    const { lay, ext } = layoutWithExternals(EXT4_IR, "pool", chk);
    expect(checkExternalLayout(lay, ext)).toEqual({ crossings: 0, labelOverlaps: 0 });
  });
  it("名前を置く場所が込み合うときは、線に沿ってずらす（込み合った例で名前どうしが重ならない）", () => {
    const ir = clone();
    ir.contacts!.push(
      { nodeId: "notify", externalId: "customer", direction: "send", label: "請求", sourceQuote: "顧客へ完了連絡をする" },
      { nodeId: "notify", externalId: "customer", direction: "receive", label: "受領の返事", sourceQuote: "顧客へ完了連絡をする" },
    );
    const chk = checkExternals(ir, SAMPLE_TEXT);
    const { lay, ext } = layoutWithExternals(ir, "pool", chk);
    expect(checkExternalLayout(lay, ext).labelOverlaps).toBe(0);
  });
});
