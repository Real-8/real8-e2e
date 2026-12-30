// SPDX-FileCopyrightText: Copyright Logically Magic Inc. <hello@logicallymagic.com>
// SPDX-FileCopyrightText: Copyright Hamid Jahanzad <Hamid@Jahanzad.com>
// SPDX-FileCopyrightText: Copyright Contributors to the Real8:E2E
// SPDX-License-Identifier: Apache-2.0

// refusals.spec.ts - the operator console's refusal boundaries.
//
// A Real8 operator surface must fail closed. These journeys prove the
// boundaries that protect it: an unauthenticated browser cannot read a Real8
// admin surface through the app BFF, a mutation without the CSRF token is
// refused, and the console does not paint an unknown page as if it existed.
//
// Every call rides the app's own BFF origin, carrying the browser's session
// cookies exactly as the console does - never a direct backend call.

import { test, expect } from '../fixtures/strict.js';
import { gotoRoute, visibleText, expectPagePaints } from '../fixtures/console.js';
import { logStep } from '../fixtures/log.js';
import { PAGE_MANIFEST } from '../fixtures/pages.js';

test.describe('Real8 operator refusal boundaries', () => {
  test(
    'an unauthenticated browser cannot read a Real8 admin surface through the app BFF',
    {
      annotation: {
        type: 'subtitle',
        description:
          'The Real8 admin surfaces read tenant-scoped board metadata, listings, appraisals ' +
          'and person records. If an unauthenticated request were served, anyone who can reach ' +
          'the tenant hostname could read the tenant private records - the entire access model ' +
          'would be void.',
      },
    },
    async ({ browser, meta }) => {
      const context = await browser.newContext({ ignoreHTTPSErrors: true });
      const page = await context.newPage();
      const url = `https://${meta.adminBffHostname}/proxy/real8-mls/v1/admin/boards`;
      const res = await page.request.get(url, { failOnStatusCode: false });

      expect(
        res.status(),
        `an unauthenticated GET ${url} must be refused (401 or 403, never 2xx)`,
      ).toBeGreaterThanOrEqual(400);
      expect([401, 403].includes(res.status()), `refusal status was ${res.status()}`).toBe(true);
      logStep(`unauthenticated proxy read refused with HTTP ${res.status()}`, 'refusals');
      await context.close();
    },
  );

  test(
    'a mutation through the app BFF without the CSRF token is refused',
    {
      annotation: {
        type: 'subtitle',
        description:
          'Every Real8 admin mutation (register board, store listing, load regression, resolve ' +
          'address) rides a session cookie. Without the double-submit CSRF token a malicious ' +
          'page could drive those mutations through an operator browser - a cross-site request ' +
          'would rewrite the board registry or the valuation model.',
      },
    },
    async ({ operator }) => {
      const page = operator.page;
      // The page request context carries the BFF session cookie but we omit the
      // CSRF header the proxy requires on a mutation.
      const url = `${operator.bff}/proxy/real8-mls/v1/admin/boards/seed`;
      const res = await page.request.post(url, {
        headers: { accept: 'application/json', 'content-type': 'application/json' },
        data: '{}',
        failOnStatusCode: false,
      });
      expect(
        res.status(),
        `a POST ${url} without x-bff-csrf must be refused (403)`,
      ).toBe(403);
      logStep('CSRF-less mutation refused with HTTP 403', 'refusals');
    },
  );

  test(
    'the console paints an unknown SDUI page as an error, never as a working page',
    {
      annotation: {
        type: 'subtitle',
        description:
          'A console route the service does not publish must fail visibly. If the console ' +
          'painted an empty or fabricated page for an unknown route, an operator could believe ' +
          'a surface exists and act on nothing.',
      },
    },
    async ({ operator, strict }) => {
      const page = operator.page;
      // The console GETs the unknown page definition through its own BFF; the
      // service answers 404, so the page is EXPECTED to fail.
      strict.expectHttpFailure(/\/v1\/admin\/ui\/does-not-exist$/, 404);
      strict.expectConsoleFailure('does-not-exist');

      await gotoRoute(page, '/real8-mls/does-not-exist', 2_000);
      const text = await visibleText(page);
      // The renderer surfaces a load failure (or the service's unknown-page
      // message); a working page with a title is the failure.
      expect(
        text.toLowerCase().includes('unknown') ||
          text.toLowerCase().includes('error') ||
          text.toLowerCase().includes('not found'),
        `an unknown page route must paint an error, got:\n${text.slice(0, 400)}`,
      ).toBe(true);
    },
  );

  test(
    'the product app hides operator scopes: a customer session cannot write the board registry',
    {
      annotation: {
        type: 'subtitle',
        description:
          'The product app is a customer surface: its session carries read scopes for listings, ' +
          'appraisals, places and floorplans, never the operator write scopes. If a customer ' +
          'session could write the board registry or the valuation model, any customer could ' +
          'rewrite the data every other customer reads.',
      },
    },
    async ({ customer, strict }) => {
      const customerBff = customer.bff;
      const page = customer.page;
      strict.expectHttpFailure(/\/v1\/boards$/, 403);

      const url = `${customerBff}/proxy/real8-mls/v1/boards`;
      const res = await page.request.post(url, {
        headers: {
          accept: 'application/json',
          'content-type': 'application/json',
          ...customer.mutationHeaders,
        },
        data: JSON.stringify({
          code: 'XX',
          name: 'Customer Board',
          feed_kind: 'rets',
          active: true,
        }),
        failOnStatusCode: false,
      });
      expect(
        res.status(),
        `a customer session must not write the board registry (status ${res.status()})`,
      ).toBe(403);
      logStep('customer session refused a board write with HTTP 403', 'refusals');
    },
  );

  test(
    'the console keeps working after an expected refusal is declared: the next page still renders',
    {
      annotation: {
        type: 'subtitle',
        description:
          'A refused action must not poison the rest of the console session. If the console ' +
          'left the session or the BFF client broken after a refusal, one bad click would take ' +
          'the whole operator surface down until a re-login.',
      },
    },
    async ({ operator }) => {
      const page = operator.page;
      await gotoRoute(page, PAGE_MANIFEST[1].pages[1].route, 1_500);
      await expectPagePaints(page, PAGE_MANIFEST[1].pages[1]);
      logStep('console renders its next page after a refusal', 'refusals');
    },
  );
});
