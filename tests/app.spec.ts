// SPDX-FileCopyrightText: Copyright Logically Magic Inc. <hello@logicallymagic.com>
// SPDX-FileCopyrightText: Copyright Hamid Jahanzad <Hamid@Jahanzad.com>
// SPDX-FileCopyrightText: Copyright Contributors to the Real8:E2E
// SPDX-License-Identifier: Apache-2.0

// app.spec.ts - the Real8:App product app journeys.
//
// The product app is the customer surface: it signs in through the tenant Auth
// (the customer app auto-adds the signer to its instance group at the OAuth
// callback) and reads listings, appraisals, floorplans, places, agents, offices
// and boards through the BFF proxy. Every journey drives the browser as a real
// user would; the proxied client is the app's own transport, used to assert
// what a page shows.

import { test, expect, customerProxyApi, proxyApi } from '../fixtures/strict.js';
import { gotoRoute, visibleText } from '../fixtures/console.js';
import { click, waitForText } from '@sentin8/e2e-engine/flutter';
import { logStep } from '../fixtures/log.js';
import { torontoAddress, torontoPostalCode, unknownPostalCode, listingIndex, runIdSuffix } from '../fixtures/testdata.js';

/**
 * The product app is a reading surface over the Real8 services: each page
 * loads its rows through the BFF proxy and renders them. The app's hash routes
 * are `#/{page}` (app_shell.dart).
 */
async function gotoAppPage(page: import('@playwright/test').Page, route: string, settleMs = 1_500): Promise<void> {
  await page.evaluate((r: string) => {
    window.location.hash = `#${r}`;
    window.dispatchEvent(new Event('hashchange'));
  }, route);
  await page.waitForTimeout(settleMs);
}

test.describe('Real8:App product app journeys', () => {
  test.describe.configure({ mode: 'serial' });

  test(
    'the customer signs in through the tenant Auth and the app renders its signed-in shell',
    {
      annotation: {
        type: 'subtitle',
        description:
          'A customer signs in once at the tenant domain and the product app opens. If the ' +
          'sign-in chain cannot complete through the app BFF, no customer can search a listing ' +
          'or appraise a property.',
      },
    },
    async ({ customer, meta }) => {
      const page = customer.page;
      const origin = new URL(page.url()).origin;
      expect(origin).not.toContain('localhost');
      expect(origin).toContain(meta.appHostname);

      // The signed-in shell paints the sidebar with the app's page entries.
      await waitForText(page, 'Listings', 20_000);
      const text = await visibleText(page);
      expect(
        /listings|appraisal|workspace/i.test(text),
        'the signed-in product app renders its shell and page entries',
      ).toBe(true);
      logStep('customer signed in to the product app', 'app');
    },
  );

  test(
    'the listings page renders the normalized listings the operator stored',
    {
      annotation: {
        type: 'subtitle',
        description:
          'The listings page is the app landing surface. If it cannot render the listings the ' +
          'listings service holds, a customer sees an empty product even when the board feed ' +
          'delivered records.',
      },
    },
    async ({ customer, operator }) => {
      const page = customer.page;
      const suffix = runIdSuffix();
      const index = listingIndex(suffix);
      const address = torontoAddress(suffix);

      // The customer's scope set is read-only for the board registry and the
      // listing store: the operator arranges the board profile and the
      // listing, the customer session only reads them through the app. The
      // listing's board and class come from the seeded registry profile.
      const mls = proxyApi(operator, 'real8-mls');
      const listings = proxyApi(operator, 'real8-listings');
      const seeded = await mls.post<{ response_type?: string }>('/v1/admin/boards/seed', {});
      expect(seeded.ok, 'the board profile seeds').toBe(true);

      const boards = await mls.get<Array<{ id: string; code: string }>>('/v1/boards');
      const board = boards.body.find((b) => b.code === 'T');
      if (!board) throw new Error('seeded T board missing');
      const resources = await mls.get<Array<{ id: string; code: string }>>(
        `/v1/boards/${board.id}/resources`,
      );
      const resource = resources.body.find((r) => r.code === 'Property');
      if (!resource) throw new Error('Property resource missing');
      const classes = await mls.get<Array<{ id: string; code: string }>>(
        `/v1/resources/${resource.id}/classes`,
      );
      const klass = classes.body.find((c) => c.code === 'ResidentialProperty');
      if (!klass) throw new Error('ResidentialProperty class missing');

      const stored = await listings.post<{ index: string }>('/v1/listings', {
        board_id: board.id,
        class_id: klass.id,
        index,
        transaction: 'sale',
        status: 'active',
        address,
        price: 750000,
        living_area: 1100,
      });
      expect(stored.ok, `the listing is stored (${stored.status})`).toBe(true);

      // The customer session reads the listing through its own scope set.
      // The service's `q` filter matches the ADDRESS text (not the index),
      // so the read searches the address it just stored.
      const readable = await customerProxyApi(customer, 'real8-listings').get<
        Array<{ index: string; address: string }>
      >(`/v1/listings/search?q=${encodeURIComponent(address)}`);
      expect(readable.ok, `the customer reads the listing (${readable.status})`).toBe(true);
      expect(
        readable.body.some((row) => row.index === index),
        'the customer session sees the stored listing',
      ).toBe(true);

      await gotoAppPage(page, '/listings', 2_500);
      await waitForText(page, index, 20_000);
      const text = await visibleText(page);
      expect(text.includes(index), 'the listings page renders the stored listing').toBe(true);
      logStep(`product app listings page rendered ${index}`, 'app');
    },
  );

  test(
    'the appraisal page renders recorded appraisals with their accuracy tier',
    {
      annotation: {
        type: 'subtitle',
        description:
          'The appraisal page shows recorded appraisals and the accuracy tier of the matched ' +
          'postal prefix. If it cannot render them, a customer cannot see what their property ' +
          'was valued at or how confident the model was.',
      },
    },
    async ({ customer, operator }) => {
      const page = customer.page;
      const valuation = customerProxyApi(customer, 'real8-valuation');

      // The regression model is operator-owned (models:write is outside the
      // customer scope set); the customer writes and reads their own appraisals.
      const model = proxyApi(operator, 'real8-valuation');
      const seeded = await model.post<{ response_type?: string }>(
        '/v1/admin/regressions/seed',
        {},
      );
      expect(seeded.ok, 'the regression profile seeds').toBe(true);

      const recorded = await valuation.post<{ matched_prefix: string }>('/v1/appraisals', {
        postal_code: torontoPostalCode(),
        tax: 4000,
        square_feet: 1000,
      });
      expect(recorded.ok, `the appraisal records (${recorded.status})`).toBe(true);
      const matchedPrefix = recorded.body.matched_prefix;
      expect(
        matchedPrefix,
        'a Toronto postal code matches a seeded regression prefix',
      ).toBeTruthy();

      const none = await valuation.post<{ matched_prefix: string | null }>('/v1/appraisals', {
        postal_code: unknownPostalCode(),
        tax: 4000,
        square_feet: 1000,
      });
      expect(none.ok, 'the no-match appraisal records').toBe(true);
      expect(
        none.body.matched_prefix,
        'a postal code outside every prefix matches nothing (tier zero)',
      ).toBeNull();

      await gotoAppPage(page, '/appraisal', 2_500);
      // The page renders the matched PREFIX (the tier the model actually
      // matched), not the submitted postal code - for a run-scoped code the
      // exact six-character row may be absent and the five-character parent
      // is the match.
      await waitForText(page, matchedPrefix, 20_000);
      const text = await visibleText(page);
      expect(
        text.includes(matchedPrefix),
        'the appraisal page renders the recorded appraisals',
      ).toBe(true);
      logStep('product app appraisal page rendered the recorded appraisals', 'app');
    },
  );

  test(
    'the boards, agents and offices pages render the registry surfaces',
    {
      annotation: {
        type: 'subtitle',
        description:
          'Boards, agents and offices are the directory the product app reads to explain who ' +
          'lists a property and under which board. If those pages cannot render, the product ' +
          'cannot attribute a listing to its source.',
      },
    },
    async ({ customer }) => {
      const page = customer.page;

      await gotoAppPage(page, '/boards', 2_000);
      await waitForText(page, 'Boards', 20_000);
      expect(
        (await visibleText(page)).toLowerCase().includes('board'),
        'the boards page renders its registry surface',
      ).toBe(true);

      await gotoAppPage(page, '/agents', 2_000);
      await waitForText(page, 'Agents', 20_000);
      expect(
        (await visibleText(page)).toLowerCase().includes('agent'),
        'the agents page renders its directory surface',
      ).toBe(true);

      await gotoAppPage(page, '/offices', 2_000);
      await waitForText(page, 'Offices', 20_000);
      expect(
        (await visibleText(page)).toLowerCase().includes('office'),
        'the offices page renders its directory surface',
      ).toBe(true);
      logStep('product app boards, agents and offices pages rendered', 'app');
    },
  );

  test(
    'the places page renders the geocoded place index and the floorplans page renders designs',
    {
      annotation: {
        type: 'subtitle',
        description:
          'The places page shows every resolved address keyed by its digest, and the floorplans ' +
          'page shows the designs under edit. If either surface cannot render, a customer cannot ' +
          'locate a property or see its floorplan.',
      },
    },
    async ({ customer, operator }) => {
      const page = customer.page;
      const floorplan = customerProxyApi(customer, 'real8-floorplan');
      const suffix = runIdSuffix();
      const address = torontoAddress(suffix + 7);

      // The place index is operator-owned (places:write is outside the customer
      // scope set); the customer reads it. Designs are customer-writable.
      const geo = proxyApi(operator, 'real8-geo');
      const place = await geo.post<{ id: string }>('/v1/places/resolve', {
        address,
        latitude: 43.6487,
        longitude: -79.3818,
        postal_code: 'M5V 2T6',
        municipality: 'Toronto',
      });
      expect(place.ok, `the place resolves (${place.status})`).toBe(true);

      const design = await floorplan.post<{ id: string }>('/v1/designs', {
        name: `E2E Product Plan ${suffix}`,
        boundary: { plan: { corners: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 8 }, { x: 0, y: 8 }] } },
        rooms: [{ name: 'Living', corners: [0, 1, 2, 3] }],
      });
      expect(design.ok, `the design is stored (${design.status})`).toBe(true);

      await gotoAppPage(page, '/places', 2_500);
      await waitForText(page, address, 20_000);
      expect(
        (await visibleText(page)).includes(address),
        'the places page renders the resolved address',
      ).toBe(true);

      await gotoAppPage(page, '/floorplans', 2_500);
      await waitForText(page, 'Floorplans', 20_000);
      expect(
        (await visibleText(page)).toLowerCase().includes('floorplan'),
        'the floorplans page renders its designs surface',
      ).toBe(true);
      logStep('product app places and floorplans pages rendered', 'app');
    },
  );

  test(
    'the profile, subscription and legal pages render their surfaces',
    {
      annotation: {
        type: 'subtitle',
        description:
          'Profile, subscription and the legal pages are the account surfaces every customer ' +
          'expects. If any cannot render, a customer cannot see or manage their account.',
      },
    },
    async ({ customer }) => {
      const page = customer.page;

      await gotoAppPage(page, '/profile', 2_000);
      await waitForText(page, 'Profile', 20_000);
      expect((await visibleText(page)).toLowerCase().includes('profile'), 'profile page renders').toBe(
        true,
      );

      await gotoAppPage(page, '/subscription', 2_000);
      await waitForText(page, 'Subscription', 20_000);
      expect(
        (await visibleText(page)).toLowerCase().includes('subscription'),
        'subscription page renders',
      ).toBe(true);

      await gotoAppPage(page, '/privacy', 1_500);
      await waitForText(page, 'Privacy Policy', 20_000);
      expect(
        (await visibleText(page)).toLowerCase().includes('privacy'),
        'privacy policy page renders',
      ).toBe(true);

      await gotoAppPage(page, '/terms', 1_500);
      await waitForText(page, 'Terms of Service', 20_000);
      expect(
        (await visibleText(page)).toLowerCase().includes('terms'),
        'terms of service page renders',
      ).toBe(true);
      logStep('product app profile, subscription and legal pages rendered', 'app');
    },
  );

  test(
    'the workspace page renders the panel layout and the diagnostics page reports detector status',
    {
      annotation: {
        type: 'subtitle',
        description:
          'The workspace hosts the map, search, table and price panels; the diagnostics page is ' +
          'the developer health report. If either cannot render, the app loses its workspace ' +
          'tools or its honest runtime facts.',
      },
    },
    async ({ customer }) => {
      const page = customer.page;

      await gotoAppPage(page, '/workspace', 3_000);
      await waitForText(page, 'Workspace', 20_000);
      expect(
        (await visibleText(page)).toLowerCase().includes('workspace'),
        'workspace page renders its layout host',
      ).toBe(true);

      await gotoAppPage(page, '/diagnostics', 2_000);
      await waitForText(page, 'Diagnostics', 20_000);
      const diagnostics = await visibleText(page);
      expect(
        diagnostics.toLowerCase().includes('device capabilities') ||
          diagnostics.toLowerCase().includes('floorplan detectors'),
        'diagnostics page reports its health sections',
      ).toBe(true);
      logStep('product app workspace and diagnostics pages rendered', 'app');
    },
  );

  test(
    'the app signs out and returns to its sign-in screen',
    {
      annotation: {
        type: 'subtitle',
        description:
          'A customer leaves a shared device by signing out. If the app kept the session after ' +
          'sign-out, the next person at the browser would read the previous customer profile ' +
          'and saved workspace.',
      },
    },
    async ({ customer }) => {
      const page = customer.page;
      await gotoAppPage(page, '/verification', 2_000);
      await waitForText(page, 'Account Verification', 20_000);

      await click(page, 'Sign out', false, 15_000);
      await page.waitForTimeout(1_500);

      // The app returns to its sign-in landing (a Sign In button).
      const deadline = Date.now() + 20_000;
      let text = '';
      let signedOut = false;
      while (Date.now() < deadline) {
        text = await visibleText(page);
        if (/sign in/i.test(text) && /real estate intelligence/i.test(text)) {
          signedOut = true;
          break;
        }
        await page.waitForTimeout(400);
      }
      expect(
        signedOut,
        `Sign out must return the app to its sign-in screen, got:\n${text.slice(0, 400)}`,
      ).toBe(true);
      logStep('customer signed out of the product app', 'app');
    },
  );
});
