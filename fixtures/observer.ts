// SPDX-FileCopyrightText: Copyright Logically Magic Inc. <hello@logicallymagic.com>
// SPDX-FileCopyrightText: Copyright Hamid Jahanzad <Hamid@Jahanzad.com>
// SPDX-FileCopyrightText: Copyright Contributors to the Real8:E2E
// SPDX-License-Identifier: Apache-2.0

// fixtures/observer.ts - the live run narrator, re-exported from the engine.
//
// The narrator (overlay painter, subtitle annotation reading, verdict, and the
// coverage rule) lives in the shared engine, identical for every suite. This
// module re-exports the suite's `test` / `expect` so specs keep one import, and
// maps the suite's overlay env var so an operator's existing habit still works.

if (process.env.REAL8_E2E_OVERLAY !== undefined && process.env.E2E_OVERLAY === undefined) {
  process.env.E2E_OVERLAY = process.env.REAL8_E2E_OVERLAY;
}

export { test, expect, logStep, subtitleOf, scenarioIdOf, isPlumbing } from '@sentin8/e2e-engine/observer';
// Type-only re-export of the Playwright types the specs drive.
export type { Page, BrowserContext } from '@playwright/test';
