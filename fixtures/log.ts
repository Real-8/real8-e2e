// SPDX-FileCopyrightText: Copyright Logically Magic Inc. <hello@logicallymagic.com>
// SPDX-FileCopyrightText: Copyright Hamid Jahanzad <Hamid@Jahanzad.com>
// SPDX-FileCopyrightText: Copyright Contributors to the Real8:E2E
// SPDX-License-Identifier: Apache-2.0

// fixtures/log.ts - the shared step log, re-exported from the engine.
//
// One log and one caption sink across every suite: a spec narrates through the
// same channel the engine's observer reads, so the on-page narrator and the
// terminal trail stay in step.

export { logStep } from '@sentin8/e2e-engine/log';
