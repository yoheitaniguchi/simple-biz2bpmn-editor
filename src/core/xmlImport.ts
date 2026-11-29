import { BpmnModdle } from "bpmn-moddle";
import type { BusinessFlowIR, FlowNode } from "./ir";

// S3：Claude が直接書いた BPMN XML を読み、IR の形に直す。
// IR に直すことで、IR 経由と同じ検証（validate）と配置（layout）にかけられる（比べる物差しをそろえる）。
// XML には推定（inferred）と不明点（uncertainties）を書く場所がないので、どちらも空になる。
// 図の座標（DI）があれば、その位置を DiagramShapes として別に返す（崩れの判定に使う）。

type El = {
  $type: string;
  id?: string;
  name?: string;
  documentation?: { text?: string }[];
  sourceRef?: { id?: string };
  targetRef?: { id?: string };
  flowElements?: El[];
  laneSets?: { lanes?: { id?: string; name?: string; flowNodeRef?: { id?: string }[] }[] }[];
  rootElements?: El[];
  diagrams?: { plane?: { planeElement?: DiEl[] } }[];
  $instanceOf?: (t: string) => boolean;
};
type DiEl = { $type: string; bpmnElement?: { id?: string; $type?: string }; bounds?: Box; waypoint?: { x: number; y: number }[] };
export type Box = { x: number; y: number; width: number; height: number };

/** 図の座標（DI）。キーは XML の要素の id */
export type DiagramShapes = { shapes: Map<string, Box>; edges: Map<string, { x: number; y: number }[]>; lanes: Map<string, Box> };

export type XmlImport = {
  ir: BusinessFlowIR;
  /** 図の座標。XML に無ければ null */
  di: DiagramShapes | null;
  /** 読み込みでの注意（参照の解決ができなかった、など） */
  warnings: string[];
};

const KIND: Record<string, string> = {
  "bpmn:StartEvent": "start",
  "bpmn:EndEvent": "end",
  "bpmn:ExclusiveGateway": "xorGateway",
};

function kindOf(e: El): string {
  if (KIND[e.$type]) return KIND[e.$type];
  // 指示文では bpmn:task だけを許しているが、userTask などの作業はタスクとして扱う
  if (e.$instanceOf?.("bpmn:Activity") && !e.$instanceOf?.("bpmn:SubProcess")) return "task";
  // それ以外（並行ゲートウェイ、中間イベントなど）は種類名のまま残し、検証で「対応していない種類」として扱う
  return e.$type;
}

/** 応答から XML 文書の部分を取り出す。コードブロックや前置きが付いていても拾う */
export function extractXml(text: string): string {
  const start = text.search(/<\?xml|<([A-Za-z_][\w.-]*:)?definitions[\s>]/);
  if (start < 0) throw new Error("応答の中に BPMN の XML が見つかりません。");
  const rest = text.slice(start);
  const end = rest.search(/<\/([A-Za-z_][\w.-]*:)?definitions\s*>/);
  if (end < 0) throw new Error("BPMN の XML が途中で切れています（definitions の終わりがありません）。");
  const close = rest.slice(end).indexOf(">");
  return rest.slice(0, end + close + 1);
}

export async function xmlToIr(xml: string): Promise<XmlImport> {
  const moddle = new BpmnModdle();
  let parsed: { rootElement: El; warnings: { message: string }[]; references: { element: El; property: string; id: string }[] };
  try {
    parsed = (await moddle.fromXML(xml)) as unknown as typeof parsed;
  } catch (e) {
    throw new Error("BPMN の XML を読めません：" + (e instanceof Error ? e.message.split("\n")[0] : String(e)), { cause: e });
  }
  const warnings = parsed.warnings.map((w) => w.message.split("\n")[0]);
  const roots = parsed.rootElement.rootElements ?? [];
  const processes = roots.filter((r) => r.$type === "bpmn:Process");
  if (!processes.length) throw new Error("BPMN の XML にプロセス（bpmn:process）がありません。");
  if (processes.length > 1) warnings.push(`プロセスが ${processes.length} つあります。最初の 1 つだけを読みました。`);
  const proc = processes[0];

  // 解決できなかった参照（存在しない id を指すフロー）も、id を残して検証で「参照切れ」として出す
  const unresolved = new Map<El, Map<string, string>>();
  for (const r of parsed.references) {
    if (!unresolved.has(r.element)) unresolved.set(r.element, new Map());
    unresolved.get(r.element)!.set(r.property, r.id);
  }
  const refId = (e: El, prop: "sourceRef" | "targetRef"): string => e[prop]?.id ?? unresolved.get(e)?.get(`bpmn:${prop}`) ?? "";

  const actorOf = new Map<string, string>();
  const actors: BusinessFlowIR["actors"] = [];
  for (const ls of proc.laneSets ?? []) {
    for (const lane of ls.lanes ?? []) {
      const id = lane.id ?? "";
      actors.push({ id, name: lane.name ?? "" });
      for (const ref of lane.flowNodeRef ?? []) if (ref.id) actorOf.set(ref.id, id);
    }
  }

  const nodes: FlowNode[] = [];
  const flows: BusinessFlowIR["flows"] = [];
  for (const e of proc.flowElements ?? []) {
    const id = e.id ?? "";
    if (e.$type === "bpmn:SequenceFlow") {
      flows.push({ id, from: refId(e, "sourceRef"), to: refId(e, "targetRef"), label: e.name ?? "" });
      continue;
    }
    const quote = (e.documentation ?? []).map((d) => d.text ?? "").join("").trim();
    nodes.push({
      id,
      kind: kindOf(e),
      name: e.name ?? "",
      actorId: actorOf.get(id) ?? "",
      description: "",
      condition: "",
      sourceQuote: quote,
      inferred: false,
    });
  }

  const title = proc.name || roots.find((r) => r.$type === "bpmn:Collaboration")?.name || "業務フロー";
  return { ir: { title, actors, nodes, flows, uncertainties: [] }, di: readDi(parsed.rootElement), warnings };
}

function readDi(defs: El): DiagramShapes | null {
  const planeEls = defs.diagrams?.[0]?.plane?.planeElement ?? [];
  if (!planeEls.length) return null;
  const di: DiagramShapes = { shapes: new Map(), edges: new Map(), lanes: new Map() };
  for (const p of planeEls) {
    const id = p.bpmnElement?.id;
    if (!id) continue;
    if (p.$type === "bpmndi:BPMNShape" && p.bounds) {
      const t = p.bpmnElement?.$type;
      if (t === "bpmn:Lane") di.lanes.set(id, p.bounds);
      else if (t !== "bpmn:Participant") di.shapes.set(id, p.bounds);
    }
    if (p.$type === "bpmndi:BPMNEdge") di.edges.set(id, p.waypoint ?? []);
  }
  return di;
}
