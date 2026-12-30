// SPDX-FileCopyrightText: Copyright Logically Magic Inc. <hello@logicallymagic.com>
// SPDX-FileCopyrightText: Copyright Hamid Jahanzad <Hamid@Jahanzad.com>
// SPDX-FileCopyrightText: Copyright Contributors to the Real8:E2E
// SPDX-License-Identifier: Apache-2.0

// mls.spec.ts - the MLS operator journeys: register a board and capture its
// metadata tree; reject an inline credential.
//
// Every action is the operator's own path through the console and the app BFF;
// the proxied client is the app's transport, used to assert what that action
// produced.

import { test, expect, proxyApi } from '../fixtures/strict.js';
import {
  gotoRoute,
  expectPagePaints,
  submitForm,
  selectOption,
  expectInView,
  visibleText,
} from '../fixtures/console.js';
import { logStep } from '../fixtures/log.js';
import { PAGE_MANIFEST } from '../fixtures/pages.js';
import { boardCode, runIdSuffix } from '../fixtures/testdata.js';

const OVERVIEW = PAGE_MANIFEST[1].pages[0];
const BOARDS = PAGE_MANIFEST[1].pages[1];
const NEW_BOARD = PAGE_MANIFEST[1].pages[2];
const RESOURCES = PAGE_MANIFEST[1].pages[3];
const CLASSES = PAGE_MANIFEST[1].pages[4];

test.describe('Real8:MLS operator journeys', () => {
  test.describe.configure({ mode: 'serial' });

  test(
    'the operator seeds the deployment board profile and it appears in the registry',
    {
      annotation: {
        type: 'subtitle',
        description:
          'A registered MLS board is a registry row, not a release. The embedded deployment ' +
          'profile carries the board metadata tree every listing normalizes against; if seeding ' +
          'fails, no listing can be stored.',
      },
    },
    async ({ operator }) => {
      // The seed apply is a service endpoint the console has no button for:
      // it is the operator's provisioning action through the app BFF (the same
      // transport the console uses).
      const mls = proxyApi(operator, 'real8-mls');
      const seeded = await mls.post<{ response_type?: string }>('/v1/admin/boards/seed', {});
      expect(seeded.ok, `seeding the board profile answers through the app BFF (${seeded.status})`).toBe(
        true,
      );

      const page = operator.page;
      await gotoRoute(page, BOARDS.route, 1_500);
      await expectPagePaints(page, BOARDS);
      await expectInView(page, 'Toronto');

      const boards = await mls.get<Array<{ code: string; name: string; active: boolean }>>(
        '/v1/admin/boards',
      );
      expect(boards.body.some((b) => b.code === 'T' && b.name === 'Toronto'), 'the seeded board T/ Toronto landed').toBe(
        true,
      );
      logStep('seeded MLS board profile', 'mls');
    },
  );

  test(
    'the operator registers a second board through the console and it appears in the registry',
    {
      annotation: {
        type: 'subtitle',
        description:
          'A second board - another region, another feed shape - is a board row plus its ' +
          'metadata, with no release. If registering a board through the console fails, the ' +
          'vertical cannot onboard another region without shipping code.',
      },
    },
    async ({ operator }) => {
      const page = operator.page;
      const suffix = runIdSuffix();
      const code = boardCode();
      const name = `E2E Board ${suffix}`;

      await gotoRoute(page, NEW_BOARD.route, 1_500);
      await expectPagePaints(page, NEW_BOARD);

      // Feed kind is a published select: pick RETS through the rendered
      // dropdown (the option list is the contract between form and record).
      await selectOption(page, 'Feed kind', 'RETS');
      await page.waitForTimeout(300);

      await submitForm(
        page,
        [
          { label: 'Board code', value: code },
          { label: 'Board name', value: name },
          { label: 'Credential reference', value: 'backend://boards/e2e-board' },
        ],
        'Register board',
        BOARDS.title,
      );
      await expectPagePaints(page, BOARDS);
      await expectInView(page, name);

      const mls = proxyApi(operator, 'real8-mls');
      const boards = await mls.get<Array<{ code: string; name: string; feed_kind: string }>>(
        '/v1/admin/boards',
      );
      const row = boards.body.find((b) => b.code === code);
      expect(row, `the registered board ${code} is in the registry`).toBeTruthy();
      expect(row?.name, 'the board carries the submitted name').toBe(name);
      expect(row?.feed_kind, 'the board carries the selected feed kind').toBe('rets');
      logStep(`registered board ${code}`, 'mls');
    },
  );

  test(
    'the operator captures the metadata tree: the board declares a resource, the resource a class, the class its fields',
    {
      annotation: {
        type: 'subtitle',
        description:
          'The board metadata tree is the single source of board metadata: a board declares ' +
          'resources, a resource declares classes, a class declares the fields captured from ' +
          "the board's own table. If the tree cannot be captured, listings cannot normalize " +
          'against the board.',
      },
    },
    async ({ operator }) => {
      const page = operator.page;
      const suffix = runIdSuffix();
      const code = boardCode();
      const mls = proxyApi(operator, 'real8-mls');

      // Register a board with the metadata tree through the API first: the
      // console page shows the tree the API captured.
      const created = await mls.post<{ id: string }>('/v1/boards', {
        code,
        name: `Tree Board ${suffix}`,
        feed_kind: 'rets',
        credential_ref: 'backend://boards/tree',
        active: true,
      });
      expect(created.ok, `registering the board for the metadata tree (${created.status})`).toBe(
        true,
      );
      const boardId = created.body.id;

      const resource = await mls.post<{ id: string }>(`/v1/boards/${boardId}/resources`, {
        code: 'Property',
        active: true,
      });
      expect(resource.ok, 'the board declares a resource').toBe(true);

      const klass = await mls.post<{ id: string }>(`/v1/resources/${resource.body.id}/classes`, {
        code: 'ResidentialProperty',
        active: true,
        fields: [
          {
            system_name: 'MLS',
            standard_name: 'ListingKey',
            visible_name: 'MLS Number',
            field_type: 'Character',
            repeating: false,
          },
          {
            system_name: 'ListPrice',
            standard_name: 'ListPrice',
            visible_name: 'List Price',
            field_type: 'Decimal',
            repeating: false,
          },
        ],
      });
      expect(klass.ok, 'the resource declares a class with its fields').toBe(true);

      const fields = await mls.get<Array<{ system_name: string; visible_name: string }>>(
        `/v1/classes/${klass.body.id}/fields`,
      );
      expect(fields.ok, 'the class exposes its field list').toBe(true);
      expect(
        fields.body.some((f) => f.system_name === 'MLS' && f.visible_name === 'MLS Number'),
        'the class carries the captured fields',
      ).toBe(true);

      // The console surfaces the tree: the resources and classes pages render
      // the captured metadata rows.
      await gotoRoute(page, RESOURCES.route, 1_500);
      await expectPagePaints(page, RESOURCES);
      await expectInView(page, 'Property');

      await gotoRoute(page, CLASSES.route, 1_500);
      await expectPagePaints(page, CLASSES);
      await expectInView(page, 'ResidentialProperty');
      logStep(`board ${code} metadata tree rendered on the console`, 'mls');
    },
  );

  test(
    'a board credential must be a secret reference, never an inline secret value',
    {
      annotation: {
        type: 'subtitle',
        description:
          'A board credential is a secret reference resolved at call time. If the service ' +
          'stored an inline credential value, a board password would sit in the registry ' +
          'table in plaintext - the deployment would leak the accounts the board feed uses.',
      },
    },
    async ({ operator, strict }) => {
      const mls = proxyApi(operator, 'real8-mls');
      strict.expectHttpFailure(/\/v1\/boards$/, 400);

      const refused = await mls.post<unknown>('/v1/boards', {
        code: boardCode(2),
        name: 'Inline Secret Board',
        feed_kind: 'rets',
        credential_ref: 'my secret password with spaces',
        active: true,
      });
      expect(
        refused.status,
        'an inline credential value (not a secret reference) must be refused',
      ).toBe(400);
      logStep('inline board credential refused with HTTP 400', 'mls');
    },
  );

  test(
    'the console board settings page shows the credential posture and environment',
    {
      annotation: {
        type: 'subtitle',
        description:
          'The settings page is the operator proof of the MLS posture - the environment the ' +
          'registry belongs to and that credentials are references, never values. If it shows ' +
          'nothing, an operator cannot confirm the board registry is bound to this env.',
      },
    },
    async ({ operator, meta }) => {
      const page = operator.page;
      await gotoRoute(page, PAGE_MANIFEST[1].pages[5].route, 1_500);
      await expectPagePaints(page, PAGE_MANIFEST[1].pages[5]);
      const text = await visibleText(page);
      expect(
        text.toLowerCase().includes('secret reference') ||
          text.toLowerCase().includes('credential'),
        'the settings page states the credential posture',
      ).toBe(true);
      expect(
        text.toLowerCase().includes(meta.envId.toLowerCase()),
        'the settings page shows the run env id',
      ).toBe(true);
      logStep('MLS settings page states the credential posture', 'mls');
    },
  );
});
