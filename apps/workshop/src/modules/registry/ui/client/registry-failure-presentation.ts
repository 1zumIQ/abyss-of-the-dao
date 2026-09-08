'use client';

import { presentWorkshopCryptoFailure } from '@/platform/browser-crypto-presentation';

import type {
  WorkshopRegistrySnapshotFailureReason,
} from '@/modules/registry/client';
import type {
  WorkshopRegistryFailureCategory,
} from '@/modules/registry/ui/ConsumerRegistryActionSlots';

export type WorkshopRegistryFailurePresentation = Readonly<{
  category: WorkshopRegistryFailureCategory;
  title: string;
  description: string;
}>;

const PRESENTATIONS = Object.freeze({
  compatibility: Object.freeze({
    category: 'compatibility',
    ...presentWorkshopCryptoFailure('CRYPTO_ALGORITHM_UNSUPPORTED'),
  }),
  runtime: Object.freeze({
    category: 'runtime',
    ...presentWorkshopCryptoFailure('CRYPTO_OPERATION_FAILED'),
  }),
  connectivity: Object.freeze({
    category: 'connectivity',
    title: '暂时无法连接公开目录',
    description: '目录服务或网络暂时不可用。请稍后重试，无需刷新页面。',
  }),
  freshness: Object.freeze({
    category: 'freshness',
    title: '公开目录版本暂不可用',
    description: '当前目录快照已过期或尚未生效。请稍后重新加载。',
  }),
  integrity: Object.freeze({
    category: 'integrity',
    title: '公开目录内容校验未通过',
    description: '收到的目录内容不完整，或与已签名版本不一致。请稍后重试。',
  }),
  trust: Object.freeze({
    category: 'trust',
    title: '公开目录安全校验未通过',
    description: '当前页面与公开目录的信任配置不一致，或目录凭据未通过校验。请等待站点更新后重试。',
  }),
  unknown: Object.freeze({
    category: 'unknown',
    title: '公开目录暂时无法加载',
    description: '暂时无法确认公开目录状态。请稍后重试，无需刷新页面。',
  }),
} satisfies Record<
  WorkshopRegistryFailureCategory,
  WorkshopRegistryFailurePresentation
>);

export function presentWorkshopRegistryFailure(
  reason: WorkshopRegistrySnapshotFailureReason | null,
): WorkshopRegistryFailurePresentation {
  switch (reason) {
    case 'CRYPTO_UNAVAILABLE':
    case 'CRYPTO_ALGORITHM_UNSUPPORTED':
      return PRESENTATIONS.compatibility;
    case 'CRYPTO_OPERATION_FAILED':
      return PRESENTATIONS.runtime;
    case 'DESCRIPTOR_SOURCE_UNAVAILABLE':
    case 'INDEX_SOURCE_UNAVAILABLE':
      return PRESENTATIONS.connectivity;
    case 'DESCRIPTOR_EXPIRED':
    case 'DESCRIPTOR_NOT_YET_VALID':
      return PRESENTATIONS.freshness;
    case 'DESCRIPTOR_RESPONSE_INVALID':
    case 'INDEX_RESPONSE_INVALID':
    case 'INDEX_INTEGRITY_INVALID':
      return PRESENTATIONS.integrity;
    case 'BUILD_TRUST_INVALID':
    case 'DESCRIPTOR_KEY_UNTRUSTED':
    case 'DESCRIPTOR_SIGNATURE_INVALID':
    case 'DESCRIPTOR_TRUST_MISMATCH':
      return PRESENTATIONS.trust;
    case 'SNAPSHOT_ABORTED':
    case 'UNKNOWN':
    case null:
    default:
      return PRESENTATIONS.unknown;
  }
}

export function presentWorkshopRegistryFailureCategory(
  category: WorkshopRegistryFailureCategory,
): WorkshopRegistryFailurePresentation {
  return PRESENTATIONS[category];
}
