import { defineConfig } from "vitest/config";

export default defineConfig({
  // GitHub Pages の PR プレビューでは、配信先のパスを BASE_PATH で渡す
  base: process.env.BASE_PATH ?? "./",
  build: { outDir: "dist" },
  test: {
    include: ["src/**/*.test.ts", "scripts/**/*.test.mjs"],
    // 雛形の段階ではテストがまだない。テストのファイルができたら、この設定は外してよい
    passWithNoTests: true,
  },
});
