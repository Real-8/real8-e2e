// SPDX-FileCopyrightText: Copyright Logically Magic Inc. <hello@logicallymagic.com>
// SPDX-FileCopyrightText: Copyright Hamid Jahanzad <Hamid@Jahanzad.com>
// SPDX-FileCopyrightText: Copyright Contributors to the Real8:E2E
// SPDX-License-Identifier: Apache-2.0

// tests/global-teardown.ts - runs ONCE after all test files.
//
// Playwright runs setup and teardown as separate modules, so the fleet lock
// taken by the preflight guards in global-setup is released here. A stale lock
// is visible and removable, but releasing is the tidy path.

export default async function globalTeardown(): Promise<void> {
  const { releaseFleetLock } = await import('./global-setup.js');
  releaseFleetLock();
}
