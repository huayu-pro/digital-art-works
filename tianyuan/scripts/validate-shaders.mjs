import { execFileSync } from "node:child_process";
import process from "node:process";
import { URL, fileURLToPath } from "node:url";
import { existsSync, readdirSync } from "node:fs";
import { resolve } from "node:path";

const root = fileURLToPath(new URL("../", import.meta.url));
const shaderDirs = [
  resolve(root, "packages/gpu-optics/src/shaders"),
  resolve(root, "packages/gpu-physics/src/shaders"),
  resolve(root, "packages/gpu-nca/src/shaders"),
  resolve(root, "packages/app-instrument/src/boot"),
  resolve(root, "packages/app-instrument/src/modes"),
];

const files = shaderDirs
  .filter((dir) => existsSync(dir))
  .flatMap((dir) =>
    readdirSync(dir)
      .filter((file) => file.endsWith(".wgsl"))
      .sort()
      .map((file) => resolve(dir, file)),
  );

execFileSync(process.env.CARGO ?? "cargo", ["run", "--quiet", "--package", "shader-lint", "--", ...files], {
  cwd: root,
  stdio: "inherit",
});
