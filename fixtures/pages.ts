// SPDX-FileCopyrightText: Copyright Logically Magic Inc. <hello@logicallymagic.com>
// SPDX-FileCopyrightText: Copyright Hamid Jahanzad <Hamid@Jahanzad.com>
// SPDX-FileCopyrightText: Copyright Contributors to the Real8:E2E
// SPDX-License-Identifier: Apache-2.0

// fixtures/pages.ts - every operator page the Real8 services publish.
//
// The console is a rendering host: each service defines its admin pages in
// `src/admin_ui.rs` and publishes them at `GET /v1/admin/ui/{page}`; the console
// paints `#/{service}/{page}`. This manifest mirrors the services' page
// dispatch so a page added to a service that never reaches this list is an
// obvious omission at review time, and so a failure names the exact page.
//
// It is deliberately data, not prose. The page-walk spec visits every entry and
// asserts the page reaches a real definition - coverage of the SURFACE; the
// scenario specs cover depth.

import type { ConsoleRoute } from './console.js';

/** The Real8 services the console renders. */
export const SERVICES = [
  'real8-accounts',
  'real8-mls',
  'real8-listings',
  'real8-valuation',
  'real8-floorplan',
  'real8-geo',
] as const;

/** One service's pages, in the order the service dispatches them. */
export interface ServicePages {
  /** The service leaf (also the hash-route segment and the BFF proxy leaf). */
  service: (typeof SERVICES)[number];
  /** The label the console sidebar renders for this service section. */
  label: string;
  /** Every page the service publishes. */
  pages: ConsoleRoute[];
}

/** Every published page, per service. */
export const PAGE_MANIFEST: ServicePages[] = [
  {
    service: 'real8-accounts',
    label: 'Accounts',
    pages: [
      { route: '/real8-accounts/overview', title: 'Accounts Overview', card: 'Person records' },
      { route: '/real8-accounts/persons', title: 'Persons', card: 'Registered persons' },
      { route: '/real8-accounts/persons/new', title: 'New Person', card: 'Person entry' },
      { route: '/real8-accounts/workspace', title: 'Workspace', card: 'Personal workspace' },
      { route: '/real8-accounts/settings', title: 'Accounts Settings', card: 'Account posture' },
    ],
  },
  {
    service: 'real8-mls',
    label: 'MLS',
    pages: [
      { route: '/real8-mls/overview', title: 'MLS Overview', card: 'Board metadata registry' },
      { route: '/real8-mls/boards', title: 'Boards', card: 'Registered boards' },
      { route: '/real8-mls/boards/new', title: 'Register Board', card: 'Board entry' },
      { route: '/real8-mls/resources', title: 'Resources', card: 'Board resources' },
      // The Classes page is a bare table (no card widget); its first column
      // label is "Class" and its empty state says "No classes registered yet."
      // - "Class" matches either state, so the walk stays honest before and
      // after the board profile is seeded.
      { route: '/real8-mls/classes', title: 'Classes', card: 'Class' },
      { route: '/real8-mls/settings', title: 'MLS Settings', card: 'Board posture' },
    ],
  },
  {
    service: 'real8-listings',
    label: 'Listings',
    pages: [
      { route: '/real8-listings/overview', title: 'Listings Overview', card: 'Normalized listings' },
      { route: '/real8-listings/listings', title: 'Listings', card: 'Recorded listings' },
      { route: '/real8-listings/listings/new', title: 'New Listing', card: 'Listing entry' },
      { route: '/real8-listings/agents', title: 'Agents', card: 'Agent records' },
      { route: '/real8-listings/offices', title: 'Offices', card: 'Office records' },
      { route: '/real8-listings/settings', title: 'Listings Settings', card: 'Listing posture' },
    ],
  },
  {
    service: 'real8-valuation',
    label: 'Valuation',
    pages: [
      { route: '/real8-valuation/overview', title: 'Valuation Overview', card: 'Regression model' },
      { route: '/real8-valuation/appraisals', title: 'Appraisals', card: 'Recorded appraisals' },
      {
        route: '/real8-valuation/regressions',
        title: 'Regression Model',
        card: 'Coefficients per postal prefix',
      },
      { route: '/real8-valuation/regressions/new', title: 'Load Regression', card: 'Regression entry' },
      { route: '/real8-valuation/settings', title: 'Valuation Settings', card: 'Valuation posture' },
    ],
  },
  {
    service: 'real8-floorplan',
    label: 'Floorplan',
    pages: [
      { route: '/real8-floorplan/overview', title: 'Floorplan Overview', card: 'Detection registry' },
      { route: '/real8-floorplan/designs', title: 'Designs', card: 'Floorplan designs' },
      { route: '/real8-floorplan/detectors', title: 'Detectors', card: 'Detection models' },
      { route: '/real8-floorplan/detectors/new', title: 'Register Detector', card: 'Detector entry' },
      { route: '/real8-floorplan/detections', title: 'Detections', card: 'Recorded detections' },
      { route: '/real8-floorplan/settings', title: 'Floorplan Settings', card: 'Floorplan posture' },
    ],
  },
  {
    service: 'real8-geo',
    label: 'Geo',
    pages: [
      { route: '/real8-geo/overview', title: 'Geo Overview', card: 'Place index' },
      { route: '/real8-geo/places', title: 'Places', card: 'Resolved places' },
      { route: '/real8-geo/addresses', title: 'Address Digests', card: 'Address registry' },
      { route: '/real8-geo/addresses/new', title: 'Resolve Address', card: 'Resolve one address' },
      { route: '/real8-geo/schools', title: 'Schools', card: 'School point set' },
      { route: '/real8-geo/malls', title: 'Malls', card: 'Mall point set' },
      { route: '/real8-geo/settings', title: 'Geo Settings', card: 'Geo posture' },
    ],
  },
];

/** Every page the console must render, flattened. */
export function allPages(): ConsoleRoute[] {
  return PAGE_MANIFEST.flatMap((s) => s.pages);
}
