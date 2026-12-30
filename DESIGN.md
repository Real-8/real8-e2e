<!--
SPDX-FileCopyrightText: Copyright Logically Magic Inc. <hello@logicallymagic.com>
SPDX-FileCopyrightText: Copyright Hamid Jahanzad <Hamid@Jahanzad.com>
SPDX-FileCopyrightText: Copyright Contributors to the Real8:E2E
SPDX-License-Identifier: Apache-2.0
-->

# Real8:E2E - Detailed Design Document

> Wire-level construction of the Real8 operator and product end-to-end suite.
> Overview in `README.md`; the business framing in `BUSINESS.md`.

## 1. Scope & Context

The suite is the Real8 vertical's **operator-truth plane**: it asserts what a
real operator's browser and the real BFF proxy achieve. Its defining constraint
(AGENTS.md "E2E tests - UI only") is also its architecture:

- **No direct database access** - no `psql`, no SQL, no direct writes.
- **No direct backend HTTP** (except the BFF proxy) - test state is built
  through real console/app flows or the app's own `/proxy/real8-*` transport.
- **No bypassed authorization** - the operator and customer sessions are earned
  through the apps' SSO redirect and the tenant Auth sign-in, never seeded.
- **No platform edits** - the suite reads the tree-root `.env`, drives the
  `sentin8-cli` binary and the platform admin APIs, and manages only the Real8
  group's own instances.

**What the suite owns:** the run-scoped tenant, operator and customer it
provisions; the console and product-app journey specs; the SDUI page manifest;
the shared BFF proxy fixtures; the strict console/HTTP recorder.

**What the suite does NOT own (delegates):** the console app itself
(`real8-admin/`), the product app (`real8-app/`), the services' operator
surfaces (`*/src/admin_ui.rs`), the platform provisioning plane
(`sentin8-cli`), and the shared browser/session mechanics
(`@sentin8/e2e-engine`).

```mermaid
graph TD
    SPEC["Playwright specs"] -->|"browser, tenant origin"| CONSOLE["Real8:Admin console"]
    SPEC -->|"browser, tenant origin"| PRODUCT["Real8:App product app"]
    SPEC -->|"app BFF proxy, session cookie + CSRF"| BFF["Sentin8:BFF /proxy/real8-*"]
    CONSOLE -->|"BFF session"| BFF
    PRODUCT -->|"BFF session"| BFF
    BFF --> ACC["Real8:Accounts"]
    BFF --> MLS["Real8:MLS"]
    BFF --> LST["Real8:Listings"]
    BFF --> VAL["Real8:Valuation"]
    BFF --> FLP["Real8:Floorplan"]
    BFF --> GEO["Real8:Geo"]
    SETUP["tests/global-setup.ts"] -->|"sentin8-cli + Sys/App/Auth admin APIs"| PLAT["tenant org, env, services, apps, personas"]
    AUTH["Tenant Auth"] -->|"hosted sign-in (test bridge)"| SPEC
```

## 2. Runtime Architecture

| Element | Role |
|---|---|
| `playwright.config.ts` | One Chromium project; `globalSetup`/`globalTeardown`; base URL derived from the tenant coordinates; traces on failure. |
| `tests/global-setup.ts` | Provisions the tenant (org, prod env, six real8 services, console + product app instances, staff operator and its two groups, customer account), runs the preflight guards, writes `.tmp/test-meta.json`, warms the tenant TLS leaves. |
| `tests/global-teardown.ts` | Releases the fleet lock the guards took. |
| `fixtures/env.ts` | Every origin derived from `SENTIN8_DOMAIN` and the run's org/env coordinates through the engine; no literal hostname. |
| `fixtures/cli.ts` | `sentin8-cli` runner (engine-owned) plus the headless device-flow sign-in and token refresh for the operator persona. |
| `fixtures/state.ts` | Typed run meta (`TestMeta`) written once by global setup and read by every spec. |
| `fixtures/session.ts` | The operator and customer credential steps (app sign-in -> Auth test bridge `window.sentin8TestSignIn`), the signed-in `AuthSession`, and the per-service `ProxiedApi` client. |
| `fixtures/console.ts` | Hash-route navigation (`#/{service}/{page}` on the console, `#/{page}` on the product app), the SDUI title/card paint check, labelled form filling, select picking (`selectOption` owns the dropdown contract: a Flutter select paints its items with `role="menuitem"`, not `role="option"`, so every spec goes through it), redirect-on-submit, refusal detection. |
| `fixtures/pages.ts` | The manifest of every published page of the six services (route, title, card). |
| `fixtures/strict.ts` | The Playwright `test` with the console/app session fixtures and the strict recorder; `strict.expectHttpFailure(...)` declares an expected 4xx. |
| `fixtures/testdata.ts` | Run-scoped identifiers (postal codes, addresses, board codes, listing indices, registry codes) derived from the engine's persisted run id. |
| `fixtures/warmup.ts` | The on-demand TLS warm-up barrier for a fresh tenant's service and app hosts. |
| `tests/*.spec.ts` | The journeys, grouped by surface (operator, SDUI pages, SDUI contract, accounts, mls, listings, valuation, floorplan, geo, app, refusals, tenancy). |

### Provisioning sequence (global setup)

```mermaid
sequenceDiagram
    participant S as global-setup.ts
    participant CLI as sentin8-cli
    participant SYS as Sentin8:Sys
    participant APP as Sentin8:App
    participant AUTH as Sentin8:Auth
    S->>CLI: signup + device-flow sign-in (platform operator)
    S->>SYS: org create + verify barrier
    S->>SYS: env create (prod) + verify
    S->>SYS: enable real8:accounts, real8:mls, real8:listings, real8:valuation, real8:floorplan, real8:geo
    S->>AUTH: add operator to sentin8:env:admins
    S->>APP: list store listings, install real8-admin (auth_url = tenant Auth)
    S->>APP: install real8-app (customer app, allow_signup)
    S->>APP: list env instances (GET /v1/admin/instances) -> instance ids
    S->>AUTH: create staff operator, add to sentin8:app:{console_instance_id}
    S->>AUTH: create the customer account (auto-added at the OAuth callback)
    S->>S: write .tmp/test-meta.json, warm tenant TLS leaves
```

### Operator and customer sign-in sequences

```mermaid
sequenceDiagram
    participant P as Playwright page
    participant C as Real8:Admin or Real8:App
    participant B as Sentin8:BFF
    participant A as Tenant Auth
    P->>C: open the app origin
    C->>B: GET /auth/session (no session yet)
    C-->>P: "Staff Sign In" / "Sign In" landing
    P->>C: click the sign-in control
    C->>B: redirect /auth/login
    B->>A: OAuth authorize
    P->>A: window.sentin8TestSignIn(email, password) (Auth test bridge)
    A->>B: OAuth callback (BFF session)
    B-->>P: back on the app origin with bff-session cookie
    P->>B: GET /auth/session -> csrf_token
```

## 3. Data Model

The suite owns no database table; its state is the run meta file and the
tenant it provisioned. The record shapes it drives are the services' admin
envelopes (`GET /v1/admin/{resource}` returns a JSON array; `GET /v1/admin/ui/{page}`
returns the SDUI page response) and the platform provisioning objects
(`org`, `env`, `app instance`, `staff user`, `group`).

The run's lifecycle state is:

```mermaid
stateDiagram-v2
    [*] --> Provisioned: global setup (org, env, services, apps, personas)
    Provisioned --> ConsoleSignedIn: operator sign-in
    ConsoleSignedIn --> Journeys: console + product journeys
    Journeys --> Refused: negative declaration
    Refused --> Journeys: next page still renders
    Journeys --> SignedOut: sign-out
    SignedOut --> [*]: teardown releases the fleet lock
```

## 4. API Surface

| Call | Service | Request |
|---|---|---|
| Page definition | each real8 service | `GET /v1/admin/ui/{page}` |
| Table data | each real8 service | `GET /v1/admin{data_endpoint}` |
| Form / row action | each real8 service | the definition's submit endpoint |
| Seed apply | mls, valuation, floorplan | `POST /v1/admin/{boards,regressions,detectors}/seed` |
| App runtime context | the app origin | `GET /v1/app/runtime/context` |
| Session + CSRF | the app BFF | `GET /auth/session`, `GET /auth/login` |

## 5. Cross-Cutting Concerns

### Authentication and authorization

The browser authenticates only through the BFF session: the app's sign-in
control redirects to `{bff}/auth/login`, sign-out calls the BFF sign-out, and
every mutation carries the session CSRF token. Each service runs Shield step 5.

The product app's session is a customer session: its instance role carries the
listing's `oauth_defaults.scopes`, which exclude the operator write scopes -
that exclusion is asserted by the refusal journeys.

### Tenant resolution and RLS

The tenant is resolved by the BFF from the request hostname. The suite proves
the boundary from the outside: a foreign tenant origin is not served, a
console session is not accepted by another app instance BFF, and an
unauthenticated request is refused.

### Idempotency and failure handling

The seeding endpoints are idempotent, so a re-run against the same tenant is
safe. A mutation submitted through an SDUI form is handled by the owning
service's admin handler; a failure is rendered with the service message and
never retried silently.

## 6. Failure Modes & Recovery

- **Fleet lock held by another run.** The preflight guards refuse to start and
  name the holder; a peer vertical's suite and this one never run concurrently.
- **Bootstrap failure.** Global setup fails naming the exact provisioning step.
- **On-demand TLS race.** The warm-up barrier retries the tenant hosts before
  the first browser interaction.
- **Signed-out session.** The app shows its sign-in landing; the sign-out
  journeys assert it.
- **Service unavailable.** The page shows the error; the strict recorder fails
  the journey on the unexpected HTTP failure.

## 7. Concurrency & Performance Model

The specs are serial within files (state flows between tests); files are
independent and may parallelize through `PLAYWRIGHT_WORKERS`. The runs are
long because each journey drives a real Flutter canvas over a real browser.

## 8. Invariants, Insecure-Defaults Rejected, Unsafe Rationale

- No token, secret or private key is stored, read or logged by the suite.
- Every call rides the BFF proxy; the browser never reaches a service host.
- Every mutation carries the session CSRF token.
- An unknown SDUI page route is refused by the service and painted as an error.
- A select form field with no published options is a defect, caught by the
  contract journey.
- The product app's customer session cannot write the operator registry.

## 9. Testing Strategy

- `make lint` runs `tsc --noEmit`.
- `make guards` runs the no-backdoor and subtitle guards.
- `make test` runs the whole suite; the per-surface targets run one file.
- The contract journeys pin the manifest to the services' published page
  definitions and the select option vocabularies.

## 10. Open Questions

- The product app's `/floorplan` editor route loads a fixed zero design id and
  renders empty; a design picker would let the journey edit a stored plan.
- The workspace's mortgage panel reads finance settings for the signed-in user
  and tolerates a 404; a dedicated finance-settings journey would pin the
  affordability path.
