import { NODE_KINDS, type BusinessFlowIR, type FlowEdge, type FlowNode } from "./ir";

// IR の検証。要件資料 §5.2（2026-11-29 に Issue #1 の指摘を反映した版）。
// エラーがあれば図を描かない。警告は図を描いたうえで知らせる。

export type ValidationResult = {
  errors: string[];
  warnings: string[];
  /** 根拠の引用が原文に見つからない（または無い）ノードの id */
  issueNodes: Set<string>;
};

/** 引用の照合に使う正規化。空白（全角を含む）と改行を取り除く */
export const squash = (t: string): string => t.replace(/[\s\u3000]/g, "");

export function quoteExists(quote: string, sourceText: string): boolean {
  const q = squash(quote);
  return q.length > 0 && squash(sourceText).includes(q);
}

export function validate(ir: BusinessFlowIR, sourceText: string): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const issueNodes = new Set<string>();
  const nodeById = new Map<string, FlowNode>();

  for (const n of ir.nodes) {
    if (!n.id) errors.push(`id のないノードがあります（${n.name || "名前なし"}）。`);
    else if (nodeById.has(n.id)) errors.push(`ノードの id「${n.id}」が重複しています。`);
    else nodeById.set(n.id, n);
    if (!(NODE_KINDS as readonly string[]).includes(n.kind)) errors.push(`ノード「${n.id}」の種類「${n.kind}」は扱えません。`);
  }
  const actorIds = new Set<string>();
  for (const a of ir.actors) {
    if (actorIds.has(a.id)) errors.push(`担当の id「${a.id}」が重複しています。`);
    actorIds.add(a.id);
  }
  const starts = ir.nodes.filter((n) => n.kind === "start");
  const ends = ir.nodes.filter((n) => n.kind === "end");
  if (starts.length !== 1) errors.push(`開始イベントは 1 つ必要です（今は ${starts.length} 個）。`);
  if (ends.length < 1) errors.push("終了イベントが 1 つもありません。");

  const out = new Map<string, FlowEdge[]>();
  const inc = new Map<string, FlowEdge[]>();
  for (const id of nodeById.keys()) {
    out.set(id, []);
    inc.set(id, []);
  }
  const flowIds = new Set<string>();
  for (const f of ir.flows) {
    if (!f.id) errors.push(`id のないフローがあります（${f.from} → ${f.to}）。`);
    else if (flowIds.has(f.id)) errors.push(`フローの id「${f.id}」が重複しています。`);
    flowIds.add(f.id);
    if (!nodeById.has(f.from) || !nodeById.has(f.to)) {
      errors.push(`フロー「${f.id}」の参照先（${f.from} → ${f.to}）がありません。`);
      continue;
    }
    out.get(f.from)!.push(f);
    inc.get(f.to)!.push(f);
  }

  for (const n of nodeById.values()) {
    const o = out.get(n.id)!;
    const i = inc.get(n.id)!;
    if (n.kind === "start" && i.length) errors.push(`開始イベント「${n.name}」に入るフローがあります。`);
    if (n.kind === "end" && o.length) errors.push(`終了イベント「${n.name}」から出るフローがあります。`);
    if (n.kind !== "end" && !o.length) warnings.push(`「${n.name}」から先へ進むフローがありません（行き止まり）。`);
    if (n.kind === "xorGateway" && o.length < 2 && i.length < 2) warnings.push(`分岐「${n.name}」から出るフローが 2 本未満です。`);
    if (n.kind === "xorGateway" && o.length >= 2 && o.some((f) => !f.label)) warnings.push(`分岐「${n.name}」に、条件のラベルがないフローがあります。`);
    if (n.kind === "task" && !n.actorId) warnings.push(`タスク「${n.name}」の担当が決まっていません。`);
    if (n.actorId && !actorIds.has(n.actorId)) warnings.push(`「${n.name}」の担当「${n.actorId}」が担当の一覧にありません。`);
    if (n.kind === "task" && !n.sourceQuote) {
      warnings.push(`タスク「${n.name}」に根拠の引用がありません。`);
      issueNodes.add(n.id);
    }
    if (n.sourceQuote && !quoteExists(n.sourceQuote, sourceText)) {
      warnings.push(`「${n.name}」の根拠の引用「${n.sourceQuote}」が原文に見つかりません（言い換えや創作の可能性）。`);
      issueNodes.add(n.id);
    }
  }

  // 開始から到達できるか、終了へたどり着けるか
  if (starts.length === 1 && nodeById.get(starts[0].id) === starts[0]) {
    const reach = walk([starts[0].id], (id) => out.get(id)!.map((f) => f.to));
    const back = walk(
      ends.filter((e) => nodeById.get(e.id) === e).map((e) => e.id),
      (id) => inc.get(id)!.map((f) => f.from),
    );
    for (const n of nodeById.values()) {
      if (!reach.has(n.id)) warnings.push(`「${n.name}」へは開始から到達できません。`);
      else if (n.kind !== "end" && !back.has(n.id)) warnings.push(`「${n.name}」から終了イベントへたどり着けません。`);
    }
  }

  for (const u of ir.uncertainties) {
    if (u.nodeId && !nodeById.has(u.nodeId)) warnings.push(`不明点の参照先「${u.nodeId}」がありません。`);
  }
  for (const n of nodeById.values()) {
    if (n.inferred && !ir.uncertainties.some((u) => u.nodeId === n.id && u.kind === "inferred")) warnings.push(`推定のノード「${n.name}」に、理由を書いた不明点がありません。`);
  }
  return { errors, warnings, issueNodes };
}

function walk(seeds: string[], next: (id: string) => string[]): Set<string> {
  const seen = new Set(seeds);
  const stack = [...seeds];
  while (stack.length) {
    for (const to of next(stack.pop()!)) {
      if (!seen.has(to)) {
        seen.add(to);
        stack.push(to);
      }
    }
  }
  return seen;
}
