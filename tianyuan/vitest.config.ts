import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { defineConfig } from "vitest/config";

const rootDir = fileURLToPath(new URL(".", import.meta.url));

const workspacePackages = [
  "shared-abi",
  "vm-tianyuan16",
  "gpu-optics",
  "gpu-physics",
  "gpu-nca",
  "sim-wasm",
  "audio-fdtd",
  "formal-lang",
  "host-bus",
  "perception",
  "edge-fabric",
] as const;

const alias = Object.fromEntries(
  workspacePackages.map((name) => [
    `@tianyuan/${name}`,
    name === "vm-tianyuan16" || name === "sim-wasm"
      ? resolve(rootDir, `packages/${name}/ts/index.ts`)
      : resolve(rootDir, `packages/${name}/src/index.ts`),
  ]),
);

export default defineConfig({
  resolve: { alias },
  test: {
    include: ["packages/**/tests/**/*.test.ts", "tests/**/*.test.ts"],
    exclude: ["tests/e2e/**", "**/node_modules/**", "**/pkg/**"],
    environment: "node",
    testTimeout: 30_000,
    hookTimeout: 30_000,
    sequence: {
      concurrent: false,
    },
  },
});