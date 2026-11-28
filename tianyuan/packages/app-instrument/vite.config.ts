import { basename, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build as viteBuild, defineConfig, type Plugin } from "vite";

const INSTRUMENT_ROOT = fileURLToPath(new URL(".", import.meta.url));
const SHARED_ABI_ENTRY = resolve(INSTRUMENT_ROOT, "../shared-abi/src/index.ts");

function audioWorkletBundlerPlugin(): Plugin {
  const workletPattern =
    /new URL\(\s*["'](\.\/(?:fdtdWorklet|micCaptureWorklet)\.ts)["']\s*,\s*import\.meta\.url\s*\)\.href/g;
  const cachedSourceByEntry = new Map<string, string>();

  return {
    name: "tianyuan-audioworklet-bundler",
    apply: "build",
    enforce: "pre",
    async transform(code, id) {
      if (!code.includes("Worklet.ts")) return null;
      const matches = Array.from(code.matchAll(workletPattern));
      if (matches.length === 0) return null;

      const sourceDir = dirname(id.split("?")[0] ?? id);
      let nextCode = code;
      for (const match of matches) {
        const relPath = match[1];
        if (!relPath) continue;
        const entryAbs = resolve(sourceDir, relPath);
        let bundledJs = cachedSourceByEntry.get(entryAbs);
        if (bundledJs === undefined) {
          const result = await viteBuild({
            configFile: false,
            logLevel: "silent",
            resolve: {
              alias: {
                "@tianyuan/shared-abi": SHARED_ABI_ENTRY,
              },
            },
            build: {
              write: false,
              emptyOutDir: false,
              minify: true,
              target: "es2022",
              lib: {
                entry: entryAbs,
                formats: ["es"],
                fileName: () => "worklet.js",
              },
              rollupOptions: {
                output: {
                  inlineDynamicImports: true,
                },
              },
            },
          });
          const outputs = Array.isArray(result) ? result : [result];
          const first = outputs[0];
          const chunk =
            first && "output" in first
              ? first.output.find((item) => item.type === "chunk")
              : undefined;
          if (!chunk || chunk.type !== "chunk") {
            throw new Error(`Failed to bundle AudioWorklet entry: ${entryAbs}`);
          }
          bundledJs = chunk.code;
          cachedSourceByEntry.set(entryAbs, bundledJs);
        }

        const assetRef = this.emitFile({
          type: "asset",
          name: basename(entryAbs).replace(/\.ts$/, ".js"),
          source: bundledJs,
        });
        nextCode = nextCode.replace(match[0], `import.meta.ROLLUP_FILE_URL_${assetRef}`);
      }

      return { code: nextCode, map: null };
    },
  };
}

export const crossOriginIsolationHeaders = Object.freeze({
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
});

export default defineConfig({
  root: INSTRUMENT_ROOT,
  plugins: [audioWorkletBundlerPlugin()],
  server: {
    headers: crossOriginIsolationHeaders,
    fs: {
      allow: [".."],
    },
  },
  preview: {
    headers: crossOriginIsolationHeaders,
  },
  worker: {
    format: "es",
  },
  build: {
    target: "es2022",
    sourcemap: true,
  },
});