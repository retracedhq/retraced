import assert from "node:assert/strict";
import test from "node:test";
import probe from "../src/audit-probe.js";
import { route, prepare, check } from "./probe.js";

const env = { DOPPLER_KEY: "test", DOPPLER_CONFIG: "cf" };
const config = {
  DOPPLER_CONFIG: "cf", AUDIT_LOG_MODE: "noop", AUDIT_LOG_POSTGRES_HOST: "db.test",
  AUDIT_LOG_POSTGRES_DATABASE: "logs", AUDIT_LOG_POSTGRES_USER: "reader",
  AUDIT_LOG_POSTGRES_PASSWORD: "test", AUDIT_LOG_POSTGRES_PORT: "5432", UNRELATED: "ignored",
};
const download = (values) => async () => Response.json(values);

test("only a cf token with explicit noop and verified PostgreSQL is accepted", async () => {
  await assert.rejects(probe.loadConfig({}, download(config)));
  for (const override of [{ DOPPLER_CONFIG: "prod" }, { AUDIT_LOG_MODE: "run" },
    { AUDIT_LOG_MODE: undefined }, { AUDIT_LOG_POSTGRES_PASSWORD: "" }]) {
    await assert.rejects(probe.loadConfig(env, download({ ...config, ...override })));
  }
  const db = await probe.loadConfig(env, download(config));
  assert.equal(db.ssl.rejectUnauthorized, true);
  assert.equal(db.UNRELATED, undefined);
  assert.equal(db.port, 5432);
});

test("HTTP probe only queries PostgreSQL on GET /healthz", async (t) => {
  const queries = [];
  const server = probe.server({ async query(sql) {
    queries.push(sql);
    if (queries.length > 1) throw new Error("sensitive");
    return { rows: [{ ok: 1 }] };
  } }, "version");
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const call = (path, method) => fetch("http://127.0.0.1:" + server.address().port + path, { method });
  assert.equal((await call("/events")).status, 404);
  assert.equal((await call("/healthz", "POST")).status, 404);
  assert.equal(await (await call("/livez")).text(), "version");
  assert.deepEqual(queries, []);
  assert.equal((await call("/healthz")).status, 200);
  assert.deepEqual(queries, ["SELECT 1 AS ok"]);
  const failure = await call("/healthz");
  assert.equal(failure.status, 503);
  assert.equal(await failure.text(), "PostgreSQL unavailable");
});

test("private Worker guards paths, starts the selected image and never retries SQL", async () => {
  assert.equal(route(new Request("https://test/events"), env).status, 404);
  assert.equal(route(new Request("https://test/healthz"), {}).status, 503);
  const calls = [];
  const container = {
    images: { base: "current" }, running: true,
    inspect: () => ({ image: "previous" }),
    destroy() { this.running = false; },
    start(options) { this.running = true; calls.push(options.image); },
    setInactivityTimeout(ms) { calls.push(ms); },
    getTcpPort: () => ({ fetch(url) {
      calls.push(url);
      if (url.endsWith("/livez")) return new Response("ok");
      throw new Error();
    } }),
  };
  await prepare(container, env);
  assert.equal((await check(container, "/healthz")).status, 503);
  assert.deepEqual(calls, ["current", 300000, "http://container/livez", "http://container/healthz"]);
});
