import { execSync } from "node:child_process";
import { defineConfig } from "vitest/config";

// ビルドしたコミットの短い番号。画面に出して、どの版が動いているかを分かるようにする（Issue #2 の完了条件②）。
// CI では GITHUB_SHA を使う（PR のビルドではマージ用のコミットになる点に注意）。
function commit(): string {
  const fromEnv = process.env.COMMIT_SHA ?? process.env.GITHUB_SHA;
  if (fromEnv) return fromEnv.slice(0, 7);
  try {
    const sha = execSync("git rev-parse --short=7 HEAD", { encoding: "utf8" }).trim();
    const dirty = execSync("git status --porcelain", { encoding: "utf8" }).trim() !== "";
    return dirty ? `${sha}+未コミットの変更` : sha;
  } catch {
    return "不明";
  }
}

export default defineConfig(({ mode }) => {
  const artifact = mode === "artifact";
  return {
    // GitHub Pages の PR プレビューでは、配信先のパスを BASE_PATH で渡す
    base: artifact ? "./" : (process.env.BASE_PATH ?? "./"),
    define: {
      __COMMIT__: JSON.stringify(commit()),
      __BUILD_TARGET__: JSON.stringify(artifact ? "artifact" : "web"),
    },
    build: artifact
      ? {
          // Artifact 用：あとで scripts/inline-artifact.mjs が 1 つの HTML にまとめる
          outDir: "dist-artifact",
          assetsInlineLimit: Number.MAX_SAFE_INTEGER,
          cssCodeSplit: false,
          modulePreload: false,
        }
      : { outDir: "dist" },
    test: {
      include: ["src/**/*.test.ts", "scripts/**/*.test.mjs"],
    },
  };
});
