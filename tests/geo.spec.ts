// SPDX-FileCopyrightText: Copyright Logically Magic Inc. <hello@logicallymagic.com>
// SPDX-FileCopyrightText: Copyright Hamid Jahanzad <Hamid@Jahanzad.com>
// SPDX-FileCopyrightText: Copyright Contributors to the Real8:E2E
// SPDX-License-Identifier: Apache-2.0

// geo.spec.ts - the geo operator journeys: resolve an address digest to one
// place, reject conflicting coordinates, and reject range-checked input.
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
} from '../fixtures/console.js';
import { logStep } from '../fixtures/log.js';
import { PAGE_MANIFEST } from '../fixtures/pages.js';
import { torontoAddress, runIdSuffix } from '../fixtures/testdata.js';

const OVERVIEW = PAGE_MANIFEST[5].pages[0];
const PLACES = PAGE_MANIFEST[5].pages[1];
const ADDRESSES = PAGE_MANIFEST[5].pages[2];
const RESOLVE = PAGE_MANIFEST[5].pages[3];
const SCHOOLS = PAGE_MANIFEST[5].pages[4];
const MALLS = PAGE_MANIFEST[5].pages[5];

test.describe('Real8:Geo operator journeys', () => {
  test.describe.configure({ mode: 'serial' });

  test(
    'the operator resolves an address to one geocoded place and it appears in the index',
    {
      annotation: {
        type: 'subtitle',
        description:
          'Every listing address resolves to one geocoded place with a stable digest, so map, ' +
          'search and valuation all agree on the same coordinates. If the resolve fails, the ' +
          'same property can be placed twice or not at all.',
      },
    },
    async ({ operator }) => {
      const page = operator.page;
      const geo = proxyApi(operator, 'real8-geo');
      const suffix = runIdSuffix();
      const address = torontoAddress(suffix);

      await gotoRoute(page, RESOLVE.route, 1_500);
      await expectPagePaints(page, RESOLVE);

      await submitForm(
        page,
        [
          { label: 'Address', value: address },
          { label: 'Latitude', value: '43.6487' },
          { label: 'Longitude', value: '-79.3818' },
          { label: 'Postal code', value: 'M5V 2T6' },
          { label: 'Municipality', value: 'Toronto' },
        ],
        'Resolve address',
        PLACES.title,
      );
      await expectPagePaints(page, PLACES);
      await expectInView(page, address);

      const places = await geo.get<Array<{ id: string; address: string; address_digest: string }>>(
        '/v1/admin/places',
      );
      const place = places.body.find((p) => p.address === address);
      expect(place, `the place for ${address} is indexed`).toBeTruthy();
      expect(place?.address_digest, 'the place carries a derived address digest').toMatch(
        /^[0-9a-f]{64}$/,
      );

      // A repeat resolve with the SAME coordinates returns the existing place
      // (one place per digest), never a duplicate.
      const again = await geo.post<{ id: string; address_digest: string }>('/v1/places/resolve', {
        address,
        latitude: 43.6487,
        longitude: -79.3818,
      });
      expect(again.ok, 'the repeat resolve answers').toBe(true);
      expect(again.body.id, 'the repeat resolve returns the same place id').toBe(place!.id);
      logStep(`resolved and repeat-resolved ${address} to one place`, 'geo');
    },
  );

  test(
    'a conflicting resolve for the same address digest is refused',
    {
      annotation: {
        type: 'subtitle',
        description:
          'One address digest resolves to one place. If the same address could resolve to ' +
          'different coordinates, a listing would move on the map every time geo saw it and ' +
          'the place index would silently disagree with itself.',
      },
    },
    async ({ operator, strict }) => {
      const geo = proxyApi(operator, 'real8-geo');
      const address = torontoAddress(runIdSuffix());
      strict.expectHttpFailure(/\/v1\/places\/resolve$/, 409);

      const conflicting = await geo.post<unknown>('/v1/places/resolve', {
        address,
        latitude: 43.7000,
        longitude: -79.4000,
      });
      expect(
        conflicting.status,
        'the same address digest with different coordinates must conflict',
      ).toBe(409);
      logStep('conflicting place resolve refused with HTTP 409', 'geo');
    },
  );

  test(
    'an out-of-range coordinate is refused at the boundary, never stored',
    {
      annotation: {
        type: 'subtitle',
        description:
          'Coordinates are range-checked: a latitude past the pole is not a place. If an ' +
          'out-of-range coordinate were stored, the geohash and the map projection would be ' +
          'meaningless for the address.',
      },
    },
    async ({ operator, strict }) => {
      const geo = proxyApi(operator, 'real8-geo');
      strict.expectHttpFailure(/\/v1\/places\/resolve$/, 400);

      const refused = await geo.post<unknown>('/v1/places/resolve', {
        address: torontoAddress(runIdSuffix() + 1),
        latitude: 95,
        longitude: -79.38,
      });
      expect(refused.status, 'a latitude past 90 degrees must be refused').toBe(400);
      logStep('out-of-range latitude refused with HTTP 400', 'geo');
    },
  );

  test(
    'the operator saves a school and a mall through the console forms and the nearby reads return them',
    {
      annotation: {
        type: 'subtitle',
        description:
          'Schools and malls are operator-provisioned rows the map, the listing detail and the ' +
          'globe read instead of a client-side asset file. If the console form did not store ' +
          'the submitted row, a nearby search would come back empty for a place the operator ' +
          'just entered.',
      },
    },
    async ({ operator }) => {
      const page = operator.page;
      const geo = proxyApi(operator, 'real8-geo');
      const suffix = runIdSuffix();
      const schoolCode = String(100000 + (suffix % 899999));
      const schoolName = `E2E School ${suffix}`;
      const mallName = `E2E Mall ${suffix}`;

      await gotoRoute(page, SCHOOLS.route, 1_500);
      await expectPagePaints(page, SCHOOLS);

      await submitForm(
        page,
        [
          { label: 'Code', value: schoolCode },
          { label: 'Name', value: schoolName },
          { label: 'Level', value: '1' },
          { label: 'Grades', value: 'JK-6' },
          { label: 'Latitude', value: '43.6487' },
          { label: 'Longitude', value: '-79.3818' },
        ],
        'Save school',
        SCHOOLS.title,
      );
      await expectPagePaints(page, SCHOOLS);
      await expectInView(page, schoolName);

      const schools = await geo.get<Array<{ code: number; name: string }>>('/v1/admin/schools');
      expect(
        schools.body.some((s) => s.name === schoolName),
        'the saved school is stored (the console form stores the submitted row)',
      ).toBe(true);

      await gotoRoute(page, MALLS.route, 1_500);
      await expectPagePaints(page, MALLS);

      await submitForm(
        page,
        [
          { label: 'Name', value: mallName },
          { label: 'Address', value: '10 Dundas St E, Toronto, ON' },
          { label: 'Stores', value: '35' },
          { label: 'Latitude', value: '43.656693' },
          { label: 'Longitude', value: '-79.380691' },
        ],
        'Save mall',
        MALLS.title,
      );
      await expectPagePaints(page, MALLS);
      await expectInView(page, mallName);

      const malls = await geo.get<Array<{ name: string }>>('/v1/admin/malls');
      expect(
        malls.body.some((m) => m.name === mallName),
        'the saved mall is stored (the console form stores the submitted row)',
      ).toBe(true);

      // The nearby public reads return the operator-provisioned rows.
      const nearbySchools = await geo.get<Array<{ name: string }>>('/v1/schools?lat=43.6487&lng=-79.3818&radius_km=5');
      expect(nearbySchools.ok, 'the nearby school read answers').toBe(true);
      expect(
        nearbySchools.body.some((s) => s.name === schoolName),
        'the nearby school read returns the saved school',
      ).toBe(true);

      const nearbyMalls = await geo.get<Array<{ name: string }>>('/v1/malls?lat=43.656693&lng=-79.380691&radius_km=5');
      expect(nearbyMalls.ok, 'the nearby mall read answers').toBe(true);
      expect(
        nearbyMalls.body.some((m) => m.name === mallName),
        'the nearby mall read returns the saved mall',
      ).toBe(true);
      logStep(`saved school ${schoolName} and mall ${mallName}`, 'geo');
    },
  );

  test(
    'a building tile with no stored geometry is refused, never fabricated',
    {
      annotation: {
        type: 'subtitle',
        description:
          'A building tile is cached footprint geometry addressed by zoom, x and y. A tile ' +
          'with no stored geometry must answer 404 so the map paints nothing rather than an ' +
          'invented shape.',
      },
    },
    async ({ operator, strict }) => {
      const geo = proxyApi(operator, 'real8-geo');
      strict.expectHttpFailure(/\/v1\/building-tiles\//, 404);

      const tile = await geo.get<unknown>('/v1/building-tiles/19/999999/999999');
      expect(tile.status, 'an absent building tile must answer 404').toBe(404);
      logStep('absent building tile refused with HTTP 404', 'geo');
    },
  );

  test(
    'the console address digests page renders the registry surface',
    {
      annotation: {
        type: 'subtitle',
        description:
          'The address digest registry is how an operator sees that two listing spellings ' +
          'collapse to one digest. If the surface cannot render, the dedupe promise is invisible.',
      },
    },
    async ({ operator }) => {
      const page = operator.page;
      await gotoRoute(page, ADDRESSES.route, 1_500);
      await expectPagePaints(page, ADDRESSES);
      const text = await visibleText(page);
      expect(text.toLowerCase().includes('address'), 'the address digest surface paints').toBe(true);
      logStep('address digests surface rendered', 'geo');
    },
  );

  test(
    'the geo overview renders the place index card',
    {
      annotation: {
        type: 'subtitle',
        description:
          'The geo overview states the place index posture - one digest, one place. If the ' +
          'surface cannot render, an operator cannot confirm what the index holds.',
      },
    },
    async ({ operator }) => {
      const page = operator.page;
      await gotoRoute(page, OVERVIEW.route, 1_500);
      await expectPagePaints(page, OVERVIEW);
      logStep('geo overview rendered', 'geo');
    },
  );
});
