// 中間表現（IR）の型。要件資料 §6。AI とアプリの契約。
// S1 では artifacts（FR-18）を扱わない（K-6 の判断で MVP では任意項目）。

export const NODE_KINDS = ["start", "end", "task", "xorGateway"] as const;
export type NodeKind = (typeof NODE_KINDS)[number];

export type Actor = { id: string; name: string };

export type FlowNode = {
  id: string;
  kind: string; // 検証前は任意の文字列。検証で NODE_KINDS のどれかであることを確かめる
  name: string;
  actorId: string;
  description: string;
  condition: string;
  sourceQuote: string;
  inferred: boolean;
};

export type FlowEdge = { id: string; from: string; to: string; label: string };

export type Uncertainty = {
  nodeId: string;
  kind: string;
  detail: string;
  question: string;
  sourceQuote: string;
};

/** S4（V-8）：社内の担当ではない相手（顧客・配送業者・仕入先など） */
export type External = { id: string; name: string };

export const CONTACT_DIRECTIONS = ["send", "receive"] as const;

/** S4（V-8）：ノードと外部の相手とのやり取り。send＝こちらから相手へ、receive＝相手からこちらへ */
export type Contact = {
  nodeId: string;
  externalId: string;
  direction: string; // 検証前は任意の文字列。検証で CONTACT_DIRECTIONS のどれかであることを確かめる
  label: string;
  sourceQuote: string;
};

export type BusinessFlowIR = {
  title: string;
  actors: Actor[];
  nodes: FlowNode[];
  flows: FlowEdge[];
  uncertainties: Uncertainty[];
  /** 外部の相手（K-7、指示文 v2 から）。v1 の応答には無い */
  externals?: External[];
  /** 外部の相手とのやり取り（K-7、指示文 v2 から）。v1 の応答には無い */
  contacts?: Contact[];
};
