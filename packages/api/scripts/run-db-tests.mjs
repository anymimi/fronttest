import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const apiDir = path.resolve(__dirname, "..");
const repoRoot = path.resolve(apiDir, "../..");
const composeFile = path.join(repoRoot, "docker-compose.test.yml");
const migrationsDir = path.join(repoRoot, "db", "migrations");

function run(cmd, args, opts = {}) {
  const result = spawnSync(cmd, args, {
    stdio: "inherit",
    ...opts,
  });
  return result.status ?? 1;
}

function hasExternalDb() {
  return Boolean(process.env.DATABASE_URL && process.env.ADMIN_DATABASE_URL);
}

function checkDockerDaemon() {
  try {
    execFileSync("docker", ["info"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

function resolvePgBinDir() {
  const required = ["initdb", "pg_ctl", "psql"];
  const hasAllInPath = required.every((bin) => {
    try {
      execFileSync(bin, ["--version"], { stdio: "ignore" });
      return true;
    } catch {
      return false;
    }
  });
  if (hasAllInPath) {
    return "";
  }

  const candidateDirs = [
    "/opt/homebrew/bin",
    "/usr/local/bin",
    "/opt/homebrew/opt/postgresql@16/bin",
    "/opt/homebrew/opt/postgresql@17/bin",
    "/opt/homebrew/opt/postgresql/bin",
    "/usr/local/opt/postgresql@16/bin",
    "/usr/local/opt/postgresql/bin",
    "/Applications/Postgres.app/Contents/Versions/latest/bin",
  ];

  for (const dir of candidateDirs) {
    if (required.every((bin) => fs.existsSync(path.join(dir, bin)))) {
      return dir;
    }
  }
  return null;
}

function pgBin(binDir, name) {
  return binDir ? path.join(binDir, name) : name;
}

function listOrderedMigrations() {
  if (!fs.existsSync(migrationsDir)) {
    throw new Error(`Migrations directory not found: ${migrationsDir}`);
  }
  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => /^V\d+.*\.sql$/i.test(f));

  const parseVersion = (name) => {
    const match = name.match(/^V(\d+(?:\.\d+)*)__/i);
    if (!match?.[1]) return [0];
    return match[1].split(".").map((n) => Number.parseInt(n, 10));
  };

  files.sort((a, b) => {
    const va = parseVersion(a);
    const vb = parseVersion(b);
    const len = Math.max(va.length, vb.length);
    for (let i = 0; i < len; i++) {
      const diff = (va[i] ?? 0) - (vb[i] ?? 0);
      if (diff !== 0) return diff;
    }
    return a.localeCompare(b);
  });

  return files.map((f) => path.join(migrationsDir, f));
}

function runWithDocker(pgPort) {
  const env = {
    ...process.env,
    TEST_PG_PORT: pgPort,
    DATABASE_URL: `postgresql://app_user:app_user_test_password@127.0.0.1:${pgPort}/front_test`,
    ADMIN_DATABASE_URL: `postgresql://postgres:postgres_test_password@127.0.0.1:${pgPort}/front_test`,
  };

  let exitCode = 1;
  try {
    const upCode = run(
      "docker",
      ["compose", "-f", composeFile, "up", "-d", "--wait", "postgres-test"],
      { cwd: repoRoot, env },
    );
    if (upCode !== 0) {
      return upCode;
    }

    const flywayCode = run(
      "docker",
      ["compose", "-f", composeFile, "run", "--rm", "flyway"],
      { cwd: repoRoot, env },
    );
    if (flywayCode !== 0) {
      return flywayCode;
    }

    exitCode = run(
      "pnpm",
      ["exec", "vitest", "run", "src/__tests__/rls.db.test.ts"],
      { cwd: apiDir, env },
    );
  } finally {
    run(
      "docker",
      ["compose", "-f", composeFile, "down", "-v", "--remove-orphans"],
      { cwd: repoRoot, env },
    );
  }

  return exitCode;
}

function runWithLocalPostgres(binDir, pgPort) {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "front-test-pg-"));
  const dataDir = path.join(tempRoot, "data");
  const sockDir = path.join(tempRoot, "sock");
  const logFile = path.join(tempRoot, "postgres.log");
  const pwFile = path.join(tempRoot, "pgpass.txt");

  fs.mkdirSync(sockDir, { recursive: true });
  fs.writeFileSync(pwFile, "postgres_test_password\n", { mode: 0o600 });

  let started = false;
  let cleaned = false;

  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    if (started) {
      spawnSync(pgBin(binDir, "pg_ctl"), ["-D", dataDir, "-m", "immediate", "stop"], {
        stdio: "ignore",
      });
    }
    fs.rmSync(tempRoot, { recursive: true, force: true });
  };

  const onSignal = (signal) => {
    cleanup();
    process.exit(signal === "SIGINT" ? 130 : 143);
  };
  process.once("SIGINT", onSignal);
  process.once("SIGTERM", onSignal);

  try {
    console.log(
      `[test:db] Docker daemon unavailable; using real local PostgreSQL fallback in ${tempRoot} (port ${pgPort}).`,
    );

    const initCode = run(pgBin(binDir, "initdb"), [
      "-D",
      dataDir,
      "-U",
      "postgres",
      "--auth=scram-sha-256",
      `--pwfile=${pwFile}`,
      "--encoding=UTF8",
      "--no-locale",
    ]);
    fs.rmSync(pwFile, { force: true });
    if (initCode !== 0) {
      return initCode;
    }

    const startCode = run(pgBin(binDir, "pg_ctl"), [
      "-D",
      dataDir,
      "-l",
      logFile,
      "-w",
      "-o",
      `-p ${pgPort} -h 127.0.0.1 -k ${sockDir} -F`,
      "start",
    ]);
    if (startCode !== 0) {
      if (fs.existsSync(logFile)) {
        console.error(fs.readFileSync(logFile, "utf8"));
      }
      return startCode;
    }
    started = true;

    const psqlAdminEnv = {
      ...process.env,
      PGPASSWORD: "postgres_test_password",
    };

    const createDbCode = run(
      pgBin(binDir, "psql"),
      [
        "-h",
        "127.0.0.1",
        "-p",
        pgPort,
        "-U",
        "postgres",
        "-d",
        "postgres",
        "-v",
        "ON_ERROR_STOP=1",
        "-c",
        "CREATE DATABASE front_test;",
      ],
      { env: psqlAdminEnv },
    );
    if (createDbCode !== 0) {
      return createDbCode;
    }

    const migrations = listOrderedMigrations();
    for (const migrationFile of migrations) {
      console.log(
        `[test:db] Applying migration: ${path.relative(repoRoot, migrationFile)}`,
      );
      const migrateCode = run(
        pgBin(binDir, "psql"),
        [
          "-h",
          "127.0.0.1",
          "-p",
          pgPort,
          "-U",
          "postgres",
          "-d",
          "front_test",
          "-v",
          "ON_ERROR_STOP=1",
          "-f",
          migrationFile,
        ],
        { env: psqlAdminEnv },
      );
      if (migrateCode !== 0) {
        return migrateCode;
      }
    }

    const testEnv = {
      ...process.env,
      TEST_PG_PORT: pgPort,
      DATABASE_URL: `postgresql://app_user:app_user_test_password@127.0.0.1:${pgPort}/front_test`,
      ADMIN_DATABASE_URL: `postgresql://postgres:postgres_test_password@127.0.0.1:${pgPort}/front_test`,
    };

    return run(
      "pnpm",
      ["exec", "vitest", "run", "src/__tests__/rls.db.test.ts"],
      { cwd: apiDir, env: testEnv },
    );
  } finally {
    process.off("SIGINT", onSignal);
    process.off("SIGTERM", onSignal);
    cleanup();
  }
}

async function main() {
  if (hasExternalDb()) {
    const code = run(
      "pnpm",
      ["exec", "vitest", "run", "src/__tests__/rls.db.test.ts"],
      { cwd: apiDir, env: process.env },
    );
    process.exit(code);
  }

  const pgPort = process.env.TEST_PG_PORT ?? "5433";

  if (checkDockerDaemon()) {
    process.exit(runWithDocker(pgPort));
  }

  const localPgBinDir = resolvePgBinDir();
  if (localPgBinDir !== null) {
    process.exit(runWithLocalPostgres(localPgBinDir, pgPort));
  }

  console.error(
    "[test:db] Docker daemon is not running, local PostgreSQL (initdb/pg_ctl/psql) was not found, and DATABASE_URL/ADMIN_DATABASE_URL are not set.\n" +
      "Start Docker, install PostgreSQL locally, or provide DATABASE_URL (app_user) and ADMIN_DATABASE_URL (postgres).",
  );
  process.exit(1);
}

main();
