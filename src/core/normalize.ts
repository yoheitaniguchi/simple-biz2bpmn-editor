import type { BusinessFlowIR } from "./ir";

// AI の出力（形が保証されない）を、アプリが扱う IR の形に揃える。
// 欠けた項目は空文字・空配列で埋める。中身の正しさは validate で確かめる。

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === "string" ? v : v == null ? "" : String(v));
const recs = (v: unknown): Rec[] => (Array.isArray(v) ? v.filter(isRec) : []);

export function normalizeIr(raw: unknown): BusinessFlowIR {
  const r: Rec = isRec(raw) ? raw : {};
  const ir: BusinessFlowIR = {
    title: str(r.title) || "業務フロー",
    actors: recs(r.actors).map((a) => ({ id: str(a.id), name: str(a.name) })),
    nodes: recs(r.nodes).map((n) => ({
      id: str(n.id),
      kind: str(n.kind),
      name: str(n.name),
      actorId: str(n.actorId),
      description: str(n.description),
      condition: str(n.condition),
      sourceQuote: str(n.sourceQuote),
      inferred: n.inferred === true,
    })),
    flows: recs(r.flows).map((f) => ({ id: str(f.id), from: str(f.from), to: str(f.to), label: str(f.label) })),
    uncertainties: recs(r.uncertainties).map((u) => ({
      nodeId: str(u.nodeId),
      kind: str(u.kind),
      detail: str(u.detail),
      question: str(u.question),
      sourceQuote: str(u.sourceQuote),
    })),
  };
  // 外部の相手（指示文 v2 から）。応答に無ければ付けない（指示文 v1 の結果と同じ形のままにする）
  if (Array.isArray(r.externals)) ir.externals = recs(r.externals).map((e) => ({ id: str(e.id), name: str(e.name) }));
  if (Array.isArray(r.contacts)) {
    ir.contacts = recs(r.contacts).map((c) => ({
      nodeId: str(c.nodeId),
      externalId: str(c.externalId),
      direction: str(c.direction),
      label: str(c.label),
      sourceQuote: str(c.sourceQuote),
    }));
  }
  return ir;
}
