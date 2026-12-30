// SPDX-FileCopyrightText: Copyright Logically Magic Inc. <hello@logicallymagic.com>
// SPDX-FileCopyrightText: Copyright Hamid Jahanzad <Hamid@Jahanzad.com>
// SPDX-FileCopyrightText: Copyright Contributors to the Real8:E2E
// SPDX-License-Identifier: Apache-2.0

// Real8 e2e - Playwright TypeScript configuration.
//
// The suite drives only the browser and the BFF proxy. Platform setup (org, env,
// real8 service enablement, console + app instances, operator and customer
// accounts) runs ONCE in tests/global-setup.ts through the sentin8-cli binary +
// the platform admin APIs; no direct database access, no direct backend call and
// no certificate-verification bypass exist in these specs.

import { defineConfig, devices } from '@playwright/test';
import { loadConfig, assertConfig } from '@sentin8/e2e-engine/config';
import { appUrl, adminAppSlug, suiteEnvSlug, suiteOrgSlug } from './fixtures/env.js';

// Load + validate the run configuration through the engine. `loadConfig`
// resolves the tree root (by identity), loads the tree-root `.env`, and
// resolves the `sentin8-cli` binary; `assertConfig` fails at CONFIG LOAD -
// before a browser launches - when a required anchor is missing.
const CONFIG = loadConfig();
assertConfig(CONFIG);

const HEADLESS = process.env.PLAYWRIGHT_HEADED !== 'true';
const WORKERS = Number.parseInt(process.env.PLAYWRIGHT_WORKERS ?? '1', 10);
const MAX_FAILURES = Number.parseInt(process.env.PLAYWRIGHT_MAX_FAILURES ?? '1', 10);

export default defineConfig({
  testDir: './tests',
  // Platform setup (tenant, services, console + app instances, personas) - runs once.
  globalSetup: './tests/global-setup.ts',
  // Release the fleet lock taken by the preflight guards in global setup.
  globalTeardown: './tests/global-teardown.ts',
  maxFailures: MAX_FAILURES,
  // The specs are serial within files (state flows between tests); files
  // themselves are independent and may parallelize via WORKERS.
  fullyParallel: false,
  workers: WORKERS,
  retries: 0,
  timeout: 300_000,
  expect: { timeout: 10_000 },
  reporter: [
    ['list'],
    ['html', { open: 'never', outputFolder: 'playwright-report' }],
    ['json', { outputFile: 'playwright-report/results.json' }],
  ],
  use: {
    // The console origin derives from the run's tenant coordinates; never
    // hardcoded to a developer machine.
    baseURL: appUrl(adminAppSlug(), suiteEnvSlug(), suiteOrgSlug()),
    headless: HEADLESS,
    viewport: { width: 1280, height: 800 },
    colorScheme: 'dark',
    ignoreHTTPSErrors: true, // self-signed local CA (browser-level)
    bypassCSP: true,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
    actionTimeout: 15_000,
    navigationTimeout: 45_000,
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        launchOptions: {
          args: ['--ignore-certificate-errors', '--disable-features=DnsOverHttps'],
        },
      },
    },
  ],
});
