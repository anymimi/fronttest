import fs from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  OPENAPI_VERSION,
  buildOpenApiDocument,
  serializeOpenApiDocument,
} from "../openapi.js";
import { createApiServer } from "../server.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const openApiFilePath = path.resolve(__dirname, "../../openapi.json");

async function listenEphemeral(server: Server): Promise<string> {
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const addr = server.address() as AddressInfo;
  return `http://127.0.0.1:${addr.port}`;
}

async function closeServer(server: Server): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
}

describe("OpenAPI 3.1 single-source-of-truth & drift guard", () => {
  it("builds a valid OpenAPI 3.1.0 document covering all API routes and component schemas", () => {
    const doc = buildOpenApiDocument();

    expect(doc.openapi).toBe(OPENAPI_VERSION);
    expect(doc.openapi).toBe("3.1.0");
    expect(doc.info.title).toBeTruthy();
    expect(doc.info.version).toBeTruthy();
    expect(doc.components.securitySchemes).toHaveProperty("bearerAuth");

    const requiredPaths = [
      "/health",
      "/openapi.json",
      "/api/auth/login",
      "/api/auth/switch-tenant",
      "/api/projects",
      "/api/projects/{id}",
      "/api/projects/{id}/imports",
      "/api/billing/{path}",
    ];
    for (const routePath of requiredPaths) {
      expect(doc.paths).toHaveProperty([routePath]);
    }

    expect(doc.paths["/api/billing/{path}"]?.get).toBeDefined();
    expect(
      (
        doc.paths["/api/billing/{path}"]?.get as {
          responses?: Record<string, unknown>;
        }
      )?.responses,
    ).toHaveProperty("501");

    expect(doc.components.schemas).toHaveProperty("LoginRequest");
    expect(doc.components.schemas).toHaveProperty("SwitchTenantRequest");
    expect(doc.components.schemas).toHaveProperty("CreateProjectRequest");
    expect(doc.components.schemas).toHaveProperty("PrototypeDocument");
    expect(doc.components.schemas).toHaveProperty("ExtensionCapturePayload");
    expect(doc.components.schemas).toHaveProperty("BillingDisabledResponse");
  });

  it("matches packages/api/openapi.json byte-for-byte (no contract drift)", () => {
    expect(
      fs.existsSync(openApiFilePath),
      `Missing ${openApiFilePath}. Run: pnpm --filter @front-test/api generate:openapi`,
    ).toBe(true);

    const onDisk = fs.readFileSync(openApiFilePath, "utf8");
    const generated = serializeOpenApiDocument(buildOpenApiDocument());

    if (onDisk !== generated) {
      throw new Error(
        "OpenAPI contract drift detected between src/contracts.ts and packages/api/openapi.json. " +
          "Run `pnpm --filter @front-test/api generate:openapi` to regenerate.",
      );
    }

    expect(Buffer.compare(Buffer.from(onDisk, "utf8"), Buffer.from(generated, "utf8"))).toBe(0);
  });

  describe("HTTP GET /openapi.json", () => {
    const server = createApiServer();
    let baseUrl = "";

    beforeAll(async () => {
      baseUrl = await listenEphemeral(server);
    });

    afterAll(async () => {
      await closeServer(server);
    });

    it("returns 200 application/json matching packages/api/openapi.json", async () => {
      const res = await fetch(`${baseUrl}/openapi.json`);
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toContain("application/json");

      const body = await res.json();
      const onDisk = JSON.parse(fs.readFileSync(openApiFilePath, "utf8"));
      expect(body).toEqual(onDisk);
    });
  });
});
