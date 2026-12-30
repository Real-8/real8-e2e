<!--
SPDX-FileCopyrightText: Copyright Logically Magic Inc. <hello@logicallymagic.com>
SPDX-FileCopyrightText: Copyright Hamid Jahanzad <Hamid@Jahanzad.com>
SPDX-FileCopyrightText: Copyright Contributors to the Real8:E2E
SPDX-License-Identifier: Apache-2.0
-->

# Real8:E2E - Product View

## 1. What It Is

The executable answer to "does the Real8 product actually work for the people
who use it?". It boots a fresh tenant, signs a real operator and a real customer
in through the real hosted sign-in, and drives the real console and product app
in a real browser over the real BFF proxy.

## 2. Who It Is For

- **Release owners** who need a green signal before promoting a Real8 build.
- **Service owners** who want their published operator page proven to render.
- **Reviewers** who want to see the business consequence of a failing journey
  spelled out in the spec that owns it.

## 3. What It Proves

- The console paints every page the six services publish.
- The registry, listing, valuation, floorplan and geo operator journeys
  complete end to end, including their refusal boundaries.
- The product app renders the customer's reading surfaces and signs out.
- The tenant boundary and the registry-row genericity promise hold from the
  outside.

## 4. What It Deliberately Does Not Do

- It does not re-test service internals (the services' own suites do).
- It does not provision the platform or manage the platform fleet.
- It never edits anything under `sentin8/` or the tree-root operator files.

## 5. How To Read A Run

Each scenario carries a subtitle describing what breaks in the business if it
fails. A run fails at the first failure and produces an HTML report with the
trace, the screenshot and the video of the failing step.
