// SPDX-FileCopyrightText: Copyright Logically Magic Inc. <hello@logicallymagic.com>
// SPDX-FileCopyrightText: Copyright Hamid Jahanzad <Hamid@Jahanzad.com>
// SPDX-FileCopyrightText: Copyright Contributors to the Real8:E2E
// SPDX-License-Identifier: Apache-2.0

// floorplan.spec.ts - the floorplan operator journeys: register a detector with
// a non-empty label set; refuse a detection label outside it.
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
import { registryCode, runIdSuffix } from '../fixtures/testdata.js';

const OVERVIEW = PAGE_MANIFEST[4].pages[0];
const DESIGNS = PAGE_MANIFEST[4].pages[1];
const DETECTORS = PAGE_MANIFEST[4].pages[2];
const NEW_DETECTOR = PAGE_MANIFEST[4].pages[3];
const DETECTIONS = PAGE_MANIFEST[4].pages[4];

test.describe('Real8:Floorplan operator journeys', () => {
  test.describe.configure({ mode: 'serial' });

  test(
    'the operator seeds the deployment detector profile and it appears in the registry',
    {
      annotation: {
        type: 'subtitle',
        description:
          'A detection model is a registry row: code, family, label set and artifact key. ' +
          'Seeding the deployment profile is how an operator loads the models a fresh ' +
          'environment starts with; if it fails, no floorplan can be detected.',
      },
    },
    async ({ operator }) => {
      const floorplan = proxyApi(operator, 'real8-floorplan');
      const seeded = await floorplan.post<{ response_type?: string }>(
        '/v1/admin/detectors/seed',
        {},
      );
      expect(seeded.ok, `seeding the detector profile answers through the app BFF (${seeded.status})`).toBe(
        true,
      );

      const page = operator.page;
      await gotoRoute(page, DETECTORS.route, 1_500);
      await expectPagePaints(page, DETECTORS);
      await expectInView(page, 'efficientdet-lite0');

      const detectors = await floorplan.get<Array<{ code: string; labels: string | string[] }>>(
        '/v1/admin/detectors',
      );
      const seededRow = detectors.body.find((d) => d.code === 'efficientdet-lite0');
      expect(seededRow, 'the seeded efficientdet-lite0 detector landed').toBeTruthy();
      // The SDUI admin read renders the label set as the table cell value (a
      // comma-joined string); the typed read publishes it as an array. Either
      // shape is the same non-empty label set.
      const labelText = Array.isArray(seededRow?.labels)
        ? seededRow!.labels.join(',')
        : (seededRow?.labels ?? '');
      expect(labelText.split(',').filter((l) => l.trim().length > 0).length > 0).toBe(true);
      logStep('seeded detector profile', 'floorplan');
    },
  );

  test(
    'the operator registers a detector through the console form with its label set',
    {
      annotation: {
        type: 'subtitle',
        description:
          'A re-trained model is another detector row, never a release. If the operator cannot ' +
          'register a detector with its label set through the console, the vertical would need ' +
          'a deploy to ship a better detection model.',
      },
    },
    async ({ operator }) => {
      const page = operator.page;
      const suffix = runIdSuffix();
      const code = registryCode('e2e-det');

      await gotoRoute(page, NEW_DETECTOR.route, 1_500);
      await expectPagePaints(page, NEW_DETECTOR);

      await submitForm(
        page,
        [
          { label: 'Detector code', value: code },
          { label: 'Model family', value: 'efficientdet_lite1' },
          { label: 'Mean average precision', value: '0.5' },
          { label: 'Model object key', value: `floorplan/models/e2e-${suffix}/model.tflite` },
          { label: 'Labels', value: 'door1, table1, bed' },
        ],
        'Register detector',
        DETECTORS.title,
      );
      await expectPagePaints(page, DETECTORS);
      await expectInView(page, code);

      const floorplan = proxyApi(operator, 'real8-floorplan');
      const detectors = await floorplan.get<Array<{ code: string; labels: string | string[] }>>(
        '/v1/admin/detectors',
      );
      const row = detectors.body.find((d) => d.code === code);
      expect(row, `the registered detector ${code} is in the registry`).toBeTruthy();
      // The SDUI admin read renders the label set as the table cell value (a
      // comma-joined string, in the submitted order).
      const labels = Array.isArray(row?.labels)
        ? row!.labels
        : String(row?.labels ?? '')
            .split(',')
            .map((l) => l.trim());
      expect(labels, 'the detector carries the submitted label set').toEqual([
        'door1',
        'table1',
        'bed',
      ]);
      logStep(`registered detector ${code}`, 'floorplan');
    },
  );

  test(
    'the operator records a design and runs a detection whose label belongs to the detector',
    {
      annotation: {
        type: 'subtitle',
        description:
          'A detection names the design, the detector and the label it reported. The label ' +
          'must belong to the detector: if a foreign label were stored, the detections could ' +
          'not be trusted to explain what the model saw.',
      },
    },
    async ({ operator }) => {
      const page = operator.page;
      const floorplan = proxyApi(operator, 'real8-floorplan');
      const suffix = runIdSuffix();

      // Seed the detector profile and take the first active detector.
      const seeded = await floorplan.post<{ response_type?: string }>(
        '/v1/admin/detectors/seed',
        {},
      );
      expect(seeded.ok, 'the detector profile seeds before a detection runs').toBe(true);
      const detectors = await floorplan.get<Array<{ id: string; code: string; labels: string[] }>>(
        '/v1/detectors',
      );
      const detector = detectors.body[0];
      if (!detector) throw new Error('no detector registered to run a detection with');

      // A floorplan design (the boundary polygon and the room list).
      const design = await floorplan.post<{ id: string; name: string }>('/v1/designs', {
        name: `E2E Plan ${suffix}`,
        boundary: { plan: { corners: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 8 }, { x: 0, y: 8 }] } },
        rooms: [{ name: 'Living', corners: [0, 1, 2, 3] }],
      });
      expect(design.ok, `the design is stored (${design.status})`).toBe(true);

      // Run the detector with one label that belongs to its set and one that
      // does not: the in-set label is recorded, the foreign label is counted
      // as rejected, never stored.
      const allowed = detector.labels[0];
      const run = await floorplan.post<{
        detections: Array<{ label: string; design_id: string }>;
        rejected: number;
      }>('/v1/detections/detect', {
        design_id: design.body.id,
        detector_id: detector.id,
        image_object_key: `floorplan/uploads/${design.body.id}.png`,
        objects: [
          { label: allowed, bounding_box: [0.1, 0.1, 0.2, 0.2], confidence: 0.9 },
          { label: 'not-a-registered-label', bounding_box: [0.5, 0.5, 0.2, 0.2], confidence: 0.8 },
        ],
      });
      expect(run.ok, `the detection run answers (${run.status})`).toBe(true);
      expect(run.body.rejected, 'the foreign label is rejected, not stored').toBe(1);
      expect(
        run.body.detections.length === 1 && run.body.detections[0].label === allowed,
        'the in-set label is recorded',
      ).toBe(true);

      // The detections surface renders the recorded detection.
      await gotoRoute(page, DETECTIONS.route, 1_500);
      await expectPagePaints(page, DETECTIONS);
      await expectInView(page, allowed);
      logStep(`detection ran on design ${design.body.name} with label ${allowed}`, 'floorplan');
    },
  );

  test(
    'a detector with an empty label set is refused, never registered unlabelled',
    {
      annotation: {
        type: 'subtitle',
        description:
          'A detector that cannot name what it detected produces unlabelled detections, which ' +
          'is not a usable result. If an empty label set were accepted, the model could never ' +
          'report a door or a table and the floorplan surface would be noise.',
      },
    },
    async ({ operator, strict }) => {
      const floorplan = proxyApi(operator, 'real8-floorplan');
      strict.expectHttpFailure(/\/v1\/detectors$/, 400);

      const refused = await floorplan.post<unknown>('/v1/detectors', {
        code: registryCode('empty-labels'),
        model_family: 'efficientdet_lite1',
        average_precision: 0.4,
        model_object_key: 'floorplan/models/empty/model.tflite',
        labels: [],
      });
      expect(refused.status, 'an empty label set must be refused').toBe(400);
      logStep('detector with empty label set refused with HTTP 400', 'floorplan');
    },
  );

  test(
    'the console designs page renders the floorplan design registry',
    {
      annotation: {
        type: 'subtitle',
        description:
          'A design is a floorplan under edit: a boundary polygon and the room list. If the ' +
          'designs surface cannot render, an operator cannot see which plans exist in the ' +
          'environment.',
      },
    },
    async ({ operator }) => {
      const page = operator.page;
      await gotoRoute(page, DESIGNS.route, 1_500);
      await expectPagePaints(page, DESIGNS);
      const text = await visibleText(page);
      expect(text.toLowerCase().includes('design'), 'the designs card paints').toBe(true);
      logStep('floorplan designs surface rendered', 'floorplan');
    },
  );
});
