// SPDX-FileCopyrightText: Copyright Logically Magic Inc. <hello@logicallymagic.com>
// SPDX-FileCopyrightText: Copyright Hamid Jahanzad <Hamid@Jahanzad.com>
// SPDX-FileCopyrightText: Copyright Contributors to the Real8:E2E
// SPDX-License-Identifier: Apache-2.0

// fixtures/testdata.ts - the run's shared identifiers and payload builders.
//
// A run provisions a fresh tenant and personas; the run id the engine persists
// distinguishes the run's identifiers from another run's, so the suite can
// re-run without a database reset. Every identifier below derives from that run
// id - none is a fixed literal.

import { currentRunId } from '@sentin8/e2e-engine/run-id';

/** The run id (the global setup persists it; every worker reads it). */
export function runId(): string {
  return currentRunId();
}

/** A numeric suffix derived from the run id (unique per run in a small range). */
export function runIdSuffix(): number {
  const digits = runId().replace(/\D/g, '');
  const value = Number.parseInt(digits.slice(-6) || '0', 10);
  return value;
}

/** A unique positive integer within `[min, max]` derived from the run id. */
export function uniqueInRange(min: number, max: number, salt = 0): number {
  const span = max - min + 1;
  const seed = (runIdSuffix() + salt * 7919) % span;
  return min + Math.abs(seed);
}

/**
 * A postal code for the run: Toronto's `M5V` prefix at a run-scoped suffix,
 * so the appraisal tier logic is exercised against the seeded regression rows
 * (which carry M5V2T6 / M5V2T / M5V2 at model version 1).
 */
export function torontoPostalCode(): string {
  const n = runIdSuffix() % 10;
  return `M5V2T${n}`;
}

/** A postal code that matches no seeded regression row (returns tier 0). */
export function unknownPostalCode(): string {
  const n = runIdSuffix() % 10;
  return `Z9Z9Z${n}`;
}

/** A run-scoped street address for a listing or place fixture. */
export function torontoAddress(salt = 0): string {
  const number = 1 + ((runIdSuffix() + salt * 131) % 3000);
  return `${number} King Street West, Toronto, ON`;
}

/** A run-scoped MLS board code (max 8 chars, unique per run). */
export function boardCode(salt = 0): string {
  const n = (runIdSuffix() + salt * 997) % 9000 + 1000;
  return `E${n}`.slice(0, 8);
}

/** A run-scoped listing index. */
export function listingIndex(salt = 0): string {
  const n = (runIdSuffix() + salt * 331) % 900000 + 100000;
  return `T${n}`;
}

/** A run-scoped agent or office identifier. */
export function agentCode(salt = 0): string {
  const n = (runIdSuffix() + salt * 173) % 9000 + 1000;
  return `AG-${n}`;
}

/** A run-scoped registry code (detector code, model family). */
export function registryCode(prefix: string, salt = 0): string {
  const n = (runIdSuffix() + salt * 53) % 9000 + 1000;
  return `${prefix}-${n}`;
}
