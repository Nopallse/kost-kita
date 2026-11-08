import { spawn } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync, readFileSync } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

const root = process.cwd();
const mode = process.argv[2] ?? "db";
const testUrl = process.env.TEST_DATABASE_URL ?? "postgresql://postgres:kostkita-local-test@127.0.0.1:55432/kostkita_test?schema=public&connection_limit=5";
const parsed = new URL(testUrl);
if (!["127.0.0.1", "localhost", "postgres"].includes(parsed.hostname) || !/^\/kostkita_test(?:_[a-z0-9_]+)?$/.test(parsed.pathname)) {
  throw new Error("Tests require a local disposable database named kostkita_test. DATABASE_URL from .env is never used.");
}
const env = { ...process.env, DATABASE_URL: testUrl, DIRECT_URL: testUrl, TEST_DATABASE_URL: testUrl,
  AUTH_SECRET: "kostkita-isolated-test-secret-32-characters", AUTH_URL: "http://127.0.0.1:3100", APP_URL: "http://127.0.0.1:3100", AUTH_TRUST_HOST: "true", GEMINI_API_KEY: "" };
if (!env.PLAYWRIGHT_CHANNEL && process.platform === "win32" && existsSync("C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe")) env.PLAYWRIGHT_CHANNEL = "msedge";
let stopPostgres;
let child;
async function run(file, args) {
  return new Promise((resolve, reject) => {
    child = spawn(process.execPath, [path.join(root, file), ...args], { cwd: root, env, stdio: "inherit", windowsHide: true });
    child.once("error", reject);
    child.once("exit", (code) => code === 0 ? resolve() : reject(new Error(`${file} exited with ${code}`)));
  });
}
async function binary(file, args) {
  return new Promise((resolve, reject) => {
    const process = spawn(file, args, { cwd: root, env, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    let output = "";
    process.stdout.on("data", (chunk) => { output += chunk; });
    process.stderr.on("data", (chunk) => { output += chunk; });
    process.once("error", reject);
    process.once("exit", (code) => code === 0 ? resolve(output) : reject(new Error(`${path.basename(file)}: ${output}`)));
  });
}
try {
  if (!process.env.TEST_DATABASE_URL) {
    const databaseDir = path.resolve(root, "test-results", "postgres");
    if (!databaseDir.startsWith(path.resolve(root, "test-results") + path.sep)) throw new Error("Unsafe database directory");
    const require = createRequire(import.meta.url);
    const embeddedRequire = createRequire(require.resolve("embedded-postgres"));
    const platform = process.platform === "win32" ? "windows" : process.platform;
    const bins = await import(pathToFileURL(embeddedRequire.resolve(`@embedded-postgres/${platform}-${process.arch}`)).href);
    const { Client } = embeddedRequire("pg");
    mkdirSync(path.dirname(databaseDir), { recursive: true });
    if (!existsSync(path.join(databaseDir, "PG_VERSION"))) {
      const passwordFile = path.join(root, "test-results", "postgres-password.txt");
      writeFileSync(passwordFile, "kostkita-local-test\n");
      await binary(bins.initdb, ["-D", databaseDir, "-U", "postgres", `--pwfile=${passwordFile}`, "--auth=password", "--encoding=UTF8", "--locale=C"]);
    }
    let running = false;
    try { await binary(bins.pg_ctl, ["status", "-D", databaseDir]); running = true; } catch { /* A stopped test cluster is expected. */ }
    if (!running) {
      try { await binary(bins.pg_ctl, ["start", "-w", "-t", "30", "-D", databaseDir, "-l", path.join(root, "test-results", "postgres.log"), "-o", "-p 55432 -h 127.0.0.1"]); }
      catch (error) { if (existsSync(path.join(root, "test-results", "postgres.log"))) console.error(readFileSync(path.join(root, "test-results", "postgres.log"), "utf8").slice(-4000)); throw error; }
    }
    stopPostgres = () => binary(bins.pg_ctl, ["stop", "-w", "-t", "30", "-m", "fast", "-D", databaseDir]);
    const client = new Client({ host: "127.0.0.1", port: 55432, user: "postgres", password: "kostkita-local-test", database: "postgres" });
    await client.connect();
    const found = await client.query("SELECT 1 FROM pg_database WHERE datname = $1", ["kostkita_test"]);
    if (found.rowCount === 0) await client.query('CREATE DATABASE "kostkita_test"');
    await client.end();
    console.log("PostgreSQL 17 test server ready on 127.0.0.1:55432 (isolated from .env)");
  }
  await run("node_modules/prisma/build/index.js", ["db", "push", "--skip-generate"]);
  if (mode === "db") await run("node_modules/vitest/vitest.mjs", ["run", "--config", "vitest.postgres.config.ts"]);
  else if (mode === "e2e") await run("node_modules/@playwright/test/cli.js", ["test", ...process.argv.slice(3)]);
  else throw new Error("Use db or e2e");
} catch (error) { console.error(error instanceof Error ? error.message : String(error)); process.exitCode = 1; }
finally { if (stopPostgres) await stopPostgres(); }
