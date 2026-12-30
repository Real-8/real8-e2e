// SPDX-FileCopyrightText: Copyright Logically Magic Inc. <hello@logicallymagic.com>
// SPDX-FileCopyrightText: Copyright Hamid Jahanzad <Hamid@Jahanzad.com>
// SPDX-FileCopyrightText: Copyright Contributors to the Real8:E2E
// SPDX-License-Identifier: Apache-2.0

// fixtures/warmup.ts - wait for a fresh run's on-demand TLS leaves to exist.
//
// Every run provisions a NEW org domain, so every tenant hostname is new. The
// ingress mints each leaf on demand, and a request that arrives during the mint
// loses the race while the upstream logs "cert registered on-demand" a few
// milliseconds later. This is a real property of the deployment, not a test
// defect: the browser absorbs it (a retry succeeds), and so must the suite.
//
// Warming proactively is cheaper than retrying every affected call, and it
// makes the failure mode explicit: if a host really is not served, warmup times
// out and names it.

import { logStep } from './log.js';
import type { TestMeta } from './state.js';

/** One representative route per service the suite drives. */
const SERVICE_ROUTES: Array<{ name: string; url: (meta: TestMeta) => string }> = [
  { name: 'real8-accounts', url: (m) => `https://real8-accounts.${m.envSlug}.${m.orgDomain}/v1/health` },
  { name: 'real8-mls', url: (m) => `https://real8-mls.${m.envSlug}.${m.orgDomain}/v1/health` },
  { name: 'real8-listings', url: (m) => `https://real8-listings.${m.envSlug}.${m.orgDomain}/v1/health` },
  { name: 'real8-valuation', url: (m) => `https://real8-valuation.${m.envSlug}.${m.orgDomain}/v1/health` },
  { name: 'real8-floorplan', url: (m) => `https://real8-floorplan.${m.envSlug}.${m.orgDomain}/v1/health` },
  { name: 'real8-geo', url: (m) => `https://real8-geo.${m.envSlug}.${m.orgDomain}/v1/health` },
];

/** Hostnames whose certificates must exist before a browser touches them. */
function appHostnames(meta: TestMeta): string[] {
  return [meta.adminAppHostname, meta.adminBffHostname, meta.appHostname, meta.appBffHostname];
}

const warmed = new Map<string, Promise<void>>();

/**
 * Wait until every tenant service route answers over TLS, and every app host
 * has a certificate.
 *
 * ANY HTTP verdict (200, 401, 404) proves the leaf exists; only a connection or
 * DNS failure means "not minted yet". A route that never answers is a real
 * provisioning failure and the error names which one.
 */
export async function ensureTenantWarm(meta: TestMeta): Promise<void> {
  const key = meta.runId;
  const existing = warmed.get(key);
  if (existing) return existing;

  const promise = (async () => {
    const deadline = Date.now() + 90_000;
    const pending = new Map<string, string>();
    for (const route of SERVICE_ROUTES) pending.set(route.name, route.url(meta));
    for (const host of appHostnames(meta)) pending.set(host, `https://${host}/`);

    while (Date.now() < deadline && pending.size > 0) {
      for (const [name, url] of Array.from(pending.entries())) {
        try {
          await fetch(url, { signal: AbortSignal.timeout(8_000) });
          pending.delete(name);
        } catch {
          // Not minted yet (or DNS not ready) - retried on the next pass.
        }
      }
      if (pending.size > 0) await new Promise((r) => setTimeout(r, 750));
    }

    if (pending.size > 0) {
      logStep(
        `[warmup] ${meta.runId}: unresolved after 90s: ${Array.from(pending.keys()).join(', ')} ` +
          '(continuing - the spec that needs it reports a concrete error)',
      );
    } else {
      logStep(`[warmup] ${meta.runId}: services + console + app hosts are TLS-ready`);
    }
  })();

  warmed.set(key, promise);
  return promise;
}
