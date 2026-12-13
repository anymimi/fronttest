import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  PROTOTYPE_SCHEMA_VERSION,
  serializePrototypeDocument,
  type PrototypeDocument,
} from "@front-test/core";
import {
  ACP_ERROR_CODES,
  ACP_JSONRPC_VERSION,
  ConnectorSecurityError,
  assertValidBranchName,
  createAcpErrorResponse,
  createAcpSuccessResponse,
  createCandidateBranch,
  diffAgainstBase,
  initWorkspace,
  listBranches,
  parseAcpRequest,
  parseAcpResponse,
  resolveSafeRepoPath,
  stageAndCommitCandidate,
} from "../index.js";

const SAMPLE_DOC: PrototypeDocument = {
  schemaVersion: PROTOTYPE_SCHEMA_VERSION,
  id: "proto-connector-1",
  title: "Connector Sync Demo",
  viewport: { width: 1280, height: 800 },
  nodes: [
    {
      id: "hero-heading",
      type: "text",
      label: "Heading",
      rect: { x: 24, y: 24, width: 320, height: 48 },
      text: "Hello Local Connector",
      zIndex: 0,
      locked: false,
    },
  ],
  updatedAt: "2026-12-09T09:00:00.000Z",
};

describe("ACP JSON-RPC 2.0 message contracts", () => {
  it("validates status.ping, project.sync, and candidate.apply requests", () => {
    const ping = parseAcpRequest({
      jsonrpc: ACP_JSONRPC_VERSION,
      id: 1,
      method: "status.ping",
      params: { clientVersion: "0.1.0" },
    });
    expect(ping.method).toBe("status.ping");

    const sync = parseAcpRequest({
      jsonrpc: ACP_JSONRPC_VERSION,
      id: "req-sync-1",
      method: "project.sync",
      params: {
        projectId: "proj-1",
        baseBranch: "main",
        document: SAMPLE_DOC,
      },
    });
    expect(sync.method).toBe("project.sync");
    if (sync.method === "project.sync") {
      expect(sync.params.document.id).toBe(SAMPLE_DOC.id);
    }

    const apply = parseAcpRequest({
      jsonrpc: ACP_JSONRPC_VERSION,
      id: "req-apply-1",
      method: "candidate.apply",
      params: {
        projectId: "proj-1",
        candidateBranch: "candidate/batch-02",
        commitMessage: "feat: apply prototype candidate",
        files: [
          {
            path: "prototypes/demo.json",
            content: serializePrototypeDocument(SAMPLE_DOC),
          },
        ],
      },
    });
    expect(apply.method).toBe("candidate.apply");
  });

  it("rejects unknown methods and malformed payloads", () => {
    expect(() =>
      parseAcpRequest({
        jsonrpc: "2.0",
        id: 2,
        method: "shell.exec",
        params: { cmd: "rm -rf /" },
      }),
    ).toThrow();

    expect(() =>
      parseAcpRequest({
        jsonrpc: "1.0",
        id: 3,
        method: "status.ping",
      }),
    ).toThrow();

    expect(() =>
      parseAcpRequest({
        jsonrpc: "2.0",
        id: 4,
        method: "candidate.apply",
        params: {
          projectId: "proj-1",
          candidateBranch: "feat/empty",
          commitMessage: "empty files should fail",
          files: [],
        },
      }),
    ).toThrow();
  });

  it("creates and validates ACP success and error responses", () => {
    const ok = createAcpSuccessResponse("req-1", { ok: true, branches: ["main"] });
    expect(parseAcpResponse(ok)).toEqual(ok);

    const err = createAcpErrorResponse(
      "req-2",
      ACP_ERROR_CODES.INVALID_BRANCH_NAME,
      "Unsafe branch name rejected",
      { branch: "-c core.pager=evil" },
    );
    expect(parseAcpResponse(err)).toEqual(err);
    expect(err.error.code).toBe(-32001);
  });
});

describe("Git workspace real-repo workflow (zero mocks)", () => {
  const tempDirs: string[] = [];

  function makeTempRepoDir(): string {
    const dir = mkdtempSync(path.join(os.tmpdir(), "front-test-connector-"));
    tempDirs.push(dir);
    return dir;
  }

  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir && existsSync(dir)) {
        rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  it("runs full real-git lifecycle: init -> candidate branch -> commit -> diff -> listBranches", () => {
    const repoDir = makeTempRepoDir();

    const initResult = initWorkspace(repoDir, {
      baseBranch: "main",
      initialFiles: [{ path: "README.md", content: "# Base Repo\n" }],
    });
    expect(initResult.baseBranch).toBe("main");
    expect(initResult.initialCommit).toMatch(/^[0-9a-f]{40}$/);
    expect(listBranches(repoDir)).toEqual(["main"]);

    const branch = createCandidateBranch(repoDir, "candidate/hero-v2", "main");
    expect(branch).toBe("candidate/hero-v2");
    expect(listBranches(repoDir).sort()).toEqual(["candidate/hero-v2", "main"]);

    const protoJson = serializePrototypeDocument(SAMPLE_DOC);
    const commit = stageAndCommitCandidate(
      repoDir,
      [
        { path: "prototypes/hero.json", content: protoJson },
        { path: "README.md", content: "# Base Repo\n\nUpdated by candidate\n" },
      ],
      "feat: add hero prototype candidate",
    );

    expect(commit.branch).toBe("candidate/hero-v2");
    expect(commit.commitHash).toMatch(/^[0-9a-f]{40}$/);
    expect(commit.commitHash).not.toBe(initResult.initialCommit);
    expect(commit.committedFiles).toEqual(["prototypes/hero.json", "README.md"]);

    const diff = diffAgainstBase(repoDir, "main");
    expect(diff).toContain("prototypes/hero.json");
    expect(diff).toContain("Hello Local Connector");
    expect(diff).toContain("+Updated by candidate");

    const stored = readFileSync(
      path.join(repoDir, "prototypes/hero.json"),
      "utf8",
    );
    expect(JSON.parse(stored).id).toBe(SAMPLE_DOC.id);
  });

  it("blocks unsafe/malicious branch names to prevent option & shell injection", () => {
    const repoDir = makeTempRepoDir();
    initWorkspace(repoDir);

    const maliciousBranches = [
      "-c core.pager=evil",
      "--orphan",
      "feat;rm -rf /",
      "feat|whoami",
      "feat$(id)",
      "feat`id`",
      "feat..main",
      "feat//double",
      "feat@{1}",
      "feat.lock",
      "../escape",
      "has space",
      "",
    ];

    for (const badBranch of maliciousBranches) {
      expect(() => assertValidBranchName(badBranch)).toThrow(
        ConnectorSecurityError,
      );
      expect(() => createCandidateBranch(repoDir, badBranch)).toThrow(
        ConnectorSecurityError,
      );
    }

    // Repository remains clean with only the initial branch
    expect(listBranches(repoDir)).toEqual(["main"]);
  });

  it("blocks path traversal and .git internal overwrites", () => {
    const repoDir = makeTempRepoDir();
    initWorkspace(repoDir);
    createCandidateBranch(repoDir, "candidate/sec-check");

    const unsafePaths = [
      "../outside.txt",
      "nested/../../outside.txt",
      "/etc/passwd",
      ".git/config",
      ".git/hooks/pre-commit",
      "file\0name.txt",
      "",
    ];

    for (const badPath of unsafePaths) {
      expect(() => resolveSafeRepoPath(repoDir, badPath)).toThrow(
        ConnectorSecurityError,
      );
      expect(() =>
        stageAndCommitCandidate(
          repoDir,
          [{ path: badPath, content: "malicious" }],
          "attempt traversal",
        ),
      ).toThrow(ConnectorSecurityError);
    }

    expect(existsSync(path.resolve(repoDir, "../outside.txt"))).toBe(false);
  });
});
