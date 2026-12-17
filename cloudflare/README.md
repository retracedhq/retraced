# Private audit log probe

CircleCI tests the entry point and publishes the usual release image.
Deploy from a trusted laptop with Docker and Node 24. No Cloudflare credentials
are needed in this repository or in CircleCI. The packaged API starts with
`--require-noop` and skips normal API initialization. It serves only GET probes
on port 3000. There is no public route. Placement requests proximity to AWS
us-east-1 and eastern North America. Neither hint guarantees a specific region.

## Deploy from your laptop

After the reviewed commit has landed on v1.4 and its image has been published,
check out that commit and run these commands from the cloudflare directory.
Use a registry account with pull access. On ARM Macs, use Docker with amd64 emulation.

```sh
npm ci --ignore-scripts
node --test *.test.js
docker login registry.replicated.com
release=$(git rev-parse HEAD)
image="registry.replicated.com/library/retraced:${release:0:7}"
docker pull --platform linux/amd64 "$image" && docker tag "$image" retraced:release
npx wrangler login
npx wrangler whoami
npx wrangler deploy --config audit-log.jsonc --var "RELEASE:$release"
```

Confirm the account before deploying. Stop if the image pull or tag failed.
For subsequent deploys use the new release image and repeat the deploy step.

## Configure and verify

Set these keys in Doppler's `cf` config before testing.

- `AUDIT_LOG_MODE=noop`
- `AUDIT_LOG_POSTGRES_HOST` (DNS name matching the server certificate)
- `AUDIT_LOG_POSTGRES_PORT`, `AUDIT_LOG_POSTGRES_DATABASE`
- `AUDIT_LOG_POSTGRES_USER`, `AUDIT_LOG_POSTGRES_PASSWORD` for a read-only role

Create a dedicated read-only service token scoped to that config. The token
can read the whole config. After the first deploy, enter it at the secret
prompt. Run from this directory with Node 24.

```sh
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
