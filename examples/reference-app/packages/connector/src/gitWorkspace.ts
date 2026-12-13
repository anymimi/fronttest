import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

/**
 * Strict allowlist for Git branch names:
 * - Must start with an alphanumeric character (blocks leading `-` option injection and `.`)
 * - Allows only ASCII letters, digits, `_`, `-`, `/`, and `.`
 * - Blocks `..`, `//`, `@{`, trailing `/`, trailing `.`, and `.lock` suffix
 */
const ALLOWED_BRANCH_RE = /^[a-zA-Z0-9][a-zA-Z0-9._/-]{0,127}$/;

export class ConnectorSecurityError extends Error {
  readonly code: "INVALID_BRANCH_NAME" | "PATH_TRAVERSAL_BLOCKED";

  constructor(
    code: "INVALID_BRANCH_NAME" | "PATH_TRAVERSAL_BLOCKED",
    message: string,
  ) {
    super(message);
    this.name = "ConnectorSecurityError";
    this.code = code;
  }
}

export function assertValidBranchName(branchName: string): string {
  if (
    !ALLOWED_BRANCH_RE.test(branchName) ||
    branchName.includes("..") ||
    branchName.includes("//") ||
    branchName.includes("@{") ||
    branchName.endsWith("/") ||
    branchName.endsWith(".") ||
    branchName.endsWith(".lock")
  ) {
    throw new ConnectorSecurityError(
      "INVALID_BRANCH_NAME",
      `Invalid or unsafe git branch name: "${branchName}"`,
    );
  }
  return branchName;
}

/**
 * Resolves a relative file path inside `repoDir` and rejects absolute paths,
 * NUL bytes, `.git` internal directory writes, and `..` path traversal escapes.
 */
export function resolveSafeRepoPath(
  repoDir: string,
  relativePath: string,
): string {
  if (!relativePath || relativePath.includes("\0")) {
    throw new ConnectorSecurityError(
      "PATH_TRAVERSAL_BLOCKED",
      `Invalid file path: "${relativePath}"`,
    );
  }
  if (path.isAbsolute(relativePath)) {
    throw new ConnectorSecurityError(
      "PATH_TRAVERSAL_BLOCKED",
      `Absolute paths are not allowed: "${relativePath}"`,
    );
  }

  const root = path.resolve(repoDir);
  const resolved = path.resolve(root, relativePath);
  const rel = path.relative(root, resolved);

  if (
    !rel ||
    rel.startsWith("..") ||
    path.isAbsolute(rel) ||
    rel === ".git" ||
    rel.startsWith(`.git${path.sep}`)
  ) {
    throw new ConnectorSecurityError(
      "PATH_TRAVERSAL_BLOCKED",
      `Path escapes repository root or targets .git: "${relativePath}"`,
    );
  }

  return resolved;
}

function runGit(repoDir: string, args: readonly string[]): string {
  return execFileSync("git", [...args], {
    cwd: repoDir,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

export interface InitWorkspaceOptions {
  baseBranch?: string;
  authorName?: string;
  authorEmail?: string;
  initialFiles?: ReadonlyArray<{ path: string; content: string }>;
}

export interface CommitResult {
  commitHash: string;
  branch: string;
  committedFiles: string[];
}

/**
 * Initializes a real local Git repository with a deterministic base branch and initial commit.
 */
export function initWorkspace(
  repoDir: string,
  options: InitWorkspaceOptions = {},
): { baseBranch: string; initialCommit: string } {
  const baseBranch = assertValidBranchName(options.baseBranch ?? "main");
  const authorName = options.authorName ?? "Front Test Connector";
  const authorEmail = options.authorEmail ?? "connector@front-test.local";

  mkdirSync(repoDir, { recursive: true });
  runGit(repoDir, ["init", "-b", baseBranch]);
  runGit(repoDir, ["config", "user.name", authorName]);
  runGit(repoDir, ["config", "user.email", authorEmail]);
  runGit(repoDir, ["config", "commit.gpgsign", "false"]);

  const files = options.initialFiles ?? [
    { path: "README.md", content: "# Prototype Workspace\n" },
  ];

  for (const file of files) {
    const absPath = resolveSafeRepoPath(repoDir, file.path);
    mkdirSync(path.dirname(absPath), { recursive: true });
    writeFileSync(absPath, file.content, "utf8");
  }

  runGit(repoDir, ["add", "--", ...files.map((f) => f.path)]);
  runGit(repoDir, ["commit", "-m", "chore: initialize workspace"]);

  const initialCommit = runGit(repoDir, ["rev-parse", "HEAD"]);
  return { baseBranch, initialCommit };
}

/**
 * Creates and checks out a candidate branch from `baseBranch` (default: current HEAD).
 */
export function createCandidateBranch(
  repoDir: string,
  branchName: string,
  baseBranch?: string,
): string {
  const safeBranch = assertValidBranchName(branchName);
  const args = ["checkout", "-b", safeBranch];
  if (baseBranch !== undefined) {
    args.push(assertValidBranchName(baseBranch));
  }
  runGit(repoDir, args);
  return safeBranch;
}

/**
 * Writes candidate file changes safely within `repoDir`, stages them, and creates a commit.
 */
export function stageAndCommitCandidate(
  repoDir: string,
  files: ReadonlyArray<{ path: string; content: string }>,
  commitMessage: string,
): CommitResult {
  if (files.length === 0) {
    throw new Error("stageAndCommitCandidate requires at least one file");
  }
  const trimmedMessage = commitMessage.trim();
  if (!trimmedMessage) {
    throw new Error("commitMessage must be non-empty");
  }

  // Validate all paths before touching the filesystem
  const resolvedTargets = files.map((file) => ({
    relativePath: file.path,
    absPath: resolveSafeRepoPath(repoDir, file.path),
    content: file.content,
  }));

  for (const target of resolvedTargets) {
    mkdirSync(path.dirname(target.absPath), { recursive: true });
    writeFileSync(target.absPath, target.content, "utf8");
  }

  const relativePaths = resolvedTargets.map((t) => t.relativePath);
  runGit(repoDir, ["add", "--", ...relativePaths]);
  runGit(repoDir, ["commit", "-m", trimmedMessage]);

  const commitHash = runGit(repoDir, ["rev-parse", "HEAD"]);
  const branch = runGit(repoDir, ["rev-parse", "--abbrev-ref", "HEAD"]);

  return {
    commitHash,
    branch,
    committedFiles: relativePaths,
  };
}

/**
 * Returns the unified diff between `baseBranch` and `targetBranch` (defaults to HEAD).
 */
export function diffAgainstBase(
  repoDir: string,
  baseBranch: string,
  targetBranch?: string,
): string {
  const safeBase = assertValidBranchName(baseBranch);
  const targetRef =
    targetBranch !== undefined ? assertValidBranchName(targetBranch) : "HEAD";
  return runGit(repoDir, ["diff", `${safeBase}...${targetRef}`]);
}

/**
 * Lists local branch names in the repository.
 */
export function listBranches(repoDir: string): string[] {
  const output = runGit(repoDir, ["branch", "--format=%(refname:short)"]);
  if (!output) return [];
  return output
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
}
