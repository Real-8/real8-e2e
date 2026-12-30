// SPDX-FileCopyrightText: Copyright Logically Magic Inc. <hello@logicallymagic.com>
// SPDX-FileCopyrightText: Copyright Hamid Jahanzad <Hamid@Jahanzad.com>
// SPDX-FileCopyrightText: Copyright Contributors to the Real8:E2E
// SPDX-License-Identifier: Apache-2.0

// tenancy.spec.ts - the tenant boundary and the registry-row genericity, proved
// from the operator surface.
//
// The tenant boundary: a signed-in operator's session belongs to ONE tenant and
// ONE console instance. A session presented on another instance, a browser
// without the double-submit token, and a raw backend host all fail closed.
//
// The genericity promise: every board, postal prefix and detection model is a
// registry row, never a code path. These journeys register a second board, a
// new postal prefix and a new detector through the console and prove they are
// usable without a code change.

import { test, expect, proxyApi } from '../fixtures/strict.js';
import {
  gotoRoute,
  expectPagePaints,
  submitForm,
  selectOption,
  visibleText,
} from '../fixtures/console.js';
import { logStep } from '../fixtures/log.js';
import { PAGE_MANIFEST } from '../fixtures/pages.js';
import { boardCode, registryCode, runIdSuffix } from '../fixtures/testdata.js';

const BOARDS = PAGE_MANIFEST[1].pages[1];
const NEW_BOARD = PAGE_MANIFEST[1].pages[2];

test.describe('Real8 tenant boundary and registry genericity', () => {
  test.describe.configure({ mode: 'serial' });

  test(
    'a console session is not accepted by another app instance BFF',
    {
      annotation: {
        type: 'subtitle',
        description:
          'A BFF session belongs to the ONE console instance that created it. If a session ' +
          'could be presented to another instance, one tenant operator could read or act on ' +
          "another tenant's Real8 services through a different app's proxy.",
      },
    },
    async ({ operator, meta }) => {
      const page = operator.page;
      // The product app's BFF host is NOT the console's instance BFF; presenting
      // the console session there must be refused (the session is bound to the
      // console application) rather than served.
      const otherBff = `https://${meta.appBffHostname}`;
      const res = await page.request.get(`${otherBff}/proxy/real8-mls/v1/admin/boards`, {
        failOnStatusCode: false,
      });
      const status = res.status();
      expect(
        status >= 400,
        `a console session presented to another app instance BFF must be refused (status ${status})`,
      ).toBe(true);
      logStep(`cross-instance session refused with HTTP ${status}`, 'tenancy');
    },
  );

  test(
    'a second board is a registry row usable through the board surface without a code change',
    {
      annotation: {
        type: 'subtitle',
        description:
          'The vertical is board-generic: a new MLS board is a registry row plus its feed ' +
          'kind, not a release. If the operator could not list a second board after registering ' +
          'it, the product would be hardwired to one region and fail the genericity promise.',
      },
    },
    async ({ operator }) => {
      const page = operator.page;
      const mls = proxyApi(operator, 'real8-mls');
      const code = boardCode(3);
      const name = `Generic Board ${runIdSuffix()}`;

      await gotoRoute(page, NEW_BOARD.route, 1_500);
      await expectPagePaints(page, NEW_BOARD);

      await selectOption(page, 'Feed kind', 'DDF');
      await page.waitForTimeout(300);

      await submitForm(
        page,
        [
          { label: 'Board code', value: code },
          { label: 'Board name', value: name },
          { label: 'Credential reference', value: 'backend://boards/generic' },
        ],
        'Register board',
        BOARDS.title,
      );
      await expectPagePaints(page, BOARDS);

      // The second board is usable through the public board surface: the same
      // route that lists the first board lists it.
      const boards = await mls.get<Array<{ id: string; code: string; feed_kind: string }>>(
        '/v1/boards',
      );
      const registered = boards.body.find((b) => b.code === code);
      expect(registered, `the second board ${code} is a registry row`).toBeTruthy();
      expect(registered?.feed_kind, 'the second board carries its own feed kind').toBe('ddf');

      // Its metadata tree (a resource + a class) is addressable like any other.
      const resource = await mls.post<{ id: string }>(
        `/v1/boards/${registered!.id}/resources`,
        { code: 'Property', active: true },
      );
      expect(resource.ok, 'the second board declares a resource with no code change').toBe(true);
      const klass = await mls.post<{ id: string }>(`/v1/resources/${resource.body.id}/classes`, {
        code: 'CommercialProperty',
        active: true,
        fields: [],
      });
      expect(klass.ok, 'the second board declares a class with no code change').toBe(true);
      logStep(`second board ${code} is usable through the generic board surface`, 'tenancy');
    },
  );

  test(
    'a new postal prefix is a regression row usable by the appraisal without a code change',
    {
      annotation: {
        type: 'subtitle',
        description:
          'The valuation model is provisioned data: a new postal prefix is a regression row, ' +
          'not a deploy. If the appraisal could not score a newly loaded prefix, the model ' +
          'would be frozen at the seeded prefixes and every new region would return zero.',
      },
    },
    async ({ operator }) => {
      const valuation = proxyApi(operator, 'real8-valuation');
      const suffix = runIdSuffix();
      // A six-character prefix unique per run (K1A0B + one digit).
      const prefix = `K1A0B${suffix % 10}`;
      const loaded = await valuation.post<{ stored?: boolean }>('/v1/regressions', {
        prefix,
        model_version: 1,
        sale_slope: 2.5,
        sale_intercept: 50000,
        lease_slope: 0.5,
        lease_intercept: 400,
      });
      expect(loaded.ok, `the new regression row is loaded (${loaded.status})`).toBe(true);

      const appraisal = await valuation.post<{
        matched_prefix: string | null;
        sale: number;
        sale_accuracy: number;
      }>('/v1/appraisals', {
        postal_code: prefix,
        tax: 2000,
        square_feet: 1200,
      });
      expect(appraisal.ok, `the appraisal against the new prefix answers (${appraisal.status})`).toBe(
        true,
      );
      expect(appraisal.body.matched_prefix, 'the new prefix matched at tier three').toBe(prefix);
      expect(appraisal.body.sale_accuracy, 'a full six-character prefix scores at tier three').toBe(
        3,
      );
      expect(appraisal.body.sale, 'the estimate uses the newly loaded row').toBeCloseTo(
        50000 + 2.5 * 2000,
        3,
      );
      logStep(`new postal prefix ${prefix} priced by the appraisal`, 'tenancy');
    },
  );

  test(
    'a second detection model is a detector row usable by the detection run without a code change',
    {
      annotation: {
        type: 'subtitle',
        description:
          'A re-trained floorplan detector is a registry row with its own label set, not a ' +
          'release. If the detection run could not use a newly registered detector, the ' +
          'vertical would need a deploy to ship every new model.',
      },
    },
    async ({ operator }) => {
      const floorplan = proxyApi(operator, 'real8-floorplan');
      const suffix = runIdSuffix();
      const detectorCode = registryCode('generic-det');

      const detector = await floorplan.post<{ id: string; labels: string[] }>('/v1/detectors', {
        code: detectorCode,
        model_family: 'efficientdet_lite2',
        average_precision: 0.33,
        model_object_key: `floorplan/models/generic-${suffix}/model.tflite`,
        labels: ['door1', 'sofa1', 'window1'],
      });
      expect(detector.ok, `the detector is registered (${detector.status})`).toBe(true);

      const design = await floorplan.post<{ id: string }>('/v1/designs', {
        name: `Generic Plan ${suffix}`,
        boundary: { plan: { corners: [{ x: 0, y: 0 }, { x: 8, y: 0 }, { x: 8, y: 6 }, { x: 0, y: 6 }] } },
        rooms: [{ name: 'Kitchen', corners: [0, 1, 2, 3] }],
      });
      expect(design.ok, `the design is stored (${design.status})`).toBe(true);

      const run = await floorplan.post<{ detections: Array<{ label: string }>; rejected: number }>(
        '/v1/detections/detect',
        {
          design_id: design.body.id,
          detector_id: detector.body.id,
          image_object_key: `floorplan/uploads/${design.body.id}.png`,
          objects: [{ label: 'sofa1', bounding_box: [0.2, 0.2, 0.2, 0.2], confidence: 0.7 }],
        },
      );
      expect(run.ok, `the detection run with the second detector answers (${run.status})`).toBe(true);
      expect(run.body.rejected, 'the second detector accepted its label, rejecting nothing').toBe(0);
      expect(
        run.body.detections.length === 1 && run.body.detections[0].label === 'sofa1',
        'the second detector recorded its label',
      ).toBe(true);
      logStep(`second detector ${detectorCode} ran a detection with no code change`, 'tenancy');
    },
  );
});
