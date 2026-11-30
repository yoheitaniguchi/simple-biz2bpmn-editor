import type { BusinessFlowIR } from "./ir";

// 入力例（架空の業務。要件資料 付録 A）と、それを手で変換した IR。
// Claude を呼ばずに図を見せるためと、テストの正解サンプルとして使う。
export const SAMPLE_TEXT = "顧客から注文が届くと、営業担当が注文内容を確認する。在庫がある場合は倉庫担当へ出荷指示を出し、倉庫担当が梱包して配送業者へ引き渡す。在庫がない場合は営業担当が仕入先へ発注し、入荷後に改めて出荷指示を出す。配送が完了したら、営業担当が顧客へ完了連絡をする。";

// 例の結果（Claude を呼ばずに見せるための、手で作った中間表現）
export const EXAMPLE_IR: BusinessFlowIR = {
  title: "受注から出荷まで",
  actors: [{ id: "sales", name: "営業担当" }, { id: "warehouse", name: "倉庫担当" }],
  nodes: [
    { id: "start", kind: "start", name: "注文が届く", actorId: "sales", description: "顧客から注文が届いたところから始まる。", condition: "", sourceQuote: "顧客から注文が届く", inferred: false },
    { id: "check-order", kind: "task", name: "注文内容を確認する", actorId: "sales", description: "届いた注文の内容を確認する。", condition: "", sourceQuote: "営業担当が注文内容を確認する", inferred: false },
    { id: "stock", kind: "xorGateway", name: "在庫はあるか", actorId: "sales", description: "在庫の有無で、出荷するか仕入先へ発注するかが分かれる。", condition: "在庫の有無", sourceQuote: "在庫がある場合は", inferred: false },
    { id: "ship-order", kind: "task", name: "出荷指示を出す", actorId: "sales", description: "倉庫担当へ出荷を指示する。入荷後にも改めてここを通る。", condition: "", sourceQuote: "倉庫担当へ出荷指示を出し", inferred: false },
    { id: "pack", kind: "task", name: "梱包する", actorId: "warehouse", description: "出荷する商品を梱包する。", condition: "", sourceQuote: "倉庫担当が梱包して", inferred: false },
    { id: "handover", kind: "task", name: "配送業者へ引き渡す", actorId: "warehouse", description: "梱包した商品を配送業者へ引き渡す。", condition: "", sourceQuote: "配送業者へ引き渡す", inferred: false },
    { id: "purchase", kind: "task", name: "仕入先へ発注する", actorId: "sales", description: "在庫がないため、仕入先へ発注する。", condition: "", sourceQuote: "営業担当が仕入先へ発注し", inferred: false },
    { id: "wait", kind: "task", name: "入荷を待つ", actorId: "sales", description: "発注した商品が入荷するまで待つ。誰が待つかは原文にない。", condition: "", sourceQuote: "入荷後に", inferred: true },
    { id: "notify", kind: "task", name: "顧客へ完了連絡をする", actorId: "sales", description: "配送の完了後、顧客へ完了を連絡する。", condition: "", sourceQuote: "営業担当が顧客へ完了連絡をする", inferred: false },
    { id: "end", kind: "end", name: "完了", actorId: "", description: "顧客への完了連絡で終わる。", condition: "", sourceQuote: "", inferred: false }
  ],
  flows: [
    { id: "f1", from: "start", to: "check-order", label: "" },
    { id: "f2", from: "check-order", to: "stock", label: "" },
    { id: "f3", from: "stock", to: "ship-order", label: "在庫あり" },
    { id: "f4", from: "stock", to: "purchase", label: "在庫なし" },
    { id: "f5", from: "ship-order", to: "pack", label: "" },
    { id: "f6", from: "pack", to: "handover", label: "" },
    { id: "f7", from: "purchase", to: "wait", label: "" },
    { id: "f8", from: "wait", to: "ship-order", label: "入荷後" },
    { id: "f9", from: "handover", to: "notify", label: "配送完了" },
    { id: "f10", from: "notify", to: "end", label: "" }
  ],
  uncertainties: [
    { nodeId: "check-order", kind: "ambiguous", detail: "注文内容の確認で、何を確認するかが書かれていない。", question: "注文内容の確認では、具体的に何を確認しますか（品目と数量、納期、支払い条件など）。", sourceQuote: "営業担当が注文内容を確認する" },
    { nodeId: "stock", kind: "missing", detail: "在庫の有無を、誰がいつ確かめるかが書かれていない。", question: "在庫の有無は、誰がどの時点で確かめますか。", sourceQuote: "在庫がある場合は" },
    { nodeId: "wait", kind: "inferred", detail: "入荷を待つ工程は原文にない。入荷をどう知るかも不明。", question: "入荷までの間、注文は誰が管理しますか。入荷したことはどうやって分かりますか。", sourceQuote: "入荷後に" },
    { nodeId: "notify", kind: "missing", detail: "配送の完了を、営業担当がどう知るかが書かれていない。", question: "配送が完了したことは、誰がどの方法で営業担当へ知らせますか。", sourceQuote: "配送が完了したら" },
    { nodeId: "notify", kind: "ambiguous", detail: "完了連絡の手段が書かれていない。", question: "顧客への完了連絡は、メールや電話など何で行いますか。", sourceQuote: "営業担当が顧客へ完了連絡をする" }
  ]
};

// 上の例に、外部の相手とのやり取りを手で足したもの。「例の結果を表示」に使う（S4 では 3 案の描き比べに使った）
export const EXAMPLE_EXT_IR: BusinessFlowIR = {
  ...EXAMPLE_IR,
  externals: [
    { id: "customer", name: "顧客" },
    { id: "carrier", name: "配送業者" },
    { id: "supplier", name: "仕入先" },
  ],
  contacts: [
    { nodeId: "start", externalId: "customer", direction: "receive", label: "注文", sourceQuote: "顧客から注文が届く" },
    { nodeId: "purchase", externalId: "supplier", direction: "send", label: "発注", sourceQuote: "仕入先へ発注し" },
    { nodeId: "wait", externalId: "supplier", direction: "receive", label: "入荷", sourceQuote: "入荷後に" },
    { nodeId: "handover", externalId: "carrier", direction: "send", label: "商品の引き渡し", sourceQuote: "配送業者へ引き渡す" },
    { nodeId: "notify", externalId: "carrier", direction: "receive", label: "配送完了", sourceQuote: "配送が完了したら" },
    { nodeId: "notify", externalId: "customer", direction: "send", label: "完了連絡", sourceQuote: "顧客へ完了連絡をする" },
  ],
};

// Issue #18：外部の相手 4 つのサンプル（samples.ts の ext4）を手で変換した IR。配置の込み合いのテストに使う
const T = (id: string, name: string, actorId: string, sourceQuote: string, kind = "task"): BusinessFlowIR["nodes"][number] => ({ id, kind, name, actorId, description: "", condition: "", sourceQuote, inferred: false });
export const EXT4_IR: BusinessFlowIR = {
  title: "通信販売の受注",
  actors: [{ id: "order", name: "受注担当" }, { id: "buyer", name: "購買担当" }, { id: "warehouse", name: "倉庫担当" }],
  nodes: [
    T("start", "注文が届く", "order", "顧客から注文がウェブで届く", "start"),
    T("credit", "与信の確認を依頼する", "order", "受注担当が決済代行会社へ与信の確認を依頼し"),
    T("stock", "在庫を確認する", "order", "受注担当が在庫を確認し"),
    T("has-stock", "在庫はあるか", "order", "在庫がない場合は", "xorGateway"),
    T("purchase", "仕入先へ発注する", "buyer", "購買担当が仕入先へ発注し"),
    T("arrive", "商品を倉庫担当へ渡す", "buyer", "仕入先から商品が届いたら倉庫担当へ渡す"),
    T("pack", "梱包する", "warehouse", "倉庫担当が梱包して"),
    T("pickup", "集荷を依頼する", "warehouse", "運送会社へ集荷を依頼する"),
    T("thanks", "お礼のメールを送る", "order", "受注担当が顧客へお礼のメールを送る"),
    T("end", "完了", "order", "", "end"),
  ],
  flows: [
    { id: "f1", from: "start", to: "credit", label: "" },
    { id: "f2", from: "credit", to: "stock", label: "" },
    { id: "f3", from: "stock", to: "has-stock", label: "" },
    { id: "f4", from: "has-stock", to: "pack", label: "在庫あり" },
    { id: "f5", from: "has-stock", to: "purchase", label: "在庫なし" },
    { id: "f6", from: "purchase", to: "arrive", label: "" },
    { id: "f7", from: "arrive", to: "pack", label: "" },
    { id: "f8", from: "pack", to: "pickup", label: "" },
    { id: "f9", from: "pickup", to: "thanks", label: "配達完了" },
    { id: "f10", from: "thanks", to: "end", label: "" },
  ],
  uncertainties: [],
  externals: [
    { id: "customer", name: "顧客" },
    { id: "payment", name: "決済代行会社" },
    { id: "supplier", name: "仕入先" },
    { id: "carrier", name: "運送会社" },
  ],
  contacts: [
    { nodeId: "start", externalId: "customer", direction: "receive", label: "注文", sourceQuote: "顧客から注文がウェブで届く" },
    { nodeId: "credit", externalId: "payment", direction: "send", label: "与信の確認の依頼", sourceQuote: "決済代行会社へ与信の確認を依頼し" },
    { nodeId: "credit", externalId: "payment", direction: "receive", label: "与信の結果", sourceQuote: "結果の連絡を受ける" },
    { nodeId: "purchase", externalId: "supplier", direction: "send", label: "発注", sourceQuote: "購買担当が仕入先へ発注し" },
    { nodeId: "arrive", externalId: "supplier", direction: "receive", label: "商品", sourceQuote: "仕入先から商品が届いたら" },
    { nodeId: "pickup", externalId: "carrier", direction: "send", label: "集荷の依頼", sourceQuote: "運送会社へ集荷を依頼する" },
    { nodeId: "thanks", externalId: "carrier", direction: "receive", label: "配達完了の連絡", sourceQuote: "運送会社から配達完了の連絡が届いたら" },
    { nodeId: "thanks", externalId: "customer", direction: "send", label: "お礼のメール", sourceQuote: "受注担当が顧客へお礼のメールを送る" },
  ],
};
