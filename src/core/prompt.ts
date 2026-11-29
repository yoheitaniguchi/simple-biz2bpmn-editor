// 構造化の指示文。正は docs/prompt/ にあり、ビルドのときに取り込む（要件資料 K-11）。
import template from "../../docs/prompt/structuring-v1.md?raw";
import xmlTemplate from "../../docs/prompt/structuring-xml-v1.md?raw";
import extTemplate from "../../docs/prompt/structuring-ext-v1.md?raw";

export const PROMPT_VERSION = "1";
/** XML 直接生成（S3 の比較用）の指示文の版 */
export const XML_PROMPT_VERSION = "xml-1";
const PLACEHOLDER = "{{SOURCE_TEXT}}";

/** 構造化の方式（S3）。ir＝今の方式、xml＝XML 直接（座標なし・配置はアプリ）、xml-di＝XML 直接（座標も Claude） */
export const METHODS = ["ir", "xml", "xml-di"] as const;
export type Method = (typeof METHODS)[number];
export const METHOD_JA: Record<Method, string> = { ir: "IR 経由", xml: "XML 直接（座標なし）", "xml-di": "XML 直接（座標つき）" };

const DI_RULE: Record<"xml" | "xml-di", string> = {
  xml: "9. 図の座標（bpmndi:BPMNDiagram）は書かない。配置はアプリが決める。",
  "xml-di":
    "9. 図の座標も書く。bpmn:collaboration と bpmn:participant（processRef でプロセスを指す）を 1 つ作り、bpmndi:BPMNDiagram と bpmndi:BPMNPlane の中に、参加者・各レーン・各要素の bpmndi:BPMNShape（dc:Bounds つき）と、各フローの bpmndi:BPMNEdge（di:waypoint を 2 つ以上）を書く。名前空間は bpmndi（http://www.omg.org/spec/BPMN/20100524/DI）、dc（http://www.omg.org/spec/DD/20100524/DC）、di（http://www.omg.org/spec/DD/20100524/DI）を使う。レーンは横長の帯として上から下へ並べ、要素は左から右へ流れの順に置き、要素どうしを重ねない。要素は自分の担当のレーンの中に置く。",
};

// 原文に "$&" などが含まれても置換の特殊記号として解釈されないよう、関数で置き換える
const fill = (t: string, sourceText: string): string => t.replace(PLACEHOLDER, () => sourceText);

export function buildPrompt(sourceText: string, method: Method = "ir"): string {
  if (method === "ir") return fill(template, sourceText);
  return fill(xmlTemplate.replace("{{DI_RULE}}", () => DI_RULE[method]), sourceText);
}

export const promptVersionOf = (method: Method): string => (method === "ir" ? PROMPT_VERSION : `${XML_PROMPT_VERSION}${method === "xml-di" ? "-di" : ""}`);

/** S4 の試行：外部の相手とやり取りも取り出す指示文の版 */
export const EXT_PROMPT_VERSION = "ext-1";
export const buildExternalsPrompt = (sourceText: string): string => fill(extTemplate, sourceText);
