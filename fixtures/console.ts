// SPDX-FileCopyrightText: Copyright Logically Magic Inc. <hello@logicallymagic.com>
// SPDX-FileCopyrightText: Copyright Hamid Jahanzad <Hamid@Jahanzad.com>
// SPDX-FileCopyrightText: Copyright Contributors to the Real8:E2E
// SPDX-License-Identifier: Apache-2.0

// fixtures/console.ts - driving the Real8:Admin console as an operator.
//
// The console is a Flutter web app: the DOM carries one canvas and every
// control lives in the Flutter semantics tree. Its pages are server-driven:
// the shell paints `#/{service}/{page}` and each page definition is fetched
// from the owning service (`GET /v1/admin/ui/{page}`) through the app's BFF.
//
// This module owns the console-specific mechanics the shared engine does not
// know about: the hash route grammar, the error states an SDUI page can render,
// waiting for a page title to paint, and the form driver's post-submit
// behaviour (a redirect lands on the service's list route).

import type { Page } from '@playwright/test';
import {
  click,
  texts,
  type as flutterType,
  waitForSemantics,
  waitForText,
} from '@sentin8/e2e-engine/flutter';
import { logStep } from './log.js';

/**
 * The renderer's failure strings. Each is a distinct defect:
 *  - "Unknown admin UI page"  -> the route is not in the service's dispatch
 *  - "No page definition"      -> the response had no `page` envelope
 *  - "Unknown service"         -> the console cannot resolve the BFF client
 *  - "Empty response (status"  -> the service answered non-2xx
 *  - "Unknown widget type"     -> the page carries a widget the console cannot paint
 */
const BROKEN_PAGE_RE =
  /Unknown admin UI page|No page definition|Unknown service|Empty response \(status|Unknown widget type|Failed to load|Page not found/i;

/** One console hash route (`/{service}/{page}`). */
export interface ConsoleRoute {
  /** The hash route, e.g. `/real8-mls/boards`. */
  route: string;
  /** The page title the owning service publishes for it. */
  title: string;
  /** A card heading the page renders - proves the widget payload painted. */
  card: string;
}

/** Navigate the console shell to a hash route and let the page fetch. */
export async function gotoRoute(page: Page, route: string, settleMs = 1_200): Promise<void> {
  const target = route.startsWith('/') ? route : `/${route}`;
  await page.evaluate((r: string) => {
    window.location.hash = `#${r}`;
    window.dispatchEvent(new Event('hashchange'));
  }, target);
  await waitForSemantics(page, 15_000).catch(() => undefined);
  await page.waitForTimeout(settleMs);
}

/** Read the visible semantics text of the console, however it was laid out. */
export async function visibleText(page: Page): Promise<string> {
  const harvested = await texts(page).catch(() => [] as string[]);
  return harvested.join('\n');
}

/**
 * Wait until a page's title paints, failing on any renderer error state.
 *
 * The bar is about ERROR STATES, not data: a fresh environment legitimately
 * shows an empty-state message. What a page may never do is fail to load.
 */
export async function expectPagePaints(page: Page, spec: ConsoleRoute, timeoutMs = 25_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let text = '';
  let painted = false;
  while (Date.now() < deadline) {
    text = await visibleText(page);
    if (BROKEN_PAGE_RE.test(text)) {
      throw new Error(`${spec.route} rendered an error instead of the page:\n${text.slice(0, 600)}`);
    }
    if (text.toLowerCase().includes(spec.title.toLowerCase())) {
      painted = true;
      break;
    }
    await page.waitForTimeout(400);
  }
  if (!painted) {
    throw new Error(`${spec.route} never showed its title "${spec.title}".\nPage text was:\n${text.slice(0, 600)}`);
  }
  // The card heading follows the title paint; allow it a little longer.
  const cardDeadline = Date.now() + 10_000;
  while (Date.now() < cardDeadline) {
    text = await visibleText(page);
    if (text.toLowerCase().includes(spec.card.toLowerCase())) return;
    await page.waitForTimeout(300);
  }
  throw new Error(
    `${spec.route} showed its title but never painted its card "${spec.card}".\n` +
      `Page text was:\n${text.slice(0, 600)}`,
  );
}

/** One field to fill in a console form. */
export interface ConsoleField {
  /** The field's semantics label, exactly as the service publishes it. */
  label: string;
  /** The value to enter. */
  value: string;
}

/** Fill one labelled field and tab out so Flutter's form validation runs. */
export async function fillField(page: Page, label: string, value: string): Promise<void> {
  await flutterType(page, label, value);
  await page.waitForTimeout(100);
  await page.keyboard.press('Tab');
  await page.waitForTimeout(50);
}

/**
 * Pick an option from a Select field: click the select control (its semantics
 * label is the field label), then the option with the given label.
 */
export async function selectOption(page: Page, fieldLabel: string, optionLabel: string): Promise<void> {
  const control = page.getByRole('button', { name: fieldLabel, exact: false }).first();
  if ((await control.count()) > 0) {
    await control.click().catch(() => undefined);
  } else {
    await click(page, fieldLabel, false, 8_000).catch(() => undefined);
  }
  await page.waitForTimeout(350);
  // Flutter's dropdown paints its items with role="menuitem" (a PopupMenu),
  // not role="option": matching only `option` left the menu open over the
  // form, so the next field could not be found.
  for (const role of ['menuitem', 'option'] as const) {
    const item = page.getByRole(role, { name: optionLabel, exact: false }).first();
    if ((await item.count()) > 0) {
      await item.click().catch(() => undefined);
      await page.waitForTimeout(350);
      return;
    }
  }
  await click(page, optionLabel, false, 8_000).catch(() => undefined);
  await page.waitForTimeout(350);
}

/**
 * Fill and submit a console form, then confirm the service redirected.
 *
 * A successful submit answers with an SDUI redirect, so the console navigates
 * to the service's list route. The caller names that route; the driver waits
 * for the list title to paint.
 */
export async function submitForm(
  page: Page,
  fields: ConsoleField[],
  submitLabel: string,
  redirectTitle: string,
  redirectTimeoutMs = 30_000,
): Promise<void> {
  for (const field of fields) {
    await fillField(page, field.label, field.value);
  }
  await click(page, submitLabel, false, 15_000);
  logStep(`submitted "${submitLabel}" (${fields.length} field(s))`, 'console');
  const deadline = Date.now() + redirectTimeoutMs;
  let text = '';
  while (Date.now() < deadline) {
    await page.waitForTimeout(400);
    text = await visibleText(page);
    if (BROKEN_PAGE_RE.test(text)) {
      throw new Error(`submit "${submitLabel}" landed on an error page:\n${text.slice(0, 600)}`);
    }
    if (text.toLowerCase().includes(redirectTitle.toLowerCase())) {
      const hash = await page.evaluate(() => window.location.hash);
      logStep(`submitted "${submitLabel}" -> ${hash || redirectTitle}`, 'console');
      return;
    }
  }
  throw new Error(
    `submit "${submitLabel}" did not reach "${redirectTitle}".\nPage text was:\n${text.slice(0, 600)}`,
  );
}

/**
 * Submit a console form and assert the service refuses it.
 *
 * A refused submit renders the service's error message as red text inside the
 * form and does not navigate. The caller asserts the refusal message; the hash
 * route must NOT have moved to a list route.
 */
export async function submitExpectingRefusal(
  page: Page,
  fields: ConsoleField[],
  submitLabel: string,
  refusalPattern: RegExp,
  timeoutMs = 20_000,
): Promise<string> {
  for (const field of fields) {
    await fillField(page, field.label, field.value);
  }
  await click(page, submitLabel, false, 15_000);
  const deadline = Date.now() + timeoutMs;
  let text = '';
  while (Date.now() < deadline) {
    await page.waitForTimeout(400);
    text = await visibleText(page);
    if (refusalPattern.test(text)) {
      logStep(`refused "${submitLabel}" as expected`, 'console');
      return text;
    }
  }
  throw new Error(
    `submit "${submitLabel}" was not refused as expected (wanted ${refusalPattern}).\n` +
      `Page text was:\n${text.slice(0, 800)}`,
  );
}

/** Invoke a row action on the row carrying `rowText`. */
export async function rowAction(page: Page, actionLabel: string, rowText: string): Promise<void> {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    const point = await page.evaluate(
      ({ btn, near }: { btn: string; near: string }) => {
        const btnLower = btn.toLowerCase();
        const nearLower = near.toLowerCase();
        const els = Array.from(document.querySelectorAll('flt-semantics'));
        let container: Element | null = null;
        for (const el of els) {
          const t = `${el.getAttribute('aria-label') ?? ''} ${el.textContent ?? ''}`.toLowerCase();
          if (!t.includes(nearLower)) continue;
          if (!container || t.length < `${container.getAttribute('aria-label') ?? ''} ${container.textContent ?? ''}`.length) {
            container = el;
          }
        }
        const root: Element = container ?? document.body;
        for (const el of Array.from(root.querySelectorAll('flt-semantics'))) {
          const t = `${el.getAttribute('aria-label') ?? ''} ${el.textContent ?? ''}`.toLowerCase();
          if (!t.includes(btnLower)) continue;
          const r = (el as HTMLElement).getBoundingClientRect();
          if (r.width === 0 && r.height === 0) continue;
          const role = el.getAttribute('role');
          if (role === 'button' || role === 'link') {
            return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
          }
        }
        return null;
      },
      { btn: actionLabel, near: rowText },
    );
    if (point) {
      await page.mouse.click(point.x, point.y);
      logStep(`row action "${actionLabel}" on "${rowText}"`, 'console');
      return;
    }
    await page.waitForTimeout(300);
  }
  throw new Error(`no "${actionLabel}" control found on the row carrying "${rowText}"`);
}

/** Wait for a value to appear on the current list page. */
export async function expectInView(page: Page, value: string, timeoutMs = 15_000): Promise<void> {
  await waitForText(page, value, timeoutMs);
}
