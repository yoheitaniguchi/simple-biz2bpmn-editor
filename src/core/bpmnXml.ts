import type { BusinessFlowIR } from "./ir";
import { NO_ACTOR, type Layout, type Point } from "./layout";
import type { ExternalLayout } from "./externals";

// IR と配置から BPMN 2.0 XML を組み立てる。プール 1 つ、担当ごとにレーン（K-7 の決定）。
// 同じ IR からは同じ XML になる（要件資料 §10 の再現性）。

const TAG: Record<string, string> = { start: "startEvent", end: "endEvent", task: "task", xorGateway: "exclusiveGateway" };

export const escapeXml = (t: string): string =>
  t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** IR の id を、XML の id として使える形に変える。重なれば番号を付ける。キーは "n:<id>" と "f:<id>" */
export function xmlIds(ir: BusinessFlowIR): Map<string, string> {
  const m = new Map<string, string>();
  const used = new Set<string>();
  const mk = (prefix: string, id: string): string => {
    const base = prefix + id.replace(/[^A-Za-z0-9_-]/g, "_");
    let k = base;
    let i = 2;
    while (used.has(k)) k = `${base}_${i++}`;
    used.add(k);
    return k;
  };
  for (const n of ir.nodes) m.set(`n:${n.id}`, mk("Node_", n.id));
  for (const f of ir.flows) m.set(`f:${f.id}`, mk("Flow_", f.id));
  return m;
}

const laneXmlId = (id: string): string => (id === NO_ACTOR ? "Lane_none" : "Lane_" + id.replace(/[^A-Za-z0-9_-]/g, "_"));
const bounds = (x: number, y: number, w: number, h: number): string =>
  `<dc:Bounds x="${x}" y="${y}" width="${w}" height="${h}" />`;

const waypoints = (pts: Point[]): string => pts.map(([x, y]) => `<di:waypoint x="${x}" y="${y}" />`).join("");

/**
 * ext を渡すと、S4 の案に合わせて外部の相手を描き足す（社内の流れの XML は変えない）。
 * 描き足す要素の id は Note_n・Assoc_n（①）、ExtLane_n・Ext_n・Assoc_n（②）、Participant_ext_n・Msg_n（③）
 */
export function toBpmnXml(ir: BusinessFlowIR, lay: Layout, ext?: ExternalLayout): { xml: string; ids: Map<string, string> } {
  const X = xmlIds(ir);
  const L: string[] = [];
  const node = (id: string): string => X.get(`n:${id}`)!;
  L.push('<?xml version="1.0" encoding="UTF-8"?>');
  L.push(
    '<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI" id="Definitions_1" targetNamespace="http://bpmn.io/schema/bpmn">',
  );
  L.push('  <bpmn:collaboration id="Collaboration_1">');
  L.push(`    <bpmn:participant id="Pool_1" name="${escapeXml(ir.title)}" processRef="Process_1" />`);
  if (ext?.style === "pool") {
    ext.pools.forEach((q, i) => L.push(`    <bpmn:participant id="Participant_ext_${i + 1}" name="${escapeXml(q.external.name || q.external.id)}" />`));
    const poolOf = (externalId: string): string => `Participant_ext_${ext.pools.findIndex((q) => q.external.id === externalId) + 1}`;
    ext.links.forEach((m, i) => {
      const [src, dst] = m.contact.direction === "send" ? [node(m.contact.nodeId), poolOf(m.contact.externalId)] : [poolOf(m.contact.externalId), node(m.contact.nodeId)];
      L.push(`    <bpmn:messageFlow id="Msg_${i + 1}" name="${escapeXml(m.contact.label)}" sourceRef="${src}" targetRef="${dst}" />`);
    });
  }
  L.push("  </bpmn:collaboration>");
  L.push('  <bpmn:process id="Process_1" isExecutable="false">');
  L.push('    <bpmn:laneSet id="LaneSet_1">');
  for (const l of lay.lanes) {
    L.push(`      <bpmn:lane id="${laneXmlId(l.id)}" name="${escapeXml(l.name)}">`);
    for (const n of ir.nodes) if (lay.lane.get(n.id) === l.id) L.push(`        <bpmn:flowNodeRef>${X.get(`n:${n.id}`)}</bpmn:flowNodeRef>`);
    L.push("      </bpmn:lane>");
  }
  if (ext?.style === "lane") {
    let t = 0;
    ext.lanes.forEach((l, i) => {
      L.push(`      <bpmn:lane id="ExtLane_${i + 1}" name="${escapeXml(l.external.name || l.external.id)}（外部）">`);
      for (let j = 0; j < l.tasks.length; j++) L.push(`        <bpmn:flowNodeRef>Ext_${++t}</bpmn:flowNodeRef>`);
      L.push("      </bpmn:lane>");
    });
  }
  L.push("    </bpmn:laneSet>");
  for (const n of ir.nodes) {
    const tag = TAG[n.kind];
    L.push(`    <bpmn:${tag} id="${X.get(`n:${n.id}`)}" name="${escapeXml(n.name)}">`);
    if (n.description) L.push(`      <bpmn:documentation>${escapeXml(n.description)}</bpmn:documentation>`);
    for (const f of ir.flows) if (f.to === n.id) L.push(`      <bpmn:incoming>${X.get(`f:${f.id}`)}</bpmn:incoming>`);
    for (const f of ir.flows) if (f.from === n.id) L.push(`      <bpmn:outgoing>${X.get(`f:${f.id}`)}</bpmn:outgoing>`);
    L.push(`    </bpmn:${tag}>`);
  }
  for (const f of ir.flows) {
    const name = f.label ? ` name="${escapeXml(f.label)}"` : "";
    L.push(`    <bpmn:sequenceFlow id="${X.get(`f:${f.id}`)}"${name} sourceRef="${X.get(`n:${f.from}`)}" targetRef="${X.get(`n:${f.to}`)}" />`);
  }
  if (ext?.style === "note") {
    ext.notes.forEach((n, i) => {
      L.push(`    <bpmn:textAnnotation id="Note_${i + 1}"><bpmn:text>${escapeXml(n.text)}</bpmn:text></bpmn:textAnnotation>`);
      L.push(`    <bpmn:association id="Assoc_${i + 1}" associationDirection="None" sourceRef="${node(n.nodeId)}" targetRef="Note_${i + 1}" />`);
    });
  }
  if (ext?.style === "lane") {
    // 相手のレーンのタスクは、社内の流れ（シーケンスフロー）にはつながない。関連（点線）で、やり取りする要素と結ぶだけ
    const tasks = ext.lanes.flatMap((l) => l.tasks);
    tasks.forEach((t, i) => L.push(`    <bpmn:task id="Ext_${i + 1}" name="${escapeXml(t.name)}" />`));
    tasks.forEach((t, i) => {
      const [src, dst] = t.contact.direction === "send" ? [node(t.contact.nodeId), `Ext_${i + 1}`] : [`Ext_${i + 1}`, node(t.contact.nodeId)];
      L.push(`    <bpmn:association id="Assoc_${i + 1}" associationDirection="One" sourceRef="${src}" targetRef="${dst}" />`);
    });
  }
  L.push("  </bpmn:process>");
  L.push('  <bpmndi:BPMNDiagram id="Diagram_1">');
  L.push('    <bpmndi:BPMNPlane id="Plane_1" bpmnElement="Collaboration_1">');
  const p = lay.pool;
  L.push(`      <bpmndi:BPMNShape id="Pool_1_di" bpmnElement="Pool_1" isHorizontal="true">${bounds(p.x, p.y, p.w, p.h)}</bpmndi:BPMNShape>`);
  for (const l of lay.lanes) {
    L.push(`      <bpmndi:BPMNShape id="${laneXmlId(l.id)}_di" bpmnElement="${laneXmlId(l.id)}" isHorizontal="true">${bounds(l.x, l.y, l.w, l.h)}</bpmndi:BPMNShape>`);
  }
  for (const n of ir.nodes) {
    const s = lay.shapes.get(n.id)!;
    const id = X.get(`n:${n.id}`)!;
    const extra = n.kind === "xorGateway" ? ' isMarkerVisible="true"' : "";
    const label = n.kind === "task" ? "" : `<bpmndi:BPMNLabel>${bounds(s.cx - 50, s.y + s.h + 4, 100, 28)}</bpmndi:BPMNLabel>`;
    L.push(`      <bpmndi:BPMNShape id="${id}_di" bpmnElement="${id}"${extra}>${bounds(s.x, s.y, s.w, s.h)}${label}</bpmndi:BPMNShape>`);
  }
  for (const f of ir.flows) {
    const id = X.get(`f:${f.id}`)!;
    const pts = lay.edges.get(f.id)!;
    let label = "";
    if (f.label) {
      const [a, c] = [pts[0], pts[1]];
      label = `<bpmndi:BPMNLabel>${bounds(Math.round((a[0] + c[0]) / 2) + 4, Math.round((a[1] + c[1]) / 2) - 20, 70, 16)}</bpmndi:BPMNLabel>`;
    }
    L.push(`      <bpmndi:BPMNEdge id="${id}_di" bpmnElement="${id}">${waypoints(pts)}${label}</bpmndi:BPMNEdge>`);
  }
  if (ext?.style === "note") {
    ext.notes.forEach((n, i) => {
      const b = n.box;
      const s = lay.shapes.get(n.nodeId)!;
      L.push(`      <bpmndi:BPMNShape id="Note_${i + 1}_di" bpmnElement="Note_${i + 1}">${bounds(b.x, b.y, b.w, b.h)}</bpmndi:BPMNShape>`);
      L.push(`      <bpmndi:BPMNEdge id="Assoc_${i + 1}_di" bpmnElement="Assoc_${i + 1}">${waypoints([[s.cx, s.y], [s.cx, b.y + b.h]])}</bpmndi:BPMNEdge>`);
    });
  }
  if (ext?.style === "lane") {
    ext.lanes.forEach((l, i) => {
      const b = l.box;
      L.push(`      <bpmndi:BPMNShape id="ExtLane_${i + 1}_di" bpmnElement="ExtLane_${i + 1}" isHorizontal="true">${bounds(b.x, b.y, b.w, b.h)}</bpmndi:BPMNShape>`);
    });
    ext.lanes.flatMap((l) => l.tasks).forEach((t, i) => {
      const b = t.box;
      L.push(`      <bpmndi:BPMNShape id="Ext_${i + 1}_di" bpmnElement="Ext_${i + 1}">${bounds(b.x, b.y, b.w, b.h)}</bpmndi:BPMNShape>`);
    });
    ext.links.forEach((m, i) => L.push(`      <bpmndi:BPMNEdge id="Assoc_${i + 1}_di" bpmnElement="Assoc_${i + 1}">${waypoints(m.points)}</bpmndi:BPMNEdge>`));
  }
  if (ext?.style === "pool") {
    ext.pools.forEach((q, i) => {
      const b = q.box;
      L.push(`      <bpmndi:BPMNShape id="Participant_ext_${i + 1}_di" bpmnElement="Participant_ext_${i + 1}" isHorizontal="true">${bounds(b.x, b.y, b.w, b.h)}</bpmndi:BPMNShape>`);
    });
    ext.links.forEach((m, i) => {
      // 名前は一番長い区間の中ほどに置く（受け取りの線は向きが逆なので、末尾の区間が要素のすぐそばの短い区間になりうる）
      let [a, c] = [m.points[0], m.points[1]];
      for (let j = 1; j < m.points.length; j++) {
        const [p0, p1] = [m.points[j - 1], m.points[j]];
        if (Math.abs(p1[0] - p0[0]) + Math.abs(p1[1] - p0[1]) > Math.abs(c[0] - a[0]) + Math.abs(c[1] - a[1])) [a, c] = [p0, p1];
      }
      // 同じ要素の線が並ぶときは、名前を縦にずらして重ねない
      const nth = ext.links.slice(0, i).filter((o) => o.contact.nodeId === m.contact.nodeId).length;
      // 横の区間なら、要素から離れる側（要素より上の線なら上、下の線なら下）に置く
      const [lx, ly] =
        a[1] === c[1]
          ? [Math.round((a[0] + c[0]) / 2) - 35, a[1] < lay.shapes.get(m.contact.nodeId)!.cy ? a[1] - 20 : a[1] + 4]
          : [Math.round((a[0] + c[0]) / 2) + 6, Math.round((a[1] + c[1]) / 2) - 8 + (nth % 2 ? 1 : -1) * Math.ceil(nth / 2) * 18];
      const label = m.contact.label ? `<bpmndi:BPMNLabel>${bounds(lx, ly, 70, 16)}</bpmndi:BPMNLabel>` : "";
      L.push(`      <bpmndi:BPMNEdge id="Msg_${i + 1}_di" bpmnElement="Msg_${i + 1}">${waypoints(m.points)}${label}</bpmndi:BPMNEdge>`);
    });
  }
  L.push("    </bpmndi:BPMNPlane>");
  L.push("  </bpmndi:BPMNDiagram>");
  L.push("</bpmn:definitions>");
  return { xml: L.join("\n"), ids: X };
}
