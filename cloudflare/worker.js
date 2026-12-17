import { DurableObject } from "cloudflare:workers";
import { prepare, check, route } from "./probe.js";

export class AuditLog extends DurableObject {
  async fetch(request) {
    const container = this.ctx.container;
    this.starting ??= prepare(container, this.env).finally(() => {
      this.starting = undefined;
    });
    await this.starting;
    return check(container, new URL(request.url).pathname);
  }
}

export default { fetch: route };
