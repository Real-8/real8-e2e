// SPDX-FileCopyrightText: Copyright Logically Magic Inc. <hello@logicallymagic.com>
// SPDX-FileCopyrightText: Copyright Hamid Jahanzad <Hamid@Jahanzad.com>
// SPDX-FileCopyrightText: Copyright Contributors to the Real8:E2E
// SPDX-License-Identifier: Apache-2.0

// fixtures/env.ts - tree-root configuration, delegated to @sentin8/e2e-engine.
//
// The engine owns tree-root resolution (by IDENTITY, not module depth), the
// tree-root `.env` loader, the domain resolver (no fallback literal), and the
// fleet TLS posture. This module loads the fleet `.env` once at import time and
// adds only the Real8 suite's own coordinates: the app slugs, the environment
// slug, and the operator persona the console signs in as.

import { loadTreeEnv, treeRoot as engineTreeRoot, domain as engineDomain } from '@sentin8/e2e-engine/config';
import { appBffUrl, appUrl as engineAppUrl, orgDomain as engineOrgDomain, serviceUrl as engineServiceUrl } from '@sentin8/e2e-engine/urls';

// Load the fleet `.env` into process.env at import time (idempotent). Every
// later `platformDomain()` / `treeRoot()` call reads the resolved value.
loadTreeEnv();

/** The platform root domain the suite (and the fleet) targets. */
export function platformDomain(): string {
  return engineDomain();
}

/** The resolved tree root, as the engine resolved it. */
export function treeRoot(): string {
  return engineTreeRoot();
}

/** The staff console app slug the operator journeys drive. */
export function adminAppSlug(): string {
  return process.env.REAL8_E2E_ADMIN_APP?.trim() || 'real8-admin';
}

/** The product app slug the customer journeys drive. */
export function productAppSlug(): string {
  return process.env.REAL8_E2E_APP?.trim() || 'real8-app';
}

/** The tenant environment slug the suite provisions and drives. */
export function suiteEnvSlug(): string {
  return process.env.REAL8_E2E_ENV?.trim() || 'prod';
}

/** The tenant org slug, or the explicit override. */
export function suiteOrgSlug(): string {
  return process.env.REAL8_E2E_ORG?.trim() || 'real8e2e';
}

/** Org domain derived from the org slug or the explicit override. */
export function orgDomain(org: string): string {
  return process.env.REAL8_E2E_ORG_DOMAIN?.trim() || engineOrgDomain(org);
}

/** App origin for one operator surface. */
export function appUrl(appSlug: string, envSlug: string, org: string): string {
  return engineAppUrl(appSlug, envSlug, org);
}

/** BFF origin for one app instance (`bff.` prefix, never `bff8.`). */
export function bffUrl(appSlug: string, envSlug: string, org: string): string {
  return appBffUrl(appSlug, envSlug, org);
}

/** Tenant auth origin for the environment. */
export function authUrl(envSlug: string, org: string): string {
  return engineAppUrl('auth', envSlug, org);
}

/** Service origin for a real8 service on the tenant domain. */
export function serviceUrl(service: string, envSlug: string, org: string): string {
  return `https://${service}.${envSlug}.${orgDomain(org)}`;
}

/** Platform service origin (`https://{service}.ops.sys.{domain}`). */
export function platformServiceUrl(service: string): string {
  return engineServiceUrl(service);
}

/** The platform operator auth host (device-flow sign-in). */
export function platformAuthUrl(): string {
  return engineServiceUrl('auth');
}

/** The tenant platform service origin (`https://{service}.ops.sys.{domain}`). */
export function platformOpsUrl(service: string): string {
  return engineServiceUrl(service);
}
