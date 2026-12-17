const http = require("node:http");

async function loadConfig(env, download = fetch) {
  if (env.DOPPLER_CONFIG !== "cf" || !env.DOPPLER_KEY) {
    throw new Error("Audit probe requires a cf service token");
  }
  // The service token selects the project. Never export the shared config to process.env.
  let secrets;
  try {
    const response = await download("https://api.doppler.com/v3/configs/config/secrets/download?format=json", {
      headers: { Authorization: "Bearer " + env.DOPPLER_KEY },
      redirect: "error",
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) throw new Error();
    secrets = await response.json();
  } catch {
    throw new Error("Audit probe could not read Doppler");
  }
  if (!secrets || secrets.DOPPLER_CONFIG !== "cf") throw new Error("Expected cf Doppler config");
  if (secrets.AUDIT_LOG_MODE !== "noop") throw new Error("cf requires AUDIT_LOG_MODE=noop");
  const host = secrets.AUDIT_LOG_POSTGRES_HOST;
  const port = Number(secrets.AUDIT_LOG_POSTGRES_PORT);
  const database = secrets.AUDIT_LOG_POSTGRES_DATABASE;
  const user = secrets.AUDIT_LOG_POSTGRES_USER;
  const password = secrets.AUDIT_LOG_POSTGRES_PASSWORD;
  if (!host || !/^[a-z0-9.-]+$/i.test(host) || !Number.isInteger(port) || port < 1 || port > 65535 ||
      !database || !user || !password) {
    throw new Error("Invalid AUDIT_LOG_POSTGRES settings");
  }
  return {
    host, port, database, user, password,
    ssl: { rejectUnauthorized: true },
    max: 1,
    connectionTimeoutMillis: 2500,
    query_timeout: 2500,
    statement_timeout: 2000,
  };
}

function server(pool, release) {
  return http.createServer(async (req, res) => {
    if (req.method !== "GET" || !["/livez", "/healthz"].includes(req.url)) {
      res.writeHead(404).end();
      return;
    }
    if (req.url === "/healthz") {
      try {
        const result = await pool.query("SELECT 1 AS ok");
        if (result.rows[0].ok !== 1) throw new Error();
      } catch {
        res.writeHead(503).end("PostgreSQL unavailable");
        return;
      }
    }
    res.writeHead(200, { "Content-Type": "text/plain", "Cache-Control": "no-store" }).end(release);
  });
}

async function start() {
  const config = await loadConfig(process.env);
  const { Pool } = require("pg");
  const pool = new Pool(config);
  pool.on("error", () => console.error("Audit probe idle connection failed"));
  const listener = server(pool, process.env.AUDIT_LOG_RELEASE || "development");
  listener.listen(3000, "0.0.0.0");
  process.once("SIGTERM", () => listener.close(() => pool.end()));
}

module.exports = { start, loadConfig, server };
