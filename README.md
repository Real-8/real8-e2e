<!--
SPDX-FileCopyrightText: Copyright Logically Magic Inc. <hello@logicallymagic.com>
SPDX-FileCopyrightText: Copyright Hamid Jahanzad <Hamid@Jahanzad.com>
SPDX-FileCopyrightText: Copyright Contributors to the Real8:E2E
SPDX-License-Identifier: Apache-2.0
-->

# Real8:E2E - operator and product journeys over the BFF proxy

Playwright TypeScript suite that drives the Real8 operator console and the
Real8 product app through a real browser. It uses only the browser and the
Sentin8 BFF proxy: no direct SQL, no direct backend calls, no certificate
verification bypass.

## 1. Summary

The suite is the Real8 vertical's **operator-truth plane**:

- **The console is the product surface.** Every page the six Real8 services
  publish is walked and must paint its title and card without an error state.
- **The operator journeys end to end** - persons and the workspace (accounts),
  boards and their metadata tree (mls), normalized listings and the search
  projection (listings), the regression model and the accuracy tiers
  (valuation), detectors, designs and detections (floorplan), the place index
  and the nearby point sets (geo).
- **The product app journeys** - the customer signs in through the tenant Auth
  and reads listings, appraisals, floorplans, places, agents, offices and
  boards through the BFF proxy.
- **The boundaries that protect the data** - a foreign tenant origin, an
  unauthenticated read, a CSRF-less mutation, a cross-instance session and a
  customer write attempt are all refused.
- **Genericity** - a second board, a new postal prefix and a second detection
  model are registry rows usable through the same surfaces, with no code change.

## 2. Layout

```
real8-e2e/
├── playwright.config.ts    # one Chromium project, globalSetup/globalTeardown
├── fixtures/               # env, cli, state, session, console, pages, testdata, warmup, strict
├── tests/
│   ├── global-setup.ts     # provisions the tenant, services, apps and personas
│   ├── global-teardown.ts  # releases the fleet lock
│   ├── real8_operator.spec.ts
│   ├── sdui_contract.spec.ts
│   ├── sdui_pages.spec.ts
│   ├── accounts.spec.ts
│   ├── mls.spec.ts
│   ├── listings.spec.ts
│   ├── valuation.spec.ts
│   ├── floorplan.spec.ts
│   ├── geo.spec.ts
│   ├── app.spec.ts
│   ├── refusals.spec.ts
│   └── tenancy.spec.ts
├── Makefile
└── package.json
```

## 3. Usage

```bash
make install        # npm install + Chromium
make lint           # tsc --noEmit
make guards         # no-backdoor + subtitle guards
make test           # the whole suite (needs a booted fleet + SENTIN8_DOMAIN)

make operator       # the operator console journeys
make pages          # the SDUI page coverage walk
make contract       # page manifest vs service-published definitions
make accounts mls listings valuation floorplan geo app
make refusals tenancy

make report         # open the last HTML report
```

The suite reads the tree-root `.env` through the shared engine
(`@sentin8/e2e-engine`): `SENTIN8_DOMAIN` comes from the booted profile and
every target URL is derived from it. `REAL8_E2E_ORG`, `REAL8_E2E_ENV`,
`REAL8_E2E_ADMIN_APP` and `REAL8_E2E_APP` are optional overrides. Setting
`PLAYWRIGHT_HEADED=true` shows the browser.

## 4. Rules

- UI + BFF proxy only - a setup step impossible through the UI/API is a
  **product gap** to fix in the backend, never a reason to reach for SQL.
- No secrets in fixtures; credentials come from the run-scoped personas.
- All target URLs derive from `fixtures/env.ts`; hard-coded hostname literals
  in specs are defects.
- Every scenario carries a subtitle naming the business consequence of its
  failure (enforced by the engine's subtitle guard).
- The suite never touches the sentin8 platform group: it reads the tree-root
  `.env`, drives the CLI and the platform admin APIs, and manages only the
  Real8 group's own instances through the group Makefile.
