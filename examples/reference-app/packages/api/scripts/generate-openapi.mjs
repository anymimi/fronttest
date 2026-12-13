import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const apiDir = path.resolve(__dirname, "..");
const outputPath = path.join(apiDir, "openapi.json");

async function loadOpenApiModule() {
  const requireFromHere = createRequire(import.meta.url);
  const vitestEntry = requireFromHere.resolve("vitest", { paths: [apiDir] });
  const requireFromVitest = createRequire(vitestEntry);
  const viteEntry = requireFromVitest.resolve("vite");
  const vite = await import(pathToFileURL(viteEntry).href);

  const server = await vite.createServer({
    root: apiDir,
    configFile: false,
    logLevel: "silent",
    server: { middlewareMode: true },
    appType: "custom",
  });

  try {
    return await server.ssrLoadModule(path.join(apiDir, "src/openapi.ts"));
  } finally {
    await server.close();
  }
}

async function main() {
  const mod = await loadOpenApiModule();
  if (typeof mod.serializeOpenApiDocument !== "function") {
    throw new Error("Expected serializeOpenApiDocument() export from src/openapi.ts");
  }
  const serialized = mod.serializeOpenApiDocument();
  fs.writeFileSync(outputPath, serialized, "utf8");
  process.stdout.write(`Wrote ${outputPath} (${Buffer.byteLength(serialized, "utf8")} bytes)\n`);
}

await main();
