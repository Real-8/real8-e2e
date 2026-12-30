<!--
SPDX-FileCopyrightText: Copyright Logically Magic Inc. <hello@logicallymagic.com>
SPDX-FileCopyrightText: Copyright Hamid Jahanzad <Hamid@Jahanzad.com>
SPDX-FileCopyrightText: Copyright Contributors to the Real8:E2E
SPDX-License-Identifier: Apache-2.0
-->

# Real8:E2E - Business Requirements & Functionality

> Audience: product owners and business analysts. See
> [architecture](https://github.com/Real-8/real8-e2e/blob/main/README.md)
> and [detailed design](DESIGN.md).

## 1. Business Purpose

Real8:E2E is the **operator-truth and product-truth plane** of a Real8
deployment: it proves that the people operating the registry - and the customers
reading it - can actually do their jobs through the product, at the tenant
domain, in a real browser, over the BFF proxy.

It delivers:

- **Proof the console works for the operator, not just the service.** A page
  that renders an error string, or a BFF path that only works against a
  localhost fallback, fails here.
- **Coverage of the whole published surface.** Every page the six services
  publish is walked and every one must paint its title and card without an
  error state; every select field must publish its options.
- **The operator journeys end to end** - persons and the workspace (accounts),
  boards and their metadata tree (mls), normalized listings and the search
  projection (listings), the regression model and the accuracy tiers
  (valuation), detectors, designs and detections (floorplan), the place index
  and the nearby point sets (geo).
- **The product app journeys** - a customer signs in through the tenant Auth
  and reads listings, appraisals, floorplans, places, agents, offices and
  boards.
- **The boundaries that protect the data** - a foreign tenant origin, an
  unauthenticated read, a CSRF-less mutation, a cross-instance session and a
  customer write attempt are all refused.
- **Genericity** - a second board, a new postal prefix and a second detection
  model are registry rows usable through the same surfaces, with no code change.

## 2. Business Scope

| # | Capability | What the business gets |
|---|---|---|
| 1 | Console access | A staff operator signs in once at the tenant domain and works |
| 2 | Page coverage | Every service-published console page loads; a broken page is caught even when no scenario visits it |
| 3 | Accounts journeys | Record a person keyed by email, update it in place, refuse a malformed email, read the workspace counters |
| 4 | MLS journeys | Seed and register boards, capture the resource/class/field metadata tree, refuse an inline credential |
| 5 | Listings journeys | Store a listing through the console, derive its address digest, prove the search projection scans it, refuse an invalid transaction |
| 6 | Valuation journeys | Seed and load regression rows, appraise at tier three, two and one, return zero with tier zero on no match, refuse out-of-band input |
| 7 | Floorplan journeys | Seed and register detectors with a label set, record a design, run a detection that rejects a foreign label |
| 8 | Geo journeys | Resolve an address to one place, refuse conflicting coordinates and out-of-range input, save schools and malls, refuse an absent building tile |
| 9 | Product app journeys | A customer reads listings, appraisals, floorplans, places, agents, offices, boards, profile, subscription and legal pages through the BFF |
| 10 | Boundaries | Foreign tenant origin, unauthenticated read, CSRF-less mutation, cross-instance session, customer write attempt all refused |
| 11 | Genericity | A second board, a new postal prefix and a second detector work without a code change |

**What the suite does NOT own**

| Out of scope | Owner |
|---|---|
| The console application | Real8:Admin |
| The product application | Real8:App |
| The services' operator pages and admin data endpoints | the six Real8 services (`src/admin_ui.rs`) |
| Provisioning the platform (org, env, app instance, users) | `sentin8-cli` and the platform admin APIs |
| Browser/session/guard mechanics | `@sentin8/e2e-engine` |
| Unit, contract and protocol validity | the services' own suites |

## 3. Business Capabilities

| Capability | Business rule |
|---|---|
| Run isolation | Each run provisions its own tenant, operator and customer; a run needs no database reset |
| UI-only | Every journey is driven through the browser and the BFF proxy; no direct SQL and no direct backend call |
| Strict pass | An unexpected console error or HTTP status at or above 400 fails the journey; an expected refusal is declared in the spec that owns it |
| Explainable failure | Every scenario carries the business consequence of its failure, enforced before the run starts |
| Surface coverage | The page manifest mirrors the services; the page walk fails naming the exact page |
| Platform boundary | The suite never modifies the sentin8 platform group; it reads its configuration and calls its CLI |

## 4. Business Events

The suite emits no domain event. Operator and customer actions it drives cause
the owning service to emit its own events (`real8:mls:board:registered`,
`real8:listings:listing:changed`, `real8:valuation:appraisal:recorded`,
`real8:floorplan:detection:recorded`, `real8:geo:place:resolved`,
`real8:accounts:person:registered`). The suite asserts the state those events
represent through the service's own read surface.

## 5. Business Rules & Invariants

1. **UI + BFF proxy only** - a setup step the product cannot perform is a gap
   filed as a backend story, never worked around with SQL.
2. **The session is earned** through the app's SSO redirect and the tenant Auth
   sign-in - never seeded.
3. **Every tenant coordinate is derived** from the deployment's domain and the
   run's org/env; nothing is hardcoded.
4. **No secret in any fixture, log or artifact.**
5. **The refusal expectations are visible** in the spec that declares them.
6. **No platform change** - a vertical never edits the sentin8 group or the
   tree-root files.

## 6. Target-User Roles & Use Cases

| Role | Use case the suite proves |
|---|---|
| Registry operator | Registers boards with their metadata tree and refuses inline credentials |
| Listing operator | Stores a normalized listing and proves the search projection scans it |
| Valuation operator | Loads regression rows and appraises at the three accuracy tiers |
| Detection operator | Registers a detector with its label set and runs a detection that rejects a foreign label |
| Place operator | Resolves an address to one place, refuses conflicting coordinates, saves nearby point sets |
| Customer | Signs in to the product app and reads listings, appraisals, floorplans and places |
| Platform operator | Reads the console's tenant and session posture; sees a foreign tenant refused |

## 7. KPIs & Success Criteria

| KPI | Success |
|---|---|
| Page coverage | Every page of the six services paints its title and card with no error state |
| Journey coverage | Each service has its operator journeys with their refusal boundaries |
| Product coverage | The product app renders its reading surfaces and signs out cleanly |
| Boundary coverage | Foreign origin, unauthenticated read, CSRF-less mutation, cross-instance session, customer write refused |
| Integrity | `npm run guards` is clean: no backdoor, every scenario explains itself |
| Type safety | `npm run lint` is clean |

## 8. Dependencies

| Dependency | Role |
|---|---|
| A booted Real8 fleet and the platform CLI | The tenant is provisioned through the CLI and enabled through Sys |
| `real8-admin` console app | The operator surface the browser drives |
| `real8-app` product app | The customer surface the browser drives |
| The six Real8 services | The published pages, data endpoints and operator actions |
| `@sentin8/e2e-engine` | Run configuration, CLI runner, session/proxy client, Flutter helpers, guards |

## 9. Acceptance Criteria

- A fresh run provisions its tenant, operator and customer, walks every
  published page, and completes the operator, product and boundary journeys.
- Every refusal boundary the suite declares is refused by the service.
- A spec that reaches a database or a raw port, or that lacks its business
  subtitle, fails the run before a browser launches.

## 10. Open Business Questions

- **The floorplan editor route** loads a fixed zero design id and renders
  empty; the product journey therefore covers the designs list and not the
  editor.
- **A live run needs the tenant's TLS leaves issued.** On a host whose
  certificate issuance budget for the window is exhausted, the console origin
  does not get a leaf until the window resets.
