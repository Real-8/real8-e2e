// SPDX-FileCopyrightText: Copyright Logically Magic Inc. <hello@logicallymagic.com>
// SPDX-FileCopyrightText: Copyright Hamid Jahanzad <Hamid@Jahanzad.com>
// SPDX-FileCopyrightText: Copyright Contributors to the Real8:E2E
// SPDX-License-Identifier: Apache-2.0

// Strict browser assertions: every console error and every HTTP failure during
// a UI journey fails the test. The suite drives only the browser and the BFF
// proxy - never SQL or a direct backend call.
//
// The recorder lives in the shared engine; this module binds it to the console
// session fixtures and adds a visible per-test expected-failure declaration for
// a negative journey.

import type { BrowserContext, Page } from '@playwright/test';
import { test as base, expect } from './observer.js';
import { StrictPage as EngineStrictPage } from '@sentin8/e2e-engine/strictpage';
import { loadMeta, type TestMeta } from './state.js';
import { openCustomerSession, openOperatorSession, operatorApi, customerApi, type ProxyService } from './session.js';
import type { AuthSession } from '@sentin8/e2e-engine/session';
import type { ProxiedApi } from '@sentin8/e2e-engine/proxied-api';

/**
 * Benign noise present in this fleet, named with the reason it is benign.
 *
 * - Flutter web bootstrap warns about a missing cache-buster on first load.
 * - Chromium logs `net::ERR_CERT_AUTHORITY_INVALID` retries while an on-demand
 *   ACME leaf is minting; the request succeeds on retry.
 * - The BFF's SSE reconnect path logs a transient `EventSource` failure.
 */
const BENIGN_CONSOLE: string[] = [
  'flutter_bootstrap.js',
  'ERR_CERT_AUTHORITY_INVALID',
  'EventSource',
  'favicon.ico',
];

/** Responses that are normal control flow, not failures. */
const BENIGN_HTTP: RegExp[] = [
  /\/auth\/session$/,
  /runtime[-_]context/,
  /\/favicon\.ico$/,
];

/**
 * A page wrapper that records and asserts on browser failures, with the
 * suite's benign-noise list plus a per-test expected-failure declaration.
 *
 * The engine recorder records every console error and HTTP >= 400 response, and
 * ignores its own configured allowlist. A negative journey's expected refusal
 * is declared here, so the expectation is visible in the spec that owns it.
 */
export class StrictPage {
  private readonly inner: EngineStrictPage;
  /**
   * The option record handed to the engine recorder. The engine keeps the
   * object by reference, so a declared expected failure added here applies to
   * every later response and console message - no private access required.
   */
  private readonly options: { ignoreConsole: string[]; allowHttpErrors: RegExp[] };

  constructor(page: Page) {
    this.options = {
      ignoreConsole: [...BENIGN_CONSOLE],
      allowHttpErrors: [...BENIGN_HTTP],
    };
    this.inner = new EngineStrictPage(page, this.options);
  }

  /** The wrapped page. */
  get page(): Page {
    return this.inner.page;
  }

  /**
   * Declare that a request matching `urlPattern` is EXPECTED to answer with the
   * given status (a negative journey's 4xx refusal).
   *
   * Chromium also logs `Failed to load resource: the server responded with a
   * status of 4xx` to the console for the same response. The recorder ignores
   * by URL for HTTP failures and by substring for console messages, so the
   * console line must be declared expected too or the negative journey fails
   * on the very refusal it is asserting.
   */
  expectHttpFailure(urlPattern: RegExp, status?: number): void {
    this.options.allowHttpErrors.push(urlPattern);
    const code = status ?? 400;
    this.options.ignoreConsole.push(
      `Failed to load resource: the server responded with a status of ${code}`,
    );
  }

  /**
   * Declare that a console message containing `textPattern` is EXPECTED (the
   * renderer logs a refused submit).
   */
  expectConsoleFailure(textPattern: string): void {
    this.options.ignoreConsole.push(textPattern);
  }

  /** Clear the recorded failures. */
  clear(): void {
    this.inner.clear();
  }

  /** Assert no unexpected failure was recorded. */
  assertNoFailures(context = 'the console'): void {
    this.inner.assertNoFailures(context);
  }
}

/** Fixtures available to every spec that imports this module's `test`. */
export interface Real8Fixtures {
  /** The run's tenant facts (org/env, hostnames, personas). */
  meta: TestMeta;
  /** A browser context for the signed-in operator. */
  operatorContext: BrowserContext;
  /** The signed-in operator session (cookies + CSRF for proxied calls). */
  operator: AuthSession;
  /** A browser context for the signed-in customer. */
  customerContext: BrowserContext;
  /** The signed-in customer session (product app). */
  customer: AuthSession;
  /** The strict recorder bound to the console page. */
  strict: StrictPage;
}

export const test = base.extend<Real8Fixtures>({
  meta: async ({}, use) => {
    await use(loadMeta());
  },

  operatorContext: async ({ browser }, use) => {
    const context = await browser.newContext({
      ignoreHTTPSErrors: true,
      bypassCSP: true,
    });
    await use(context);
    await context.close();
  },

  operator: async ({ operatorContext, meta }, use) => {
    const session = await openOperatorSession(operatorContext, meta);
    await use(session);
    await session.close();
  },

  customerContext: async ({ browser }, use) => {
    const context = await browser.newContext({
      ignoreHTTPSErrors: true,
      bypassCSP: true,
    });
    await use(context);
    await context.close();
  },

  customer: async ({ customerContext, meta }, use) => {
    const session = await openCustomerSession(customerContext, meta);
    await use(session);
    await session.close();
  },

  strict: async ({ operator }, use) => {
    const strict = new StrictPage(operator.page);
    await use(strict);
    strict.assertNoFailures();
  },
});

export { expect };

/** One proxied Real8 service client for a signed-in operator session. */
export function proxyApi(session: AuthSession, service: ProxyService): ProxiedApi {
  return operatorApi(session, service);
}

/** One proxied Real8 service client for a signed-in customer session. */
export function customerProxyApi(session: AuthSession, service: ProxyService): ProxiedApi {
  return customerApi(session, service);
}

/** The console page of a signed-in operator session. */
export function consolePage(session: AuthSession): Page {
  return session.page;
}
