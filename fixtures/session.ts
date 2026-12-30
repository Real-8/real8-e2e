// SPDX-FileCopyrightText: Copyright Logically Magic Inc. <hello@logicallymagic.com>
// SPDX-FileCopyrightText: Copyright Hamid Jahanzad <Hamid@Jahanzad.com>
// SPDX-FileCopyrightText: Copyright Contributors to the Real8:E2E
// SPDX-License-Identifier: Apache-2.0

// fixtures/session.ts - signing the Real8 operator and customer into the apps.
//
// The apps have no sign-in form of their own: their landing page offers a
// sign-in button which redirects through the BFF's `/auth/login` to the tenant
// Auth hosted sign-in, which is itself a Flutter app. So the browser is
// authenticated by driving Auth's page, and the sanctioned way to do that is
// Auth's own test bridge rather than the canvas:
// `window.sentin8TestSignIn(email, password)` fills the fields and submits
// through the same widget code a person's click would - the real two-step path
// (identify, then credential).
//
// Nothing here calls an API behind the app's back. The bridge is the Auth UI
// exposing the submit a user would perform; the session it produces is the
// session the app reads from its cookies.

import type { BrowserContext, Page } from '@playwright/test';
import { openSession, type AuthSession, type CredentialStep } from '@sentin8/e2e-engine/session';
import { ProxiedApi } from '@sentin8/e2e-engine/proxied-api';
import { appBffUrl, appUrl } from '@sentin8/e2e-engine/urls';
import { logStep } from '@sentin8/e2e-engine/log';
import type { TestMeta } from './state.js';

/**
 * The Real8 services the apps proxy through their BFF.
 *
 * The proxy path is `/proxy/{service}`, so a caller addresses the service leaf
 * (the dash form the apps' own BffApiClient uses).
 */
export const PROXY_SERVICES = [
  'real8-accounts',
  'real8-mls',
  'real8-listings',
  'real8-valuation',
  'real8-floorplan',
  'real8-geo',
] as const;

/** One proxied Real8 service leaf. */
export type ProxyService = (typeof PROXY_SERVICES)[number];

/** A persona that signs in at the tenant Auth. */
export interface Real8Persona {
  email: string;
  password: string;
}

/** The staff operator persona global setup created in the tenant's Auth env. */
export function operatorPersona(meta: TestMeta): Real8Persona {
  return { email: meta.operatorEmail, password: meta.operatorPassword };
}

/** The customer persona global setup created in the tenant's Auth env. */
export function customerPersona(meta: TestMeta): Real8Persona {
  return { email: meta.customerEmail, password: meta.customerPassword };
}

/** Wait until the browser context carries both session cookies. */
async function hasBffSession(page: Page): Promise<boolean> {
  const cookies = await page.context().cookies().catch(() => []);
  return cookies.some((c) => c.name === 'bff-session' && c.value);
}

/**
 * Drive the hosted sign-in for an app's OAuth chain.
 *
 * The app's landing page offers a sign-in button (a Flutter semantics button -
 * "Staff Sign In" on the console, "Sign In" on the product app). The Auth
 * hosted UI - and its test bridge - only exists after that action redirects
 * through the BFF's OAuth chain, so the click is part of the credential step.
 * Two legitimate endings are handled: the Auth form renders and the bridge
 * submits the credentials, or a live Auth session makes the chain complete
 * silently back at the app.
 */
export function credentialStep(appOrigin: string, signInLabels: string[]): CredentialStep {
  return async (page: Page, persona) => {
    /** Click the sign-in button when the landing page is showing. */
    let lastClick = 0;
    const clickSignIn = async (): Promise<boolean> => {
      for (const label of signInLabels) {
        const button = page.getByRole('button', { name: label, exact: false }).first();
        const visible = await button
          .waitFor({ state: 'visible', timeout: 15_000 })
          .then(() => true)
          .catch(() => false);
        if (!visible) continue;
        if (Date.now() - lastClick < 20_000) return false;
        lastClick = Date.now();
        await button.click({ timeout: 15_000 }).catch(() => undefined);
        logStep(`sign-in: clicked "${label}" on ${appOrigin}`, 'session');
        return true;
      }
      return false;
    };

    await clickSignIn();

    const deadline = Date.now() + 180_000;
    let submitted = false;
    while (Date.now() < deadline) {
      const url = page.url();
      if (url.startsWith(appOrigin)) {
        if (await hasBffSession(page)) {
          logStep(`signed in: ${persona.email}`, 'session');
          return;
        }
        await clickSignIn();
      } else {
        // On the Auth origin: drive the form through its test bridge once the
        // page is ready. The bridge returns true only when it accepted the
        // submit, so false is simply "not ready yet".
        const accepted = await page
          .waitForFunction(
            ({ email, password }) => {
              const fn = (window as unknown as {
                sentin8TestSignIn?: (e: string, p: string) => boolean;
              }).sentin8TestSignIn;
              if (typeof fn !== 'function') return false;
              return fn(email, password) === true;
            },
            { email: persona.email, password: persona.password },
            { timeout: 3_000, polling: 300 },
          )
          .then(() => true)
          .catch(() => false);
        if (accepted) {
          submitted = true;
          logStep(`signed in: ${persona.email}`, 'session');
          break;
        }
      }
      await page.waitForTimeout(600);
    }

    if (submitted) {
      await page
        .waitForURL((u) => u.origin === new URL(appOrigin).origin, { timeout: 120_000 })
        .catch(() => {
          throw new Error(
            `sign-in did not return to the app; the page was still ${page.url()}`,
          );
        });
      return;
    }
    throw new Error(`sign-in did not complete for ${persona.email}; the page was ${page.url()}`);
  };
}

/** The console landing page offers "Staff Sign In". */
export const CONSOLE_SIGN_IN_LABELS = ['Staff Sign In', 'Staff sign in'];

/** The product app landing page offers "Sign In". */
export const APP_SIGN_IN_LABELS = ['Sign In', 'Sign in'];

/**
 * Wait until the app's BFF host answers, before the engine's own session
 * probe runs.
 *
 * The BFF's `GET /auth/session` is the FIRST request the engine issues to the
 * BFF host, and a freshly minted hostname (or a brief ingress registry lapse)
 * can reset that one connection - a transient the browser absorbs by
 * retrying, and so must the suite. Warm the host until it answers so the
 * probe never pays for a cold connection.
 */
async function warmBffHost(bffOrigin: string): Promise<void> {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    try {
      await fetch(`${bffOrigin}/auth/session`, { signal: AbortSignal.timeout(8_000) });
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 500));
    }
  }
}

/**
 * Open a session, retrying a transient transport failure.
 *
 * The ingress occasionally resets or mis-resolves a fresh tenant hostname for
 * one connection (the browser absorbs it by retrying). The engine's own session
 * probe is a single request, so a blip there aborts the whole journey - retry
 * the open instead, closing any half-opened page between attempts.
 */
async function openSessionWithRetry(
  context: BrowserContext,
  options: Parameters<typeof openSession>[1],
  attempts = 4,
): Promise<AuthSession> {
  let lastError: unknown;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      return await openSession(context, options);
    } catch (error) {
      lastError = error;
      const message = error instanceof Error ? error.message : String(error);
      const transient = /ENOTFOUND|ECONNRESET|ECONNREFUSED|socket hang up|fetch failed|net::ERR/i.test(
        message,
      );
      if (!transient) throw error;
      for (const page of context.pages()) {
        await page.close().catch(() => undefined);
      }
      await new Promise((r) => setTimeout(r, 1_500));
    }
  }
  throw lastError;
}

/**
 * Open an authenticated console session for the recorded staff operator.
 *
 * Returns the engine's {@link AuthSession}: the page carrying the session
 * cookies, the BFF origin, and the headers a BFF mutation must carry.
 */
export async function openOperatorSession(context: BrowserContext, meta: TestMeta): Promise<AuthSession> {
  const origin = appUrl(meta.adminAppSlug, meta.envSlug, meta.orgSlug);
  await warmBffHost(appBffUrl(meta.adminAppSlug, meta.envSlug, meta.orgSlug));
  return openSessionWithRetry(context, {
    appSlug: meta.adminAppSlug,
    envSlug: meta.envSlug,
    org: meta.orgSlug,
    persona: operatorPersona(meta),
    credentialStep: credentialStep(origin, CONSOLE_SIGN_IN_LABELS),
  });
}

/**
 * Open an authenticated product-app session for the recorded customer.
 */
export async function openCustomerSession(context: BrowserContext, meta: TestMeta): Promise<AuthSession> {
  const origin = appUrl(meta.appSlug, meta.envSlug, meta.orgSlug);
  await warmBffHost(appBffUrl(meta.appSlug, meta.envSlug, meta.orgSlug));
  return openSessionWithRetry(context, {
    appSlug: meta.appSlug,
    envSlug: meta.envSlug,
    org: meta.orgSlug,
    persona: customerPersona(meta),
    credentialStep: credentialStep(origin, APP_SIGN_IN_LABELS),
  });
}

/** One proxied Real8 service client for a signed-in session. */
export function operatorApi(session: AuthSession, service: ProxyService): ProxiedApi {
  return browserProxiedApi(session, service);
}

/** One proxied Real8 service client for a signed-in customer session. */
export function customerApi(session: AuthSession, service: ProxyService): ProxiedApi {
  return browserProxiedApi(session, service);
}

/**
 * The app origin a BFF host serves: `bff.{app_host}` serves `https://{app_host}`.
 * The BFF's origin gate allows exactly this value on a cookie-authenticated
 * mutation (a cross-origin page cannot attach the session cookie).
 */
export function appOriginForBff(bffOrigin: string): string {
  const host = new URL(bffOrigin).host.replace(/^bff\./, '');
  return `https://${host}`;
}

/**
 * Whether a response is a cold-start transient a retry resolves, never a real
 * refusal. Narrow on purpose (mirrors the sibling suites):
 *
 *  - the TLS on-demand mint race: the upstream cert is being issued, so the
 *    proxy answers 502 "error sending request for url";
 *  - Shield's fail-closed policy cache for a freshly provisioned env:
 *    "no_set_for_env - no policy set loaded for this env" (500) or
 *    "forbidden by policy" (403), which clear on the next call.
 *
 * Any other status or wording is a genuine verdict and is returned untouched.
 */
function isColdStartTransient(status: number, body: unknown): boolean {
  if (![403, 500, 502, 503].includes(status)) return false;
  const text = typeof body === 'string' ? body : JSON.stringify(body ?? '');
  if (/error sending request for url/i.test(text)) return true;
  if (/no_set_for_env/i.test(text)) return true;
  if (status === 403 && /forbidden by policy/i.test(text)) return true;
  return false;
}

/**
 * A proxied service client that sends the same `Origin` a browser would.
 *
 * The BFF refuses a cookie-authenticated state-changing request that carries
 * no `Origin` at all ("origin required"): a browser always sends one on a
 * same-origin fetch, so the header's absence is the anomaly. The engine's
 * `ProxiedApi` issues its requests from Node, where no browser supplies it -
 * so the suite sets the app origin the BFF host serves, which is the origin
 * the console at that host would send. This is the browser's own credential
 * path, not a bypass: the session cookie and CSRF token still come from the
 * signed-in page.
 *
 * A cold-start transient (mint race or Shield's fail-closed policy cache on a
 * brand-new env) retries briefly; a real verdict returns at once.
 */
export function browserProxiedApi(session: AuthSession, service: ProxyService): ProxiedApi {
  const origin = appOriginForBff(session.bff);
  const csrf = session.mutationHeaders['x-bff-csrf'];
  const base = ProxiedApi.forSession(session, service);
  const call = async (
    method: 'GET' | 'POST' | 'PUT' | 'DELETE',
    path: string,
    body?: unknown,
  ): Promise<{ status: number; body: unknown; ok: boolean }> => {
    const suffix = path.startsWith('/') ? path : `/${path}`;
    const headers: Record<string, string> = {
      accept: 'application/json',
      origin,
      referer: `${origin}/`,
    };
    if (method !== 'GET') {
      if (!csrf) {
        throw new Error(
          `mutate through the proxy: ${method} ${path}: the session carries no CSRF token`,
        );
      }
      headers['x-bff-csrf'] = csrf;
    }
    if (body !== undefined) headers['content-type'] = 'application/json';
    const url = `${base.baseUrl}/proxy/${service}${suffix}`;
    let result = { status: 0, body: null as unknown, ok: false };
    // The retry window spans the platform's 30 s mint-failure backoff: a
    // handshake that lands while a hostname's leaf is still being fetched
    // arms a negative cache, so the host refuses for the backoff window and
    // then serves the same request. Cover that window so a cold start does
    // not read as a product failure.
    for (let attempt = 0; attempt < 80; attempt += 1) {
      const res = await session.page.request.fetch(url, {
        method,
        headers,
        data: body === undefined ? undefined : JSON.stringify(body),
        failOnStatusCode: false,
      });
      const text = await res.text();
      let parsed: unknown = text;
      try {
        parsed = text.length > 0 ? JSON.parse(text) : null;
      } catch {
        // Not JSON - keep the raw text.
      }
      result = { status: res.status(), body: parsed, ok: res.ok() };
      if (!isColdStartTransient(result.status, result.body)) return result;
      await session.page.waitForTimeout(500);
    }
    return result;
  };
  return {
    baseUrl: base.baseUrl,
    get: (path: string) => call('GET', path),
    post: (path: string, body?: unknown) => call('POST', path, body),
    put: (path: string, body?: unknown) => call('PUT', path, body),
    delete: (path: string) => call('DELETE', path),
  } as unknown as ProxiedApi;
}

/**
 * The console origin for a recorded tenant - the app instance the operator
 * drives. Derived from the tenant coordinates, never hardcoded.
 */
export function consoleOrigin(meta: TestMeta): string {
  return appUrl(meta.adminAppSlug, meta.envSlug, meta.orgSlug);
}

/**
 * The console's BFF origin (`bff.` prefix, never `bff8.`) - the app's own
 * transport for the proxied service calls.
 */
export function consoleBffOrigin(meta: TestMeta): string {
  return appBffUrl(meta.adminAppSlug, meta.envSlug, meta.orgSlug);
}

/** The product app origin for a recorded tenant. */
export function appOrigin(meta: TestMeta): string {
  return appUrl(meta.appSlug, meta.envSlug, meta.orgSlug);
}

/** The product app's BFF origin. */
export function appBffOrigin(meta: TestMeta): string {
  return appBffUrl(meta.appSlug, meta.envSlug, meta.orgSlug);
}
