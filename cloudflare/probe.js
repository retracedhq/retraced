export function route(request, env) {
  const path = new URL(request.url).pathname;
  if (request.method !== "GET" || !["/livez", "/healthz"].includes(path)) {
    return new Response("Not found", { status: 404 });
  }
  if (!env.DOPPLER_KEY) return new Response("Missing Doppler token", { status: 503 });
  return env.AUDIT_LOG.getByName("noop", { locationHint: "enam" }).fetch(request);
}

export async function prepare(container, env) {
  const image = container.images.base;
  if (container.running) {
    const current = await container.inspect();
    if (current?.image && current.image !== image) await container.destroy();
  }
  if (!container.running) {
    container.start({
      image,
      instance: "basic",
      enableInternet: true,
      env: {
        DOPPLER_CONFIG: "cf",
        DOPPLER_KEY: env.DOPPLER_KEY,
        AUDIT_LOG_RELEASE: env.RELEASE,
      },
    });
  }
  await container.setInactivityTimeout(300000);
}

export async function check(container, path) {
  const port = container.getTcpPort(3000);
  // Retry only the listener during cold start. Never repeat a database query.
  for (let i = 0; i < 60 && container.running; i++) {
    let live;
    try {
      live = await port.fetch("http://container/livez", { signal: AbortSignal.timeout(1000) });
    } catch {
      await scheduler.wait(250);
      continue;
    }
    if (!live.ok || path === "/livez") return live;
    await live.body?.cancel();
    try {
      return await port.fetch("http://container/healthz", { signal: AbortSignal.timeout(7000) });
    } catch {
      return new Response("PostgreSQL check unavailable", { status: 503 });
    }
  }
  return new Response("Container unavailable", { status: 503 });
}
