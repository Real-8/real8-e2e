// SPDX-FileCopyrightText: Copyright Logically Magic Inc. <hello@logicallymagic.com>
// SPDX-FileCopyrightText: Copyright Hamid Jahanzad <Hamid@Jahanzad.com>
// SPDX-FileCopyrightText: Copyright Contributors to the Real8:E2E
// SPDX-License-Identifier: Apache-2.0

// sdui_contract.spec.ts - the console manifest must match what the services
// actually publish.
//
// The page walk asserts the console PAINTS each page in `fixtures/pages.ts`.
// That catches a broken widget, but it cannot catch a service that added a page
// the manifest never listed: the new page simply is never walked. This contract
// compares the manifest against the service's own published definition
// (`GET /v1/admin/ui/{page}` through the app's BFF) and asserts, per page, that
// the title the console will paint is the title the service published and that
// every page the manifest lists really resolves.
//
// It runs over the BFF proxy like every other spec: no direct service host.

import { test, expect, proxyApi } from '../fixtures/strict.js';
import { logStep } from '../fixtures/log.js';
import { PAGE_MANIFEST } from '../fixtures/pages.js';
import type { ProxyService } from '../fixtures/session.js';

/** The SDUI page envelope the service returns. */
interface PageEnvelope {
  response_type?: string;
  page?: { title?: string; widgets?: unknown[]; actions?: unknown[] };
  message?: string;
}

test.describe('Real8 SDUI contract - manifest matches the published pages', () => {
  test.describe.configure({ mode: 'serial' });

  test(
    'every manifest page resolves to a definition with the manifest title',
    {
      annotation: {
        type: 'subtitle',
        description:
          'The console manifest is the list of pages the suite proves render. If a service ' +
          'renames a page title or drops a page, the manifest would keep asserting a title the ' +
          'service no longer publishes - so the walk would fail for the wrong reason, or a page ' +
          'would silently stop being covered.',
      },
    },
    async ({ operator }) => {
      let checked = 0;
      for (const service of PAGE_MANIFEST) {
        const api = proxyApi(operator, service.service as ProxyService);
        for (const spec of service.pages) {
          // The hash route is `/{service}/{page}`; the published page route is
          // the page segment the service dispatches.
          const page = spec.route.slice(service.service.length + 2);
          const res = await api.get<PageEnvelope>(`/v1/admin/ui/${encodeURIComponent(page)}`);
          expect(
            res.ok,
            `${service.service} page "${page}" must resolve through the app BFF (status ${res.status})`,
          ).toBe(true);
          expect(
            res.body.response_type,
            `${service.service} "${page}" must answer with an SDUI page`,
          ).toBe('page');
          expect(
            res.body.page?.title,
            `${service.service} "${page}" title must match the manifest title`,
          ).toBe(spec.title);
          expect(
            Array.isArray(res.body.page?.widgets) && res.body.page!.widgets!.length > 0,
            `${service.service} "${page}" must publish at least one widget`,
          ).toBe(true);
          checked += 1;
        }
      }
      expect(checked, 'every manifest page was checked against its service').toBe(
        PAGE_MANIFEST.reduce((n, s) => n + s.pages.length, 0),
      );
      logStep(`manifest matched ${checked} published page definitions`, 'contract');
    },
  );

  test(
    'an unknown page route is refused by every service, never fabricated',
    {
      annotation: {
        type: 'subtitle',
        description:
          'A page the service does not publish must be refused. If a service answered an ' +
          'unknown route with a page envelope, the console would paint a surface that does not ' +
          'exist and an operator could act on nothing.',
      },
    },
    async ({ operator }) => {
      for (const service of PAGE_MANIFEST) {
        const api = proxyApi(operator, service.service as ProxyService);
        const res = await api.get<PageEnvelope>('/v1/admin/ui/does-not-exist');
        expect(
          res.status,
          `${service.service} must refuse an unknown page route`,
        ).toBe(404);
      }
      logStep('every service refused an unknown SDUI page route', 'contract');
    },
  );

  test(
    'every select field publishes at least one option (a select with none cannot be set)',
    {
      annotation: {
        type: 'subtitle',
        description:
          'A select form field renders a dropdown. If a service publishes a select with no ' +
          'options, the operator sees an empty control and can never submit the form - the page ' +
          'looks like a journey but is a dead end. Every select must carry its vocabulary.',
      },
    },
    async ({ operator }) => {
      let selects = 0;
      for (const service of PAGE_MANIFEST) {
        const api = proxyApi(operator, service.service as ProxyService);
        for (const spec of service.pages) {
          const page = spec.route.slice(service.service.length + 2);
          const res = await api.get<PageEnvelope>(`/v1/admin/ui/${encodeURIComponent(page)}`);
          const widgets = (res.body.page?.widgets ?? []) as Array<{
            type?: string;
            fields?: Array<{ label?: string; field_type?: string; options?: unknown[] }>;
            props?: { fields?: Array<{ label?: string; field_type?: string; options?: unknown[] }> };
          }>;
          for (const widget of widgets) {
            if (widget.type !== 'Form') continue;
            // The wire form carries `fields` directly on the widget (a widget
            // envelope nests them in `props` in some SDK builds); read both so
            // the contract checks the shape the service actually publishes.
            for (const field of widget.fields ?? widget.props?.fields ?? []) {
              if (field.field_type !== 'select') continue;
              selects += 1;
              expect(
                Array.isArray(field.options) && field.options!.length > 0,
                `${service.service} "${page}" select "${field.label}" must publish options`,
              ).toBe(true);
            }
          }
        }
      }
      expect(selects, 'at least one select field was checked').toBeGreaterThan(0);
      logStep(`checked ${selects} select field(s) carry options`, 'contract');
    },
  );
});
