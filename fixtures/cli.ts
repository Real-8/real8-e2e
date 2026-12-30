// SPDX-FileCopyrightText: Copyright Logically Magic Inc. <hello@logicallymagic.com>
// SPDX-FileCopyrightText: Copyright Hamid Jahanzad <Hamid@Jahanzad.com>
// SPDX-FileCopyrightText: Copyright Contributors to the Real8:E2E
// SPDX-License-Identifier: Apache-2.0

// fixtures/cli.ts - sentin8-cli runner and the Real8 provisioners, delegated
// to @sentin8/e2e-engine where the engine owns the machinery.
//
// The engine owns the subprocess runner (isolated HOME, fleet TLS posture,
// version-banner JSON parsing), `cliDo` / `cliCall`, and `assertCliOk`. This
// module adds the platform-provisioning helpers the Real8 setup needs and
// keeps the headless device-flow sign-in and token refresh beside them.

import { join } from 'node:path';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { platformDomain, platformAuthUrl, suiteEnvSlug } from './env.js';
import { logStep } from './log.js';
import {
  runCli as engineRunCli,
  cliDo as engineCliDo,
  cliCall as engineCliCall,
  type CliResult,
  type RunCliOptions,
} from '@sentin8/e2e-engine/cli';
import { loadConfig } from '@sentin8/e2e-engine/config';

export { type CliResult, type RunCliOptions };
export { assertCliOk, jsonObj, extractId } from '@sentin8/e2e-engine/cli';

/** The CLI's isolated state HOME for this suite - the engine's runner reads it. */
export const CLI_HOME = join(process.cwd(), '.tmp', 'cli-home');

/** Run `sentin8-cli` once via the engine runner. */
export function runCli(args: string[], opts: RunCliOptions = {}): Promise<CliResult> {
  return engineRunCli(args, loadConfig(), opts);
}

/** `call <service> <METHOD> <path> [--body JSON] [--env ID]` via the engine. */
export function cliCall(
  service: string,
  method: string,
  path: string,
  body?: unknown,
  envId?: string,
): Promise<CliResult> {
  return engineCliCall(service, method, path, body, loadConfig(), { envId });
}

/** `do <command> <subcommand> <action> --field value ... [--env ID]`. */
export function cliDo(
  command: string,
  subcommand: string,
  action: string,
  fields: Record<string, string | number | boolean>,
  envId?: string,
): Promise<CliResult> {
  return engineCliDo(command, subcommand, action, fields as Record<string, string>, loadConfig(), {
    envId,
  });
}

/**
 * `call` variant that retries transient denials while the platform finishes
 * provisioning the caller's access model.
 *
 * Two transient deny classes exist right after org/env creation: a plain 403
 * ("not a member") while org membership lands, and `forbidden by policy` while
 * Shield's policy cache for the fresh env loads. Anything else is returned
 * immediately - a real refusal must surface, not be retried away.
 */
export async function cliCallSettled(
  service: string,
  method: string,
  path: string,
  body?: unknown,
  envId?: string,
  opts: { tries?: number; delayMs?: number } = {},
): Promise<CliResult> {
  const tries = opts.tries ?? 20;
  const delayMs = opts.delayMs ?? 1_000;
  let last!: CliResult;
  for (let i = 0; i < tries; i++) {
    last = await cliCall(service, method, path, body, envId);
    if (last.exitCode === 0) return last;
    const detail = `${last.stderr} ${last.stdout}`.toLowerCase();
    const transient =
      detail.includes('403') ||
      detail.includes('forbidden by policy') ||
      detail.includes('not a member') ||
      last.exitCode === -1;
    if (!transient) return last;
    await new Promise((r) => setTimeout(r, delayMs));
  }
  return last;
}

/** `do` variant with the same provisioning-barrier retry. */
export async function cliDoSettled(
  command: string,
  subcommand: string,
  action: string,
  fields: Record<string, string | number | boolean>,
  envId?: string,
  opts: { tries?: number; delayMs?: number } = {},
): Promise<CliResult> {
  const tries = opts.tries ?? 10;
  const delayMs = opts.delayMs ?? 1_000;
  let last!: CliResult;
  for (let i = 0; i < tries; i++) {
    last = await cliDo(command, subcommand, action, fields, envId);
    if (last.exitCode === 0) return last;
    const detail = `${last.stderr} ${last.stdout}`.toLowerCase();
    const transient =
      detail.includes('403') ||
      detail.includes('forbidden by policy') ||
      detail.includes('not a member');
    if (!transient) return last;
    await new Promise((r) => setTimeout(r, delayMs));
  }
  return last;
}

/**
 * Refresh the CLI credentials' access token in place via the OAuth
 * `refresh_token` grant.
 *
 * Org and env creation grant the operator roles asynchronously, and the
 * platform recomputes the scope set live at token-mint time. A refresh picks up
 * the new admin scopes the earlier token predates - re-running the device flow
 * would mint a token whose scopes were computed before the grant settled.
 */
export async function cliRefreshToken(): Promise<void> {
  const credPath = join(CLI_HOME, '.sentin8', 'credentials');
  const raw = await readFile(credPath, 'utf-8').catch(() => {
    throw new Error('cliRefreshToken: no credentials file (run cliSignIn first)');
  });
  const creds = JSON.parse(raw) as {
    access_token: string;
    refresh_token: string;
    expires_at: string;
    sentin8_auth_url: string;
  };
  if (!creds.refresh_token) {
    throw new Error('cliRefreshToken: no refresh_token in credentials');
  }
  const resp = await fetch(`${creds.sentin8_auth_url}/oauth/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: creds.refresh_token,
      client_id: 'sentin8-cli',
    }),
  });
  if (!resp.ok) {
    throw new Error(
      `cliRefreshToken: refresh failed: HTTP ${resp.status} ${(await resp.text()).slice(0, 200)}`,
    );
  }
  const token = (await resp.json()) as {
    access_token: string;
    refresh_token?: string;
    expires_in: number;
  };
  creds.access_token = token.access_token;
  if (token.refresh_token) creds.refresh_token = token.refresh_token;
  creds.expires_at = new Date(Date.now() + (token.expires_in ?? 3600) * 1000).toISOString();
  await writeFile(credPath, JSON.stringify(creds, null, 2), { mode: 0o600 });
  logStep('refreshed the CLI operator token (picks up org/env admin scopes)', 'cli');
}

/**
 * Fully headless CLI sign-in via the device flow.
 *
 *   1. sign-up (auth REST; 409 = already exists),
 *   2. request a device code,
 *   3. sign in with the primary password and approve via `/device/verify`,
 *   4. poll the token,
 *   5. write the CLI credentials file the engine's `runCli` children ride on.
 */
export async function cliSignIn(email: string, password: string): Promise<void> {
  const authURL = platformAuthUrl();
  const hostname = `auth.ops.sys.${platformDomain()}`;

  const su = await fetch(`${authURL}/v1/sign-up`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-sentin8-hostname': hostname },
    body: JSON.stringify({ email, password, first_name: 'Real8', last_name: 'Operator' }),
    signal: AbortSignal.timeout(15_000),
  });
  if (su.status !== 200 && su.status !== 201 && su.status !== 409) {
    throw new Error(
      `cliSignIn: sign-up failed: HTTP ${su.status} ${(await su.text()).slice(0, 200)}`,
    );
  }

  const startResp = await fetch(`${authURL}/oauth/device`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: 'sentin8-cli',
      scope: 'openid profile email offline_access',
      audience: 'sentin8',
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!startResp.ok) {
    throw new Error(
      `cliSignIn: device authorize failed: HTTP ${startResp.status} ${(await startResp.text()).slice(0, 200)}`,
    );
  }
  const device = (await startResp.json()) as {
    device_code: string;
    user_code: string;
    expires_in: number;
  };

  const signInResp = await fetch(`${authURL}/v1/sign-in`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-sentin8-hostname': hostname },
    body: JSON.stringify({ email, password }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!signInResp.ok) {
    throw new Error(
      `cliSignIn: sign-in failed: HTTP ${signInResp.status} ${(await signInResp.text()).slice(0, 200)}`,
    );
  }
  const signInData = (await signInResp.json()) as { user_id: string; token: string };

  const verifyResp = await fetch(`${authURL}/device/verify`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${signInData.token}`,
    },
    body: JSON.stringify({ user_code: device.user_code }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!verifyResp.ok) {
    throw new Error(
      `cliSignIn: device verify failed: HTTP ${verifyResp.status} ${(await verifyResp.text()).slice(0, 200)}`,
    );
  }

  const startTime = Date.now();
  const maxWait = (device.expires_in ?? 900) * 1000;
  while (Date.now() - startTime < maxWait) {
    await new Promise((r) => setTimeout(r, 1_000));
    const tokenResp = await fetch(`${authURL}/oauth/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
        device_code: device.device_code,
        client_id: 'sentin8-cli',
      }),
      signal: AbortSignal.timeout(15_000),
    });
    const tokenData = (await tokenResp.json()) as {
      access_token?: string;
      refresh_token?: string;
      token_type?: string;
      expires_in?: number;
      error?: string;
    };
    if (tokenData.access_token) {
      const credentials = {
        access_token: tokenData.access_token,
        refresh_token: tokenData.refresh_token ?? '',
        token_type: tokenData.token_type ?? 'Bearer',
        expires_at: new Date(Date.now() + (tokenData.expires_in ?? 3600) * 1000).toISOString(),
        sentin8_auth_url: authURL,
        user: { email, subject_id: signInData.user_id, scopes: [] },
      };
      const sentin8Dir = join(CLI_HOME, '.sentin8');
      await mkdir(sentin8Dir, { recursive: true });
      await writeFile(join(sentin8Dir, 'credentials'), JSON.stringify(credentials, null, 2), {
        mode: 0o600,
      });
      logStep(`signed in as ${email} (headless device flow)`, 'cli');
      return;
    }
    if (tokenData.error === 'authorization_pending' || tokenData.error === 'slow_down') continue;
    if (tokenData.error === 'expired_token' || tokenData.error === 'access_denied') {
      throw new Error(`cliSignIn: device flow rejected: ${tokenData.error}`);
    }
  }
  throw new Error('cliSignIn: device flow timed out waiting for approval');
}

/** The default env slug a fresh tenant is provisioned with. */
export function defaultEnvSlug(): string {
  return suiteEnvSlug();
}
