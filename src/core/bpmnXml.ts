import type { BusinessFlowIR } from "./ir";
import { NO_ACTOR, type Layout } from "./layout";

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

export function toBpmnXml(ir: BusinessFlowIR, lay: Layout): { xml: string; ids: Map<string, string> } {
  const X = xmlIds(ir);
  const L: string[] = [];
  L.push('<?xml version="1.0" encoding="UTF-8"?>');
  L.push(
    '<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI" id="Definitions_1" targetNamespace="http://bpmn.io/schema/bpmn">',
  );
  L.push('  <bpmn:collaboration id="Collaboration_1">');
  L.push(`    <bpmn:participant id="Pool_1" name="${escapeXml(ir.title)}" processRef="Process_1" />`);
  L.push("  </bpmn:collaboration>");
  L.push('  <bpmn:process id="Process_1" isExecutable="false">');
  L.push('    <bpmn:laneSet id="LaneSet_1">');
  for (const l of lay.lanes) {
    L.push(`      <bpmn:lane id="${laneXmlId(l.id)}" name="${escapeXml(l.name)}">`);
    for (const n of ir.nodes) if (lay.lane.get(n.id) === l.id) L.push(`        <bpmn:flowNodeRef>${X.get(`n:${n.id}`)}</bpmn:flowNodeRef>`);
    L.push("      </bpmn:lane>");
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
    const wps = pts.map(([x, y]) => `<di:waypoint x="${x}" y="${y}" />`).join("");
    L.push(`      <bpmndi:BPMNEdge id="${id}_di" bpmnElement="${id}">${wps}${label}</bpmndi:BPMNEdge>`);
  }
  L.push("    </bpmndi:BPMNPlane>");
  L.push("  </bpmndi:BPMNDiagram>");
  L.push("</bpmn:definitions>");
  return { xml: L.join("\n"), ids: X };
}
