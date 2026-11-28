import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServer, type ViteDevServer } from "vite";
import viteConfig, { crossOriginIsolationHeaders } from "../packages/app-instrument/vite.config";

let server: ViteDevServer;
let baseUrl: string;

beforeAll(async () => {
  server = await createServer({
    ...viteConfig,
    configFile: false,
    root: fileURLToPath(new URL("../packages/app-instrument", import.meta.url)),
    logLevel: "error",
    server: {
      ...viteConfig.server,
      host: "127.0.0.1",
      port: 0,
      strictPort: false,
    },
  });
  await server.listen();
  const address = server.httpServer?.address();
  if (!address || typeof address === "string") {
    throw new Error("Vite did not expose a TCP address");
  }
  baseUrl = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
  await server.close();
});

describe("cross-origin isolation headers", () => {
  it("serves COOP and COEP from the real Vite server", async () => {
    const response = await fetch(baseUrl);
    expect(response.ok).toBe(true);
    expect(response.headers.get("cross-origin-opener-policy")).toBe("same-origin");
    expect(response.headers.get("cross-origin-embedder-policy")).toBe("require-corp");
    expect(crossOriginIsolationHeaders).toEqual({
      "Cross-Origin-Opener-Policy": "same-origin",
      "Cross-Origin-Embedder-Policy": "require-corp",
    });
  });
});