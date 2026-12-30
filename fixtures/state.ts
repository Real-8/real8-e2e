// SPDX-FileCopyrightText: Copyright Logically Magic Inc. <hello@logicallymagic.com>
// SPDX-FileCopyrightText: Copyright Hamid Jahanzad <Hamid@Jahanzad.com>
// SPDX-FileCopyrightText: Copyright Contributors to the Real8:E2E
// SPDX-License-Identifier: Apache-2.0

// fixtures/state.ts - the run's shared meta (written by global-setup, read by
// every spec), backed by the engine's atomic StateStore.
//
// The engine owns the persistence contract (atomic write, no empty value
// overwrites an earlier hand-off, a loud failure naming the producer when a key
// is absent). This module declares the Real8 shape and keeps typed accessors
// on top.

import { join } from 'node:path';
import { StateStore } from '@sentin8/e2e-engine/state';

/** The tenant and operator facts global setup records for the run. */
export interface TestMeta {
  runId: string;
  domain: string;
  orgId: string;
  orgSlug: string;
  orgDomain: string;
  envId: string;
  envSlug: string;
  /** The console app instance hostname (e.g. real8-admin.prod.org.dom). */
  adminAppHostname: string;
  /** The console instance's BFF proxy hostname (`bff.` prefix). */
  adminBffHostname: string;
  /** The console instance id (`application_id`), the app gate key. */
  adminInstanceId: string;
  /** The console listing slug. */
  adminAppSlug: string;
  /** The product app instance hostname (e.g. real8-app.prod.org.dom). */
  appHostname: string;
  /** The product app instance's BFF proxy hostname (`bff.` prefix). */
  appBffHostname: string;
  /** The product app instance id (`application_id`). */
  appInstanceId: string;
  /** The product app listing slug. */
  appSlug: string;
  /** The signed-in staff operator's email (the console operator). */
  operatorEmail: string;
  /** The operator's password. */
  operatorPassword: string;
  /** The operator's Auth subject id. */
  operatorUserId: string;
  /** The signed-in customer's email (the product app user). */
  customerEmail: string;
  /** The customer's password. */
  customerPassword: string;
}

/** The one shared store for this run (`.tmp/test-meta.json` under the suite cwd). */
export const state = new StateStore(join(process.cwd(), '.tmp', 'test-meta.json'));

/** Persist the whole meta record (called once, from the global setup). */
export function writeMeta(meta: TestMeta): void {
  state.save(meta);
}

/**
 * Read the recorded meta (the global setup must run first - Playwright does this
 * by default). An out-of-order run surfaces inside the spec that reads a missing
 * field, never a silent undefined.
 */
export function loadMeta(): TestMeta {
  return state.load() as unknown as TestMeta;
}
