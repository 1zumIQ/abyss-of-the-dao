import type { createInstallHarness } from '../src/entrypoint/__fixtures__/install-native';
import { readFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import { expect, type APIRequestContext, type Page } from '@playwright/test';
import * as z from 'zod';

// The delivery process supplies files; this suite owns only its read-only input
// projection and verifies the isolated instance before issuing native writes.
const fixtureSchema = z.object({
  kind: z.literal('daoyuan-opening-isolated-tavern'),
  root: z.string(), runtime: z.string(), data: z.string(),
  url: z.string().regex(/^http:\/\/127\.0\.0\.1:\d{2,5}$/u), instanceId: z.uuid(),
});
export type NativeFixture = z.infer<typeof fixtureSchema>;

export async function loadNativeFixture(): Promise<NativeFixture> {
  const manifestPath = process.env.OPENING_TAVERN_FIXTURE;
  if (!manifestPath) throw new Error('Set OPENING_TAVERN_FIXTURE to an isolated Tavern fixture manifest.');
  const fixture = fixtureSchema.parse(JSON.parse(await readFile(manifestPath, 'utf8')));
  const fixtureRoot = await realpath(fixture.root);
  if (!path.basename(fixtureRoot).startsWith('daoyuan-opening-tavern-')
    || path.resolve(fixture.runtime) !== path.join(fixture.root, 'runtime')
    || path.resolve(fixture.data) !== path.join(fixture.root, 'data')) {
    throw new Error('Expected an isolated opening fixture.');
  }
  return fixture;
}

export async function verifyNativeFixture(request: APIRequestContext, fixture: NativeFixture) {
  expect(await (await request.get(`${fixture.url}/opening-e2e/identity.json`)).json()).toEqual({
    kind: fixture.kind, instanceId: fixture.instanceId,
  });
}

export async function post(fixture: NativeFixture, page: Page, endpoint: string, body: unknown) {
  const token = z.object({ token: z.string() }).parse(await (await page.request.get(`${fixture.url}/csrf-token`)).json()).token;
  const response = await page.request.post(`${fixture.url}${endpoint}`, { headers: { 'X-CSRF-Token': token }, data: body });
  expect(response.ok(), `${endpoint}: ${response.status()}`).toBe(true);
  return response.json() as Promise<unknown>;
}

type Applied = Awaited<ReturnType<ReturnType<typeof createInstallHarness>['apply']>>;

export function expectPreviewApplied(result: Pick<Applied, 'snapshot' | 'plan' | 'proposed' | 'sourceSnapshotId'>) {
  expect(result.sourceSnapshotId).toBe(result.plan.snapshotId);
  const ledger = result.snapshot.installation;
  expect([...(ledger?.packages ?? []).map(pkg => pkg.packageId), ...ledger?.installedBuiltinDlcs ?? []].sort()).toEqual(result.proposed);
  if (ledger) expect(ledger.registry).toEqual(result.plan.registry);
  for (const pkg of result.plan.target.packages) {
    expect(ledger?.packages.find(item => item.packageId === pkg.release.packageId)).toMatchObject({
      ...pkg.release, installationOwnership: pkg.installationOwnership,
    });
  }
}
