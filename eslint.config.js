import js from "@eslint/js";
import tseslint from "typescript-eslint";
import globals from "globals";

// アプリが外部と通信しないこと・入力を HTML として挿入しないことを、構文の制限で守る（taskmanagement_tool_poc と同じ考え方）。
// 保存（localStorage など）は、保存先の差し替え口の実装（src/app/storage-local.ts）でだけ使う（S2）。
const NETWORK_APIS = ["fetch", "XMLHttpRequest", "WebSocket", "EventSource"];
const STORAGE_APIS = ["localStorage", "sessionStorage", "indexedDB"];
const HTML_SINKS = ["innerHTML", "outerHTML", "insertAdjacentHTML"];

export default tseslint.config(
  { ignores: ["dist", "dist-artifact", "coverage", "node_modules"] },
  {
    files: ["**/*.{ts,js,mjs}"],
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    languageOptions: { ecmaVersion: 2022, globals: globals.browser },
    rules: {
      "@typescript-eslint/no-unused-vars": "off",
      "@typescript-eslint/no-explicit-any": "error",
      "no-eval": "error",
      "no-implied-eval": "error",
      "no-new-func": "error",
      "no-restricted-globals": [
        "error",
        ...[...NETWORK_APIS, ...STORAGE_APIS].map((name) => ({ name, message: `${name} は使わない（外部と通信しない・保存は src/app/storage-*.ts の差し替え口で行う）` })),
      ],
      "no-restricted-properties": [
        "error",
        ...[...HTML_SINKS, ...STORAGE_APIS, "sendBeacon"].map((property) => ({ property, message: `${property} は使わない（入力値はテキストとして表示する）` })),
      ],
    },
  },
  {
    // Web 版の保存先の実装だけは localStorage を使ってよい。通信と HTML の挿入の禁止はそのまま
    files: ["src/app/storage-local.ts"],
    rules: {
      "no-restricted-globals": ["error", ...NETWORK_APIS.map((name) => ({ name, message: `${name} は使わない（外部と通信しない）` }))],
      "no-restricted-properties": [
        "error",
        ...[...HTML_SINKS, "sendBeacon"].map((property) => ({ property, message: `${property} は使わない` })),
        ...["sessionStorage", "indexedDB"].map((property) => ({ property, message: `${property} は使わない（保存は localStorage だけ）` })),
      ],
    },
  },
  {
    // 設定ファイル・ビルド用のスクリプト・テストは Node.js で動く
    files: ["*.{ts,js,mjs}", "scripts/**/*.{js,mjs}", "src/**/*.test.ts"],
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
  },
);
