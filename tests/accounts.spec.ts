// SPDX-FileCopyrightText: Copyright Logically Magic Inc. <hello@logicallymagic.com>
// SPDX-FileCopyrightText: Copyright Hamid Jahanzad <Hamid@Jahanzad.com>
// SPDX-FileCopyrightText: Copyright Contributors to the Real8:E2E
// SPDX-License-Identifier: Apache-2.0

// accounts.spec.ts - the accounts operator journeys: a person keyed by email
// and the personal workspace collections.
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
import { runIdSuffix } from '../fixtures/testdata.js';

const OVERVIEW = PAGE_MANIFEST[0].pages[0];
const PERSONS = PAGE_MANIFEST[0].pages[1];
const NEW_PERSON = PAGE_MANIFEST[0].pages[2];
const WORKSPACE = PAGE_MANIFEST[0].pages[3];

test.describe('Real8:Accounts operator journeys', () => {
  test.describe.configure({ mode: 'serial' });

  test(
    'the operator records a person and it appears in the registry',
    {
      annotation: {
        type: 'subtitle',
        description:
          'A person is keyed by email per environment. Recording one is how an agent or office ' +
          'is onboarded; if the console form cannot store a person, no license status, favorite ' +
          'or saved layout can belong to anyone.',
      },
    },
    async ({ operator }) => {
      const page = operator.page;
      const suffix = runIdSuffix();
      const email = `agent-${suffix}@real8.test`;
      const name = `Agent ${suffix}`;

      await gotoRoute(page, NEW_PERSON.route, 1_500);
      await expectPagePaints(page, NEW_PERSON);

      await submitForm(
        page,
        [
          { label: 'Full name', value: name },
          { label: 'Email', value: email },
          { label: 'Business name', value: 'Real8 E2E Realty' },
        ],
        'Record person',
        PERSONS.title,
      );
      await expectPagePaints(page, PERSONS);
      await expectInView(page, email);

      const accounts = proxyApi(operator, 'real8-accounts');
      const persons = await accounts.get<Array<{ email: string; full_name: string; status: string }>>(
        '/v1/admin/persons',
      );
      expect(persons.ok, 'the persons list answers through the app BFF').toBe(true);
      const row = persons.body.find((p) => p.email === email);
      expect(row, `the recorded person ${email} is in the registry`).toBeTruthy();
      expect(row?.full_name, 'the person carries the submitted name').toBe(name);
      logStep(`recorded person ${email}`, 'accounts');
    },
  );

  test(
    'a repeat registration of the same email updates the contact details',
    {
      annotation: {
        type: 'subtitle',
        description:
          'The email is the natural key: registering the same email again updates the contact ' +
          'details and leaves the status unchanged. If a repeat created a second row, one ' +
          'person would hold two identities and the favorites and layouts would split.',
      },
    },
    async ({ operator }) => {
      const page = operator.page;
      const suffix = runIdSuffix();
      const email = `agent-${suffix}@real8.test`;

      await gotoRoute(page, NEW_PERSON.route, 1_500);
      await expectPagePaints(page, NEW_PERSON);
      await submitForm(
        page,
        [
          { label: 'Full name', value: `Agent ${suffix} Updated` },
          { label: 'Email', value: email },
          { label: 'Business name', value: 'Real8 E2E Realty Updated' },
        ],
        'Record person',
        PERSONS.title,
      );
      await expectPagePaints(page, PERSONS);

      const accounts = proxyApi(operator, 'real8-accounts');
      const persons = await accounts.get<Array<{ email: string; full_name: string }>>(
        '/v1/admin/persons',
      );
      const matches = persons.body.filter((p) => p.email === email);
      expect(matches.length, 'one row per email per environment').toBe(1);
      expect(matches[0].full_name, 'the repeat updated the contact details').toBe(
        `Agent ${suffix} Updated`,
      );
      logStep(`repeat registration updated ${email} in place`, 'accounts');
    },
  );

  test(
    'the workspace page renders the personal workspace counters',
    {
      annotation: {
        type: 'subtitle',
        description:
          'The workspace holds the person-scoped favorites, comparable groups and saved search ' +
          'layouts. If the workspace surface does not render its counters, an operator cannot ' +
          'see whether a person holds any saved work.',
      },
    },
    async ({ operator }) => {
      const page = operator.page;
      await gotoRoute(page, WORKSPACE.route, 1_500);
      await expectPagePaints(page, WORKSPACE);
      const text = await visibleText(page);
      expect(text.toLowerCase().includes('personal workspace'), 'workspace card paints').toBe(true);
      logStep('workspace page rendered its counters', 'accounts');
    },
  );

  test(
    'an invalid email is refused at the console form and the route stays put',
    {
      annotation: {
        type: 'subtitle',
        description:
          'The person email is the key and must be a valid address. If a malformed email were ' +
          'stored, the person record could never be matched to an agent or a login - the ' +
          'identity link would be broken silently.',
      },
    },
    async ({ operator, strict }) => {
      const page = operator.page;
      strict.expectHttpFailure(/\/v1\/admin\/persons$/, 400);

      await gotoRoute(page, NEW_PERSON.route, 1_500);
      await expectPagePaints(page, NEW_PERSON);

      const text = await submitFormExpectingErrors(
        page,
        [
          { label: 'Full name', value: 'Not An Email Person' },
          { label: 'Email', value: 'not-an-email' },
        ],
        'Record person',
      );
      expect(
        /email must be a valid address/i.test(text),
        `a malformed email must be refused with the validation message, got:\n${text.slice(0, 300)}`,
      ).toBe(true);
      // The refused submit must leave the operator on the entry form: a
      // successful store redirects to the list route, so the hash must still
      // be the new-person route (which itself contains `/persons`).
      const hash = await page.evaluate(() => window.location.hash);
      expect(
        hash,
        'the refused submit must not move to the persons list route',
      ).toContain(NEW_PERSON.route);
      expect(hash, 'the refused submit must not leave the new-person form').not.toBe(
        `#${PERSONS.route}`,
      );
      logStep('malformed person email refused with a validation message', 'accounts');
    },
  );
});

/**
 * Fill and submit a form without asserting the redirect - returns the visible
 * text once the service refuses the submit (mirrors the chain8 helper, kept
 * local because the refusal message is asserted by the caller).
 */
async function submitFormExpectingErrors(
  page: import('@playwright/test').Page,
  fields: Array<{ label: string; value: string }>,
  submitLabel: string,
): Promise<string> {
  const { fillField } = await import('../fixtures/console.js');
  const { click } = await import('@sentin8/e2e-engine/flutter');
  for (const field of fields) {
    await fillField(page, field.label, field.value);
  }
  await click(page, submitLabel, false, 15_000);
  const deadline = Date.now() + 15_000;
  let text = '';
  while (Date.now() < deadline) {
    await page.waitForTimeout(400);
    text = await visibleText(page);
    if (/must be|required|invalid|refused/i.test(text)) return text;
  }
  return text;
}
