# Private audit log probe

CircleCI deploys `audit-log-cf` after end-to-end tests on the upstream `v1.4` branch.
Create a restricted `retraced-cloudflare` context for that project and branch with
`CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` for Worker and Container deploys.
The job reuses the tested release image. The packaged API starts with
`--require-noop` and skips normal API initialization. It serves only GET probes
on port 3000. There is no public route. Placement requests proximity to AWS
us-east-1 and eastern North America. Neither hint guarantees a specific region.

Set these keys in Doppler's `cf` config before testing.

- `AUDIT_LOG_MODE=noop`
- `AUDIT_LOG_POSTGRES_HOST` (DNS name matching the server certificate)
- `AUDIT_LOG_POSTGRES_PORT`, `AUDIT_LOG_POSTGRES_DATABASE`
- `AUDIT_LOG_POSTGRES_USER`, `AUDIT_LOG_POSTGRES_PASSWORD` for a read-only role

Create a dedicated read-only service token scoped to that config. The token
can read the whole config. After the first deploy, enter it at the secret
prompt. Run from this directory with Node 24.

```sh
npm ci --ignore-scripts
node --test *.test.js
npx wrangler secret put DOPPLER_KEY --config audit-log.jsonc
npx wrangler dev --config probe-audit-log.jsonc --ip 127.0.0.1 --port 8787
```

From another terminal, expect the deployed commit for the first two requests
and a 404 for the third.

```sh
curl -i http://127.0.0.1:8787/livez
curl -i http://127.0.0.1:8787/healthz
curl -i http://127.0.0.1:8787/events
```

Liveness checks startup. Health runs a single PostgreSQL SELECT 1 over verified
TLS. For 503s check `npx wrangler tail audit-log-cf` and Container stderr.
For "Container unavailable" check the token, config and noop mode first.
If only health fails, check database connectivity, credentials and certificate
trust. Settings load at startup. After a failure retry the probe, or let a
running instance idle for five minutes before retrying to reload settings.
