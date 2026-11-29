// 構造化の指示文。正は docs/prompt/ にあり、ビルドのときに取り込む（要件資料 K-11）。
import template from "../../docs/prompt/structuring-v1.md?raw";

export const PROMPT_VERSION = "1";
const PLACEHOLDER = "{{SOURCE_TEXT}}";

export function buildPrompt(sourceText: string): string {
  // 原文に "$&" などが含まれても置換の特殊記号として解釈されないよう、関数で置き換える
  return template.replace(PLACEHOLDER, () => sourceText);
}
