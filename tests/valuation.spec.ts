// SPDX-FileCopyrightText: Copyright Logically Magic Inc. <hello@logicallymagic.com>
// SPDX-FileCopyrightText: Copyright Hamid Jahanzad <Hamid@Jahanzad.com>
// SPDX-FileCopyrightText: Copyright Contributors to the Real8:E2E
// SPDX-License-Identifier: Apache-2.0

// valuation.spec.ts - the valuation operator journeys: load regression rows and
// appraise at tier three, two and one; return zero with tier zero on no match.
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
import { torontoPostalCode, unknownPostalCode, runIdSuffix } from '../fixtures/testdata.js';

const OVERVIEW = PAGE_MANIFEST[3].pages[0];
const APPRAISALS = PAGE_MANIFEST[3].pages[1];
const REGRESSIONS = PAGE_MANIFEST[3].pages[2];
const NEW_REGRESSION = PAGE_MANIFEST[3].pages[3];

test.describe('Real8:Valuation operator journeys', () => {
  test.describe.configure({ mode: 'serial' });

  test(
    'the operator seeds the deployment regression profile and it appears in the model page',
    {
      annotation: {
        type: 'subtitle',
        description:
          'The regression coefficients per postal prefix are provisioned data, not code ' +
          'constants. Seeding the deployment profile is how an operator loads a fresh model; if ' +
          'it fails, every appraisal returns zero with tier zero.',
      },
    },
    async ({ operator }) => {
      const valuation = proxyApi(operator, 'real8-valuation');
      const seeded = await valuation.post<{ response_type?: string }>(
        '/v1/admin/regressions/seed',
        {},
      );
      expect(seeded.ok, `seeding the regression profile answers through the app BFF (${seeded.status})`).toBe(
        true,
      );

      const page = operator.page;
      await gotoRoute(page, REGRESSIONS.route, 1_500);
      await expectPagePaints(page, REGRESSIONS);
      await expectInView(page, 'M5V2T6');

      const rows = await valuation.get<Array<{ prefix: string; model_version: number }>>(
        '/v1/admin/regressions',
      );
      expect(
        rows.body.some((r) => r.prefix === 'M5V2T6' && r.model_version === 1),
        'the seeded M5V2T6 row landed at model version 1',
      ).toBe(true);
      logStep('seeded regression profile', 'valuation');
    },
  );

  test(
    'the operator loads one regression row through the console form',
    {
      annotation: {
        type: 'subtitle',
        description:
          'A re-trained model is another regression row, never a release. If the operator ' +
          'cannot load a row through the console, the vertical would need a deploy to reprice a ' +
          'postal prefix.',
      },
    },
    async ({ operator }) => {
      const page = operator.page;
      const suffix = runIdSuffix();
      const prefix = `K1A0B${suffix % 10}`;

      await gotoRoute(page, NEW_REGRESSION.route, 1_500);
      await expectPagePaints(page, NEW_REGRESSION);

      await submitForm(
        page,
        [
          { label: 'Postal prefix', value: prefix },
          { label: 'Model version', value: '1' },
          { label: 'Sale slope', value: '4.25' },
          { label: 'Sale intercept', value: '110000' },
          { label: 'Lease slope', value: '1.05' },
          { label: 'Lease intercept', value: '875' },
        ],
        'Store regression row',
        REGRESSIONS.title,
      );
      await expectPagePaints(page, REGRESSIONS);
      await expectInView(page, prefix);

      const valuation = proxyApi(operator, 'real8-valuation');
      const rows = await valuation.get<Array<{ prefix: string; sale_slope: number }>>(
        '/v1/admin/regressions',
      );
      const row = rows.body.find((r) => r.prefix === prefix);
      expect(row, `the loaded regression row ${prefix} is in the model`).toBeTruthy();
      expect(row?.sale_slope, 'the row carries the submitted slope').toBeCloseTo(4.25, 5);
      logStep(`loaded regression row ${prefix}`, 'valuation');
    },
  );

  test(
    'an appraisal at the full six-character prefix scores at tier three',
    {
      annotation: {
        type: 'subtitle',
        description:
          'A full six-character postal prefix is the most specific row and scores at tier ' +
          'three. If the tier resolution were wrong, a confident estimate would be published ' +
          'under a weaker accuracy claim - or the other way round, hiding the best match.',
      },
    },
    async ({ operator }) => {
      const valuation = proxyApi(operator, 'real8-valuation');

      // `M5V2T6` is the seeded six-character row at model version 1:
      //   sale  = 120000 + 5.5 * tax, lease = 900 + 1.2 * square_feet
      const tax = 4000;
      const squareFeet = 1000;

      const appraisal = await valuation.post<{
        sale: number;
        lease: number;
        sale_accuracy: number;
        lease_accuracy: number;
        matched_prefix: string | null;
        model_version: number;
      }>('/v1/appraisals', {
        postal_code: 'M5V2T6',
        tax,
        square_feet: squareFeet,
      });
      expect(appraisal.ok, `the appraisal answers through the app BFF (${appraisal.status})`).toBe(
        true,
      );
      expect(appraisal.body.matched_prefix, 'the six-character row matched').toBe('M5V2T6');
      expect(appraisal.body.sale_accuracy, 'the full prefix scores at tier three').toBe(3);
      expect(appraisal.body.lease_accuracy, 'the lease estimate shares the tier').toBe(3);
      expect(appraisal.body.sale, 'sale = intercept + slope * tax').toBeCloseTo(
        120000 + 5.5 * tax,
        3,
      );
      expect(appraisal.body.lease, 'lease = intercept + slope * square_feet').toBeCloseTo(
        900 + 1.2 * squareFeet,
        3,
      );
      expect(appraisal.body.model_version, 'the estimate names its model version').toBe(1);

      // The appraisal appears on the console appraisals page.
      const page = operator.page;
      await gotoRoute(page, APPRAISALS.route, 1_500);
      await expectPagePaints(page, APPRAISALS);
      await expectInView(page, 'M5V2T6');
      logStep('six-character appraisal scored at tier three', 'valuation');
    },
  );

  test(
    'an appraisal at a five-character and a four-character prefix scores at tier two and one',
    {
      annotation: {
        type: 'subtitle',
        description:
          'A five-character prefix scores at tier two and a four-character prefix at tier one. ' +
          'If the fallback order were wrong, a coarse row would be reported as an exact match - ' +
          'the accuracy claim every appraisal carries would be a lie.',
      },
    },
    async ({ operator }) => {
      const valuation = proxyApi(operator, 'real8-valuation');
      const tax = 3500;
      const squareFeet = 800;

      // `M5V2T9` -> the five-character row M5V2T (4.8 * tax + 145000).
      const tierTwo = await valuation.post<{
        sale: number;
        sale_accuracy: number;
        matched_prefix: string | null;
      }>('/v1/appraisals', { postal_code: 'M5V2T9', tax, square_feet: squareFeet });
      expect(tierTwo.ok, 'the tier-two appraisal answers').toBe(true);
      expect(tierTwo.body.matched_prefix, 'the five-character row matched').toBe('M5V2T');
      expect(tierTwo.body.sale_accuracy, 'a five-character prefix scores at tier two').toBe(2);
      expect(tierTwo.body.sale, 'the sale estimate uses the M5V2T row').toBeCloseTo(
        145000 + 4.8 * tax,
        3,
      );

      // A four-character tier only matches the SAME postal code's first four
      // characters, so use a postal code whose first four characters are the
      // seeded `M5V2` prefix.
      const tierOne = await valuation.post<{
        sale: number;
        sale_accuracy: number;
        matched_prefix: string | null;
      }>('/v1/appraisals', { postal_code: 'M5V29Z', tax, square_feet: squareFeet });
      expect(tierOne.ok, 'the tier-one appraisal answers').toBe(true);
      expect(tierOne.body.matched_prefix, 'the four-character row matched').toBe('M5V2');
      expect(tierOne.body.sale_accuracy, 'a four-character prefix scores at tier one').toBe(1);
      expect(tierOne.body.sale, 'the sale estimate uses the M5V2 row').toBeCloseTo(
        130000 + 5.1 * tax,
        3,
      );
      logStep('five and four character prefixes scored at tier two and one', 'valuation');
    },
  );

  test(
    'an appraisal with no matching prefix returns zero with tier zero, never a fabricated value',
    {
      annotation: {
        type: 'subtitle',
        description:
          'No matching regression row returns zero with an accuracy tier of zero. If a missing ' +
          'prefix produced an estimate, the deployment would invent a property value with no ' +
          'model behind it - the most dangerous failure a valuation surface can have.',
      },
    },
    async ({ operator }) => {
      const valuation = proxyApi(operator, 'real8-valuation');
      const postalCode = unknownPostalCode();

      const none = await valuation.post<{
        sale: number;
        lease: number;
        sale_accuracy: number;
        lease_accuracy: number;
        matched_prefix: string | null;
        model_version: number;
      }>('/v1/appraisals', { postal_code: postalCode, tax: 4000, square_feet: 1000 });
      expect(none.ok, `the no-match appraisal is recorded honestly (${none.status})`).toBe(true);
      expect(none.body.sale, 'no matching row returns zero sale').toBe(0);
      expect(none.body.lease, 'no matching row returns zero lease').toBe(0);
      expect(none.body.sale_accuracy, 'no matching row returns tier zero').toBe(0);
      expect(none.body.lease_accuracy, 'no matching row returns tier zero').toBe(0);
      expect(none.body.matched_prefix, 'no matching row names no prefix').toBeNull();
      expect(none.body.model_version, 'no matching row uses no model').toBe(0);
      logStep(`postal code ${postalCode} returned zero with tier zero`, 'valuation');
    },
  );

  test(
    'an out-of-band appraisal input is refused with the accepted band',
    {
      annotation: {
        type: 'subtitle',
        description:
          'The accepted tax and living-area bands keep a confident estimate from being ' +
          'computed over implausible input. If an out-of-band request were clamped or accepted ' +
          'silently, the appraisal would be garbage with a confident accuracy tier.',
      },
    },
    async ({ operator, strict }) => {
      const valuation = proxyApi(operator, 'real8-valuation');
      strict.expectHttpFailure(/\/v1\/appraisals$/, 400);

      const refused = await valuation.post<unknown>('/v1/appraisals', {
        postal_code: torontoPostalCode(),
        tax: 50,
        square_feet: 900,
      });
      expect(refused.status, 'a tax under the band minimum must be refused').toBe(400);
      logStep('out-of-band appraisal refused with HTTP 400', 'valuation');
    },
  );

  test(
    'the console valuation overview renders the regression model card',
    {
      annotation: {
        type: 'subtitle',
        description:
          'The valuation overview states the model posture - the tier rules and that no match ' +
          'returns zero. If the surface cannot render, an operator cannot confirm which model ' +
          'version the environment runs.',
      },
    },
    async ({ operator }) => {
      const page = operator.page;
      await gotoRoute(page, OVERVIEW.route, 1_500);
      await expectPagePaints(page, OVERVIEW);
      const text = await visibleText(page);
      expect(
        text.toLowerCase().includes('tier'),
        'the overview states the accuracy tiers',
      ).toBe(true);
      logStep('valuation overview rendered its regression model card', 'valuation');
    },
  );
});
