// SPDX-FileCopyrightText: Copyright Logically Magic Inc. <hello@logicallymagic.com>
// SPDX-FileCopyrightText: Copyright Hamid Jahanzad <Hamid@Jahanzad.com>
// SPDX-FileCopyrightText: Copyright Contributors to the Real8:E2E
// SPDX-License-Identifier: Apache-2.0

// sdui_pages.spec.ts - every operator page the Real8 services publish renders.
//
// The service suites assert behaviour over the API and touch the two or three
// pages a scenario needs. That leaves the REST of the console unexamined, and
// the failure mode is silent: a page whose widget definition is wrong, or whose
// `data_endpoint` does not exist, paints an error string and no test notices.
//
// This walks every SDUI page in all six Real8 services and asserts that it
// reached a real definition. It is deliberately shallow - one navigation per
// page - because its job is coverage of the SURFACE, not of any one behaviour.
// The scenario specs cover depth.

import { test, expect } from '../fixtures/strict.js';
import { gotoRoute, expectPagePaints, visibleText } from '../fixtures/console.js';
import { PAGE_MANIFEST, allPages } from '../fixtures/pages.js';
import { logStep } from '../fixtures/log.js';

test.describe('SDUI pages - every operator page renders', () => {
  test.describe.configure({ mode: 'serial' });

  test(
    'every page of accounts, mls, listings, valuation, floorplan and geo loads without an error',
    {
      annotation: {
        type: 'subtitle',
        description:
          'The console is the product surface, so a page that cannot load is a feature an ' +
          'operator does not have. This walks every SDUI page and fails on any error state, so ' +
          'a broken widget definition or a missing data endpoint is caught even when no scenario ' +
          'happens to visit that page.',
      },
    },
    async ({ operator }) => {
      test.setTimeout(300_000);
      const page = operator.page;

      await gotoRoute(page, PAGE_MANIFEST[0].pages[0].route, 2_000);
      await expectPagePaints(page, PAGE_MANIFEST[0].pages[0]);

      let painted = 1;
      for (const service of PAGE_MANIFEST) {
        const api = await page.request.get(`${operator.bff}/proxy/${service.service}/v1/health`, {
          failOnStatusCode: false,
        });
        expect(api.status(), `${service.service} answers its health route`).toBe(200);
        for (const spec of service.pages) {
          if (spec.route === PAGE_MANIFEST[0].pages[0].route) continue;
          await gotoRoute(page, spec.route);
          await expectPagePaints(page, spec);
          painted += 1;
          logStep(`[SDUI] ${service.service} ${spec.route} rendered "${spec.title}"`, 'pages');
        }
      }

      expect(
        painted,
        `every manifest page must have painted (${allPages().length} listed)`,
      ).toBe(allPages().length);
    },
  );

  test(
    'the console settings page shows the tenant runtime context and session scopes',
    {
      annotation: {
        type: 'subtitle',
        description:
          'The console settings page is the operator proof of which tenant, app and signing ' +
          'boundary the console is bound to. If it shows a placeholder tenant or no scopes, the ' +
          'console is mis-bound and every action it takes lands in the wrong place.',
      },
    },
    async ({ operator, meta }) => {
      const page = operator.page;
      await gotoRoute(page, '/settings', 1_500);
      await page.waitForTimeout(1_000);

      const text = (await visibleText(page)).toLowerCase();
      expect(text.includes('settings'), 'settings page renders its heading').toBe(true);
      expect(
        text.includes('organization_id') && text.includes('environment_id'),
        'settings page states the tenant identity',
      ).toBe(true);
      expect(
        text.includes(meta.envId.toLowerCase()),
        'settings page shows the run env id (the console is bound to this env)',
      ).toBe(true);
      expect(
        text.includes('real8:'),
        'settings page lists the operator session scopes from the console instance group',
      ).toBe(true);
      logStep('console settings page states the tenant posture and session scopes', 'pages');
    },
  );
});
