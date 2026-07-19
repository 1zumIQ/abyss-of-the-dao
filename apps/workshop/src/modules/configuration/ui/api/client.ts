'use client';

import { z } from 'zod';

import {
  applyConfigurationUpgradeCommandCodec,
  configurationRootIntentCodec,
  createConfigurationCommandCodec,
  DEFAULT_WORKSHOP_CONFIGURATION_LIST_PAGE_SIZE,
  deleteConfigurationCommandCodec,
  patchConfigurationCommandCodec,
  planConfigurationUpgradeCommandCodec,
  workshopConfigurationBootstrapApiPath,
  workshopConfigurationBootstrapResponseEnvelopeSchemaV1,
  workshopConfigurationDeletionResponseEnvelopeSchemaV1,
  workshopConfigurationDetailResponseEnvelopeSchemaV1,
  workshopConfigurationErrorResponseEnvelopeSchemaV1,
  workshopConfigurationListQueryCodec,
  workshopConfigurationListResponseEnvelopeSchemaV1,
  workshopConfigurationUpgradePlanResponseEnvelopeSchemaV1,
  workshopConfigurationUpgradePlansApiPath,
  workshopConfigurationUpgradesApiPath,
  workshopConfigurationsApiPath,
  workshopConfigurationApiPath,
  type ConfigurationRootIntentDataV1,
  type ConfigurationUpgradePlanResultV1,
  type WorkshopConfigurationBootstrapV1,
  type WorkshopConfigurationDeletionResultV1,
  type WorkshopConfigurationListDataV1,
  type WorkshopConfigurationReadModelV1,
} from '@/modules/configuration/domain';
import {
  registryTargetsApiPath,
  registryTargetsResponseEnvelopeSchemaV1,
  type RegistryTargetV1,
} from '@/modules/registry/domain';
import {
  type ResolverIssueV1,
} from '@/modules/resolution/domain';

export class WorkshopConfigurationApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly issues: readonly ResolverIssueV1[] = [],
    readonly currentRevision?: number,
  ) {
    super(message);
    this.name = 'WorkshopConfigurationApiError';
  }
}

export class WorkshopConfigurationRequestError extends Error {
  constructor(message: string, readonly uncertain: boolean) {
    super(message);
    this.name = 'WorkshopConfigurationRequestError';
  }
}

export function shouldRefreshAfterConfigurationMutation(
  error: unknown,
  staleCodes: readonly string[] = [],
): boolean {
  if (error instanceof WorkshopConfigurationRequestError) return error.uncertain;
  return error instanceof WorkshopConfigurationApiError
    && (
      error.status >= 500
      || error.code === 'CONFIGURATION_REVISION_CONFLICT'
      || staleCodes.includes(error.code)
    );
}

function jsonRequest(body: unknown): RequestInit {
  return {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify(body),
  };
}

function jsonPatchRequest(body: unknown): RequestInit {
  return { ...jsonRequest(body), method: 'PATCH' };
}

function jsonDeleteRequest(body: unknown): RequestInit {
  return { ...jsonRequest(body), method: 'DELETE' };
}

async function readJson(
  response: Response,
  uncertain: boolean,
): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    throw new WorkshopConfigurationRequestError(
      '服务器返回了无法识别的配置响应',
      uncertain,
    );
  }
}

async function requestEnvelope<Value>(
  pathname: string,
  schema: z.ZodType<Value>,
  init: RequestInit | undefined,
  uncertainOnFailure: boolean,
): Promise<Value> {
  let response: Response;
  try {
    response = await fetch(pathname, {
      credentials: 'same-origin',
      cache: 'no-store',
      ...init,
    });
  } catch {
    throw new WorkshopConfigurationRequestError(
      uncertainOnFailure
        ? '网络连接中断，正在重新读取配置结果'
        : '网络连接中断，请稍后重试',
      uncertainOnFailure,
    );
  }

  const body = await readJson(response, uncertainOnFailure);
  if (!response.ok) {
    const parsedError = workshopConfigurationErrorResponseEnvelopeSchemaV1.safeParse(body);
    if (!parsedError.success) {
      throw new WorkshopConfigurationRequestError(
        'Workshop 配置服务暂时不可用',
        uncertainOnFailure && response.status >= 500,
      );
    }
    const error = parsedError.data.data;
    throw new WorkshopConfigurationApiError(
      response.status,
      error.code,
      error.message,
      error.issues,
      error.currentRevision,
    );
  }

  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw new WorkshopConfigurationRequestError(
      '服务器返回了不兼容的 Workshop 配置数据',
      uncertainOnFailure,
    );
  }
  return parsed.data;
}

export async function bootstrapWorkshopConfiguration(
  cardDataName: string,
): Promise<WorkshopConfigurationBootstrapV1> {
  const response = await requestEnvelope(
    workshopConfigurationBootstrapApiPath(),
    workshopConfigurationBootstrapResponseEnvelopeSchemaV1,
    jsonRequest(createConfigurationCommandCodec.encode({ cardDataName })),
    false,
  );
  return response.data;
}

export async function createWorkshopConfiguration(
  cardDataName: string,
): Promise<WorkshopConfigurationReadModelV1> {
  const response = await requestEnvelope(
    workshopConfigurationsApiPath(),
    workshopConfigurationDetailResponseEnvelopeSchemaV1,
    jsonRequest(createConfigurationCommandCodec.encode({ cardDataName })),
    true,
  );
  return response.data;
}

export async function listWorkshopConfigurations(input: Readonly<{
  cursor?: string | null;
  limit?: number;
}> = {}): Promise<WorkshopConfigurationListDataV1> {
  const query = workshopConfigurationListQueryCodec.encode({
    cursor: input.cursor ?? null,
    limit: input.limit ?? DEFAULT_WORKSHOP_CONFIGURATION_LIST_PAGE_SIZE,
  }).data;
  const search = new URLSearchParams({ limit: String(query.limit) });
  if (query.cursor) search.set('cursor', query.cursor);
  const response = await requestEnvelope(
    `${workshopConfigurationsApiPath()}?${search.toString()}`,
    workshopConfigurationListResponseEnvelopeSchemaV1,
    undefined,
    false,
  );
  return response.data;
}

export async function patchWorkshopConfiguration(input: Readonly<{
  configurationId: string;
  expectedRevision: number;
  rootIntent: ConfigurationRootIntentDataV1;
}>): Promise<WorkshopConfigurationReadModelV1> {
  const command = patchConfigurationCommandCodec.encode({
    configurationId: input.configurationId,
    expectedRevision: input.expectedRevision,
    rootIntent: configurationRootIntentCodec.encode(input.rootIntent),
  });
  const response = await requestEnvelope(
    workshopConfigurationApiPath(input.configurationId),
    workshopConfigurationDetailResponseEnvelopeSchemaV1,
    jsonPatchRequest(command),
    true,
  );
  return response.data;
}

export async function deleteWorkshopConfiguration(input: Readonly<{
  configurationId: string;
  expectedRevision: number;
}>): Promise<WorkshopConfigurationDeletionResultV1> {
  const command = deleteConfigurationCommandCodec.encode({
    configurationId: input.configurationId,
    expectedRevision: input.expectedRevision,
  });
  const response = await requestEnvelope(
    workshopConfigurationApiPath(input.configurationId),
    workshopConfigurationDeletionResponseEnvelopeSchemaV1,
    jsonDeleteRequest(command),
    true,
  );
  return response.data;
}

export async function planWorkshopConfigurationUpgrade(input: Readonly<{
  configurationId: string;
  expectedRevision: number;
  packageIds: readonly string[];
}>): Promise<ConfigurationUpgradePlanResultV1> {
  const command = planConfigurationUpgradeCommandCodec.encode({
    configurationId: input.configurationId,
    expectedRevision: input.expectedRevision,
    packageIds: [...input.packageIds],
  });
  const response = await requestEnvelope(
    workshopConfigurationUpgradePlansApiPath(input.configurationId),
    workshopConfigurationUpgradePlanResponseEnvelopeSchemaV1,
    jsonRequest(command),
    false,
  );
  return response.data;
}

export async function applyWorkshopConfigurationUpgrade(input: Readonly<{
  configurationId: string;
  expectedRevision: number;
  packageIds: readonly string[];
  expectedPlanHash: string;
}>): Promise<WorkshopConfigurationReadModelV1> {
  const command = applyConfigurationUpgradeCommandCodec.encode({
    configurationId: input.configurationId,
    expectedRevision: input.expectedRevision,
    packageIds: [...input.packageIds],
    expectedPlanHash: input.expectedPlanHash,
  });
  const response = await requestEnvelope(
    workshopConfigurationUpgradesApiPath(input.configurationId),
    workshopConfigurationDetailResponseEnvelopeSchemaV1,
    jsonRequest(command),
    true,
  );
  return response.data;
}

export async function searchConfigurationTargets(
  query: string,
): Promise<readonly RegistryTargetV1[]> {
  const search = new URLSearchParams({ query: query.normalize('NFC').trim() });
  const response = await requestEnvelope(
    `${registryTargetsApiPath()}?${search.toString()}`,
    registryTargetsResponseEnvelopeSchemaV1,
    undefined,
    false,
  );
  return response.data.targets;
}
