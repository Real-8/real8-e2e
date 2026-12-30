// SPDX-FileCopyrightText: Copyright Logically Magic Inc. <hello@logicallymagic.com>
// SPDX-FileCopyrightText: Copyright Hamid Jahanzad <Hamid@Jahanzad.com>
// SPDX-FileCopyrightText: Copyright Contributors to the Real8:E2E
// SPDX-License-Identifier: Apache-2.0

// tests/global-setup.ts - runs ONCE before all test files.
//
// Platform setup for the Real8 vertical, entirely through the sentin8-cli
// binary + the platform admin APIs (no Dash browser flows - Dash coverage lives
// in the platform's own suite):
//
//   1. CLI sign-in (Real8 Operator, a platform operator) via headless device flow.
//   2. Tenant org + prod env via `sys org create` / `sys env create`.
//   3. real8:accounts, real8:mls, real8:listings, real8:valuation,
//      real8:floorplan, real8:geo enabled on the tenant env (one enable event each).
//   4. The Real8:Admin console and Real8:App product app instances installed
//      from the store listings.
//   5. The staff operator account created in the tenant's Auth env and joined
//      to the two groups the console session needs: `sentin8:env:admins` (the
//      platform-seeded vertical admin scopes) and the console instance's group
//      `sentin8:app:{instance_id}` (the F-A app gate, which carries the listing's
//      real8 scope set).
//   6. The customer account created in the tenant's Auth env (the product app is
//      a customer app: the BFF auto-adds it to the app instance group at the
//      OAuth callback, so no explicit group membership is needed there).
//
// The resulting org/env/hostname data is written to .tmp/test-meta.json and read
// by every spec (fixtures/state.ts). The specs then drive ONLY the console and
// the product app through a real browser and the BFF proxy.

import { join } from 'node:path';
import {
  platformDomain,
  suiteOrgSlug,
  suiteEnvSlug,
  adminAppSlug,
  productAppSlug,
  orgDomain,
  bffUrl,
} from '../fixtures/env.js';
import {
  runCli,
  cliSignIn,
  cliRefreshToken,
  cliCall,
  cliCallSettled,
  cliDoSettled,
  assertCliOk,
  jsonObj,
  extractId,
} from '../fixtures/cli.js';
import { logStep } from '../fixtures/log.js';
import { writeMeta, type TestMeta } from '../fixtures/state.js';
import { treeRoot } from '../fixtures/env.js';
import { ensureTenantWarm } from '../fixtures/warmup.js';
// Engine: persist ONE run id for the whole run (global setup + every worker read
// the same value), run the preflight guards (no-backdoor, subtitle coverage)
// BEFORE any test executes, and hold the fleet lock for the run.
import { writeRunId } from '@sentin8/e2e-engine/run-id';
import { runPreflightGuards, type FleetLock } from '@sentin8/e2e-engine/guards';

const OPERATOR_PASSWORD = 'E2E-Operator-Passw0rd!';
const CUSTOMER_PASSWORD = 'E2E-Customer-Passw0rd!';

/** The Real8 vertical services enabled on the tenant env (the service flags). */
const REAL8_SERVICES = [
  'real8:accounts',
  'real8:mls',
  'real8:listings',
  'real8:valuation',
  'real8:floorplan',
  'real8:geo',
];

let _done = false;
let fleetLock: FleetLock | undefined;

export async function globalSetup(): Promise<void> {
  if (_done) return;
  _done = true;

  // Persist a FRESH run id and use it for every run-scoped name below. The
  // engine's contract is "the global setup persists a fresh id and every process
  // reads it"; a module-level value would be a run behind and a re-run would
  // re-create an org whose slug already exists.
  const runId = writeRunId();
  const domain = platformDomain();
  const operator = {
    email: `real8-operator+${runId}@ops.${domain}`,
    password: OPERATOR_PASSWORD,
  };
  const orgSlug = `${suiteOrgSlug()}${runId}`;
  const envSlug = suiteEnvSlug();
  const tenantDomain = orgDomain(orgSlug);

  // Integrity guards BEFORE any test executes: a spec that reaches a database
  // or a raw infra port, or one that explains no business consequence, fails
  // the run here rather than mid-scenario. The guards also take the fleet lock
  // (one run per fleet; released at teardown).
  fleetLock = runPreflightGuards({
    testsDir: join(process.cwd(), 'tests'),
    treeRoot: treeRoot(),
    label: `real8-e2e ${runId}`,
  });

  logStep(`[setup] real8 e2e globalSetup start (run ${runId}, domain ${domain})`);

  // ── 1. CLI sign-in as the platform operator - headless device flow ──
  await cliSignIn(operator.email, operator.password);
  const who = await runCli(['whoami']);
  assertCliOk(who, 'globalSetup: CLI whoami after sign-in');
  const operatorSubject = /Subject:\s*([0-9a-f-]{36})/i.exec(who.stdout)?.[1] ?? '';
  if (!operatorSubject) {
    throw new Error(
      `globalSetup: could not parse operator Subject from whoami: ${who.stdout.slice(0, 200)}`,
    );
  }

  // ── 2. Tenant org + prod env ─────────────────────────────────────────
  const org = await cliDoSettled('sys', 'org', 'create', {
    display_name: `Real8 ${runId}`,
    name: orgSlug,
    slug: orgSlug,
    domain: tenantDomain,
  });
  assertCliOk(org, 'globalSetup: create Real8 org');
  const orgId = extractId(org);
  if (!orgId) throw new Error('globalSetup: org create returned no id');
  logStep(`[setup] org created (${orgId})`, 'setup');

  // Provisioning barrier (the Flow-workflow grant window).
  assertCliOk(
    await cliCallSettled('sys', 'GET', `/v1/org/${orgId}`),
    'globalSetup: verify Real8 org (provisioning barrier)',
  );

  // Refresh the CLI operator token - org creation assigns the org-admin role
  // asynchronously and the platform recomputes the scope set live at mint.
  await cliRefreshToken();

  const env = await cliDoSettled('sys', 'env', 'create', {
    org_id: orgId,
    display_name: 'Prod',
    name: envSlug,
    slug: envSlug,
    env_type: 'production',
  });
  assertCliOk(env, 'globalSetup: create Real8 prod env');
  const envId = extractId(env);
  if (!envId) throw new Error('globalSetup: env create returned no id');
  logStep(`[setup] env created (${envId})`, 'setup');

  assertCliOk(
    await cliCallSettled('sys', 'GET', `/v1/env/${envId}`),
    'globalSetup: verify Real8 prod env',
  );

  // ── 3. Enable the real8 services on the tenant env ───────────────────
  // ONE enable event per service: the platform fans the event out and the
  // consuming service runs its env-init reaction asynchronously.
  for (const service of REAL8_SERVICES) {
    assertCliOk(
      await cliCall('sys', 'PUT', `/v1/env/${envId}/services`, {
        service,
        enabled: true,
        config: {},
      }),
      `globalSetup: enable ${service} on the tenant env`,
    );
    logStep(`[setup] enabled ${service}`, 'setup');
  }

  // Grant the operator the tenant env's ADMIN role: org creation makes her an
  // org-admin, but the vertical admin actions are gated by the env-admin group
  // the platform seeds, and its role carries the live vertical admin scopes.
  const groups = await cliCall('auth', 'GET', '/v1/admin/groups', undefined, envId);
  assertCliOk(groups, 'globalSetup: list tenant auth groups');
  const groupsRoot = groups.json as
    | { groups?: Array<{ id: string; name: string }> }
    | Array<{ id: string; name: string }>;
  const groupItems = Array.isArray(groupsRoot) ? groupsRoot : (groupsRoot?.groups ?? []);
  const envAdmin = groupItems.find((g) => g.name === 'sentin8:env:admins');
  if (!envAdmin) {
    throw new Error(
      `globalSetup: sentin8:env:admins group not found in env ${envId} ` +
        `(have: ${groupItems.map((g) => g.name).join(', ')})`,
    );
  }
  assertCliOk(
    await cliCall('auth', 'POST', `/v1/admin/groups/${envAdmin.id}/members`, { user_id: operatorSubject }, envId),
    'globalSetup: add operator to sentin8:env:admins',
  );
  await cliRefreshToken();
  logStep('[setup] operator -> sentin8:env:admins', 'setup');

  // ── 4. Install the Real8:Admin console and Real8:App product app ─────
  const listings = await cliCall('app', 'GET', '/v1/app/store/listings');
  assertCliOk(listings, 'globalSetup: list app store listings');
  const listingItems = (listings.json as Array<{ id: string; app_slug: string }>) ?? [];
  const listingIdFor = (slug: string): string => {
    const hit = listingItems.find((l) => l.app_slug === slug);
    if (!hit) {
      throw new Error(
        `globalSetup: listing ${slug} not found in store (${listingItems.length} listings)`,
      );
    }
    return hit.id;
  };

  const adminSlug = adminAppSlug();
  const appSlug = productAppSlug();

  /**
   * Install an app instance via POST /v1/app/setup. The endpoint returns an
   * SDUI redirect (no hostname body), so the canonical default hostname is
   * derived here - matching setup_instance's derivation:
   * {app_slug}.{env_slug}.{org_domain}.
   */
  async function installApp(
    slug: string,
    name: string,
    authUrl?: string,
    allowSignup = false,
  ): Promise<{ hostname: string; bffHostname: string; instanceId: string }> {
    const body: Record<string, unknown> = {
      listing_id: listingIdFor(slug),
      instance_name: name,
    };
    if (authUrl) body.auth_url = authUrl;
    if (allowSignup) body.allow_signup = true;
    const resp = await cliCall('app', 'POST', '/v1/app/setup', body, envId);
    if (resp.exitCode !== 0) {
      const detail = `${resp.stderr}${resp.stdout}`;
      const alreadyInstalled = /40[9]|already exists|duplicate key|unique constraint/i.test(detail);
      if (!alreadyInstalled) {
        assertCliOk(resp, `globalSetup: install ${slug}`);
      } else {
        logStep(`[setup] ${slug} already installed (same run window) - reusing`, 'setup');
      }
    }
    const hostname = `${slug}.${envSlug}.${tenantDomain}`;
    // Resolve the instance id from the env's own instance list: Sys's
    // `GET /v1/app-instance/auth-mode` is an M2M-only cross-tenant surface
    // (`require_m2m_cross_tenant`), so a user token is refused; the app
    // service's admin data endpoint answers under the caller's env context.
    const instances = await cliCall('app', 'GET', '/v1/admin/instances', undefined, envId);
    assertCliOk(instances, `globalSetup: list app instances for ${slug}`);
    const instanceRows = (instances.json as Array<{ id: string; domain: string }>) ?? [];
    const instanceRow = instanceRows.find((row) => row.domain === hostname);
    if (!instanceRow) {
      throw new Error(
        `globalSetup: ${slug} instance ${hostname} not in the env instance list (` +
          `${instanceRows.map((row) => row.domain).join(', ')})`,
      );
    }
    const instanceId = instanceRow.id;
    return { hostname, bffHostname: new URL(bffUrl(slug, envSlug, orgSlug)).host, instanceId };
  }

  // The console is a staff app: its people authenticate at the tenant env's
  // Auth host, and its records live in the same env.
  const envAuthUrl = `https://auth.${envSlug}.${tenantDomain}`;
  const adminInstance = await installApp(adminSlug, 'Real8 Admin', envAuthUrl);
  logStep(`[setup] console instance ready (${adminInstance.hostname}, id ${adminInstance.instanceId})`, 'setup');

  // The product app is a customer app: no dedicated auth_domain, so the BFF
  // resolves the env's Auth host and auto-adds the signer to the instance group
  // at the OAuth callback.
  const appInstance = await installApp(appSlug, 'Real8', undefined, true);
  logStep(`[setup] product app instance ready (${appInstance.hostname}, id ${appInstance.instanceId})`, 'setup');

  // ── 5. Staff operator in the tenant Auth env ─────────────────────────
  const operatorEmail = `real8-operator@${tenantDomain}`;
  const created = await cliCall(
    'auth',
    'POST',
    '/v1/admin/users',
    {
      email: operatorEmail,
      first_name: 'Real8',
      last_name: 'Operator',
      password: operator.password,
      group_ids: [],
    },
    envId,
  );
  let operatorUserId = '';
  if (created.exitCode === 0) {
    operatorUserId = jsonObj(created).id?.toString() ?? '';
  } else {
    const detail = `${created.stderr}${created.stdout}`;
    if (!/409|already/i.test(detail)) {
      assertCliOk(created, 'globalSetup: create the console operator');
    }
    const list = await cliCall('auth', 'GET', '/v1/admin/users?limit=200', undefined, envId);
    assertCliOk(list, 'globalSetup: list tenant auth users');
    const root = list.json as
      | { users?: Array<{ id: string; email: string }> }
      | Array<{ id: string; email: string }>;
    const users = Array.isArray(root) ? root : (root?.users ?? []);
    const hit = users.find((u) => u.email === operatorEmail);
    if (!hit) {
      throw new Error(
        `globalSetup: operator ${operatorEmail} reported a conflict but is not in the user list`,
      );
    }
    operatorUserId = hit.id;
  }
  if (!operatorUserId) throw new Error('globalSetup: operator user id unresolved');
  logStep(`[setup] operator account: ${operatorEmail} (${operatorUserId})`, 'setup');

  // Join the operator to the console instance's group `sentin8:app:{instance}`
  // - the F-A app gate, whose role carries the listing's real8 scope set (the
  // live scopes Shield evaluates).
  const instanceGroupName = `sentin8:app:${adminInstance.instanceId}`;
  const groups2 = await cliCall('auth', 'GET', '/v1/admin/groups', undefined, envId);
  assertCliOk(groups2, 'globalSetup: list tenant auth groups (console)');
  const groups2Root = groups2.json as
    | { groups?: Array<{ id: string; name: string }> }
    | Array<{ id: string; name: string }>;
  const groups2Items = Array.isArray(groups2Root) ? groups2Root : (groups2Root?.groups ?? []);
  const instanceGroup = groups2Items.find((g) => g.name === instanceGroupName);
  if (!instanceGroup) {
    throw new Error(
      `globalSetup: console instance group ${instanceGroupName} not found ` +
        `(have: ${groups2Items.map((g) => g.name).join(', ')})`,
    );
  }
  assertCliOk(
    await cliCall('auth', 'POST', `/v1/admin/groups/${instanceGroup.id}/members`, { user_id: operatorUserId }, envId),
    `globalSetup: add operator to ${instanceGroupName}`,
  );
  logStep(`[setup] operator -> ${instanceGroupName}`, 'setup');

  // ── 6. Customer account for the product app ──────────────────────────
  const customerEmail = `real8-customer@${tenantDomain}`;
  const customerCreated = await cliCall(
    'auth',
    'POST',
    '/v1/admin/users',
    {
      email: customerEmail,
      first_name: 'Real8',
      last_name: 'Customer',
      password: CUSTOMER_PASSWORD,
      group_ids: [],
    },
    envId,
  );
  if (customerCreated.exitCode !== 0) {
    const detail = `${customerCreated.stderr}${customerCreated.stdout}`;
    if (!/409|already/i.test(detail)) {
      assertCliOk(customerCreated, 'globalSetup: create the product app customer');
    }
  }
  logStep(`[setup] customer account: ${customerEmail}`, 'setup');

  // ── 7. Record the run meta and warm the tenant's TLS leaves ──────────
  const meta: TestMeta = {
    runId,
    domain,
    orgId,
    orgSlug,
    orgDomain: tenantDomain,
    envId,
    envSlug,
    adminAppHostname: adminInstance.hostname,
    adminBffHostname: adminInstance.bffHostname,
    adminInstanceId: adminInstance.instanceId,
    adminAppSlug: adminSlug,
    appHostname: appInstance.hostname,
    appBffHostname: appInstance.bffHostname,
    appInstanceId: appInstance.instanceId,
    appSlug,
    operatorEmail,
    operatorPassword: operator.password,
    operatorUserId,
    customerEmail,
    customerPassword: CUSTOMER_PASSWORD,
  };
  writeMeta(meta);

  // The on-demand TLS leaves for the fresh tenant need to exist before the
  // first browser or proxied call touches them.
  await ensureTenantWarm(meta);

  logStep('[setup] real8 e2e globalSetup complete - meta written (.tmp/test-meta.json)', 'setup');
}

/** Release the fleet lock taken by the preflight guards (called at teardown). */
export function releaseFleetLock(): void {
  fleetLock?.release();
  fleetLock = undefined;
}

export default globalSetup;
