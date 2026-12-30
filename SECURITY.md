<!--
SPDX-FileCopyrightText: Copyright Logically Magic Inc. <hello@logicallymagic.com>
SPDX-FileCopyrightText: Copyright Hamid Jahanzad <Hamid@Jahanzad.com>
SPDX-FileCopyrightText: Copyright Contributors to the Real8:E2E
SPDX-License-Identifier: Apache-2.0
-->

# Real8:E2E - Security Notes

## 1. Posture

The suite is a test harness, not a deployed component. Its security posture
matches the product it tests:

- **No backdoor.** No spec reaches a database, a DSN or a raw service port. The
  engine's no-backdoor guard scans `tests/` before every run and fails the run
  on a violation.
- **No bypassed authorization.** The operator and customer sessions are earned
  through the hosted sign-in; the Auth test bridge submits the same two-step
  form a person would.
- **No certificate verification bypass at the suite level.** Chromium is told
  to ignore the self-signed local CA (`ignoreHTTPSErrors` and
  `--ignore-certificate-errors`) because the deployment uses a local platform
  CA; no HTTP call in the suite skips verification in a deployed environment.
- **Secrets are run-scoped and synthetic.** The operator and customer passwords
  are test literals created per run; no fleet secret is read, logged or stored.

## 2. Boundaries Asserted

| Boundary | Journey |
|---|---|
| Unauthenticated read refused | `tests/refusals.spec.ts` |
| CSRF-less mutation refused | `tests/refusals.spec.ts` |
| Unknown SDUI page painted as an error | `tests/refusals.spec.ts` |
| Customer session cannot write the registry | `tests/refusals.spec.ts` |
| Foreign tenant origin not served | `tests/real8_operator.spec.ts` |
| Cross-instance session refused | `tests/tenancy.spec.ts` |
| Inline board credential refused | `tests/mls.spec.ts` |

## 3. Data Handling

- The run meta (`.tmp/test-meta.json`) holds the run's own tenant identifiers
  and synthetic credentials; it is gitignored and never committed.
- Traces, screenshots and videos are written under `test-results/` and
  `playwright-report/`, both gitignored.
- The suite never writes to the platform database or another vertical's data.
