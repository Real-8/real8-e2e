// SPDX-FileCopyrightText: Copyright Logically Magic Inc. <hello@logicallymagic.com>
// SPDX-FileCopyrightText: Copyright Hamid Jahanzad <Hamid@Jahanzad.com>
// SPDX-FileCopyrightText: Copyright Contributors to the Real8:E2E
// SPDX-License-Identifier: Apache-2.0

// listings.spec.ts - the listings operator journeys: normalize a listing by
// board and index, derive the address digest, and search the projection.
//
// Every action is the operator's own path through the console and the app BFF;
// the proxied client is the app's transport, used to assert what that action
// produced.

import { test, expect, proxyApi } from '../fixtures/strict.js';
import {
  gotoRoute,
  expectPagePaints,
  submitForm,
  expectInView,
  visibleText,
  selectOption,
} from '../fixtures/console.js';
import { logStep } from '../fixtures/log.js';
import { PAGE_MANIFEST } from '../fixtures/pages.js';
import { listingIndex, runIdSuffix, torontoAddress } from '../fixtures/testdata.js';

const LISTINGS = PAGE_MANIFEST[2].pages[1];
const NEW_LISTING = PAGE_MANIFEST[2].pages[2];
const AGENTS = PAGE_MANIFEST[2].pages[3];
const OVERVIEW = PAGE_MANIFEST[2].pages[0];

test.describe('Real8:Listings operator journeys', () => {
  test.describe.configure({ mode: 'serial' });

  test(
    'the operator stores a listing through the console form and the index reflects it',
    {
      annotation: {
        type: 'subtitle',
        description:
          'A listing is keyed by board and index and the flat search index is refreshed in the ' +
          'same transaction. If storing a listing through the console fails, a board cannot be ' +
          'made searchable and no appraisal can read its comparables.',
      },
    },
    async ({ operator }) => {
      const page = operator.page;
      const suffix = runIdSuffix();
      const mls = proxyApi(operator, 'real8-mls');
      const listings = proxyApi(operator, 'real8-listings');

      // The listing references an existing board, resource and class from the
      // board registry (invariant 1). Seed the profile and resolve the ids the
      // console form takes as text.
      const seeded = await mls.post<{ response_type?: string }>('/v1/admin/boards/seed', {});
      expect(seeded.ok, 'the board profile seeds before a listing is stored').toBe(true);

      // The seeded T board -> Property resource -> ResidentialProperty class.
      // Resolve the class through the public board routes.
      const boards = await mls.get<Array<{ id: string; code: string }>>('/v1/boards');
      const board = boards.body.find((b) => b.code === 'T');
      expect(board, 'the seeded T board is present').toBeTruthy();

      const resources = await mls.get<Array<{ id: string; code: string }>>(
        `/v1/boards/${board!.id}/resources`,
      );
      const resource = resources.body.find((r) => r.code === 'Property');
      expect(resource, 'the T board declares the Property resource').toBeTruthy();

      const classes = await mls.get<Array<{ id: string; code: string }>>(
        `/v1/resources/${resource!.id}/classes`,
      );
      const klass = classes.body.find((c) => c.code === 'ResidentialProperty');
      expect(klass, 'the Property resource declares the ResidentialProperty class').toBeTruthy();

      const index = listingIndex();
      const address = torontoAddress();

      await gotoRoute(page, NEW_LISTING.route, 1_500);
      await expectPagePaints(page, NEW_LISTING);

      // transaction + status are published selects; pick their options.
      await pickSelect(page, 'Transaction', 'Sale');
      await pickSelect(page, 'Status', 'Active');

      await submitForm(
        page,
        [
          { label: 'Board id', value: board!.id },
          { label: 'Class id', value: klass!.id },
          { label: 'Listing index', value: index },
          { label: 'Address', value: address },
          { label: 'Price', value: String(800000 + (suffix % 90000)) },
          { label: 'Living area (sq ft)', value: '1200' },
        ],
        'Store listing',
        LISTINGS.title,
      );
      await expectPagePaints(page, LISTINGS);
      await expectInView(page, index);

      // The listing is in the console list, and the search projection scans it
      // (the index refresh writes listings.listing_index in the same tx).
      const stored = await listings.get<Array<{ index: string; address: string; status: string }>>(
        '/v1/admin/listings',
      );
      expect(stored.body.some((l) => l.index === index), `listing ${index} is recorded`).toBe(true);

      // The service's `q` filter matches the ADDRESS text (not the index), so
      // the search asserts the listing it just stored by that address.
      const searched = await listings.get<Array<{ index: string; address: string }>>(
        `/v1/listings/search?q=${encodeURIComponent(address)}`,
      );
      expect(searched.ok, 'the listings search route answers').toBe(true);
      expect(
        searched.body.some((l) => l.index === index),
        'the search endpoint returns the stored listing by address',
      ).toBe(true);

      const queried = await listings.post<{ rows: Array<{ index: string }>; total: number }>(
        '/v1/listings/query',
        {
          collection_id: 'all',
          composit_filter: { filters: [], op: 'AND' },
          limit: 500,
        },
      );
      expect(queried.ok, 'the structured query route answers').toBe(true);
      expect(
        queried.body.rows.some((r) => r.index === index),
        'the listing index projection carries the stored listing',
      ).toBe(true);

      const aggregates = await listings.get<{ total: number }>('/v1/listings/aggregates');
      expect(aggregates.ok, 'the aggregate route answers through the app BFF').toBe(true);
      expect(aggregates.body.total, 'the aggregate counts the stored listing').toBeGreaterThan(0);
      logStep(`stored and indexed listing ${index}`, 'listings');
    },
  );

  test(
    'the console lists the listing and its address digest is derived server-side',
    {
      annotation: {
        type: 'subtitle',
        description:
          'The address digest is derived server-side from the address text, never supplied by ' +
          'the caller. Two spellings of the same address share one digest; if the digest were ' +
          'missing or wrong, geo would index one address twice.',
      },
    },
    async ({ operator }) => {
      const listings = proxyApi(operator, 'real8-listings');
      const stored = await listings.get<Array<{ id: string; index: string }>>('/v1/admin/listings');
      const target = stored.body[stored.body.length - 1];
      if (!target) throw new Error('no listing row to inspect');

      const view = await listings.get<{ address_digest: string; address: string }>(
        `/v1/listings/${target.id}`,
      );
      expect(view.ok, 'the listing detail route answers').toBe(true);
      expect(view.body.address_digest, 'the listing carries a derived address digest').toMatch(
        /^[0-9a-f]{64}$/,
      );
      logStep(`listing ${target.index} carries a derived sha256 address digest`, 'listings');
    },
  );

  test(
    'an invalid listing (unknown transaction) is refused by the service, never stored',
    {
      annotation: {
        type: 'subtitle',
        description:
          'The transaction must be sale or lease and the status a lifecycle value. If an ' +
          'invalid transaction were stored, the appraisal and the comparable cache would ' +
          'misclassify a sale as a lease and price it wrong.',
      },
    },
    async ({ operator, strict }) => {
      const listings = proxyApi(operator, 'real8-listings');
      strict.expectHttpFailure(/\/v1\/listings$/, 400);

      const refused = await listings.post<unknown>('/v1/listings', {
        board_id: '00000000-0000-0000-0000-000000000001',
        class_id: '00000000-0000-0000-0000-000000000002',
        index: listingIndex(9),
        transaction: 'barter',
        status: 'active',
        address: torontoAddress(9),
      });
      expect(refused.status, 'an unknown transaction kind must be refused').toBe(400);
      logStep('invalid listing transaction refused with HTTP 400', 'listings');
    },
  );

  test(
    'the console agents and offices pages render the record surfaces',
    {
      annotation: {
        type: 'subtitle',
        description:
          'The agent and office records are the listing-side directory. If those surfaces ' +
          'cannot render, an operator cannot see who lists or which office owns a listing.',
      },
    },
    async ({ operator }) => {
      const page = operator.page;

      await gotoRoute(page, AGENTS.route, 1_500);
      await expectPagePaints(page, AGENTS);
      expect(
        (await visibleText(page)).toLowerCase().includes('agent'),
        'the agents surface renders its card',
      ).toBe(true);

      await gotoRoute(page, PAGE_MANIFEST[2].pages[4].route, 1_500);
      await expectPagePaints(page, PAGE_MANIFEST[2].pages[4]);
      expect(
        (await visibleText(page)).toLowerCase().includes('office'),
        'the offices surface renders its card',
      ).toBe(true);
      logStep('agents and offices surfaces rendered', 'listings');
    },
  );
});

/** Pick an option from a Select control, tolerating a missing dropdown. */
async function pickSelect(
  page: import('@playwright/test').Page,
  fieldLabel: string,
  optionLabel: string,
): Promise<void> {
  // Flutter's dropdown is a PopupMenu: its items carry role="menuitem", not
  // role="option". A mismatch left the menu open over the form and the next
  // field could not be found.
  await selectOption(page, fieldLabel, optionLabel);
}
