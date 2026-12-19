import { injectionId, WORKSHOP_CHARACTER_POOL_CORE_VERSIONS } from '@daoyuan/content/versioning/cards';
import { historicalOwners, builtinRegexIds, builtinUids } from './generated';
import jubaoqiankun from './preinstalled-dlcs/5.7.0/jubaoqiankun.json' with { type: 'json' };
import taohuazhuozhuo from './preinstalled-dlcs/5.7.0/taohuazhuozhuo.json' with { type: 'json' };
import xingluowanxiang from './preinstalled-dlcs/5.7.0/xingluowanxiang.json' with { type: 'json' };
import zhutianguren from './preinstalled-dlcs/5.7.0/zhutianguren.json' with { type: 'json' };
import jiewaixinke from './preinstalled-dlcs/5.7.0/jiewaixinke.json' with { type: 'json' };
import zhongshengbaixiang from './preinstalled-dlcs/5.7.0/zhongshengbaixiang.json' with { type: 'json' };
import zhanxianmeng from './preinstalled-dlcs/5.7.0/zhanxianmeng.json' with { type: 'json' };
import characterCreator from './preinstalled-dlcs/5.7.0/character_creator.json' with { type: 'json' };
import mvuStatusbar from './preinstalled-dlcs/5.7.0/mvu_statusbar.json' with { type: 'json' };
import chiyuStatusbar from './preinstalled-dlcs/5.7.0/chiyu_statusbar.json' with { type: 'json' };
import qiyueStatusbar from './preinstalled-dlcs/5.7.0/qiyue_statusbar.json' with { type: 'json' };

export const BUNDLE_CORE_VERSION = '5.7.0';
export const BUNDLE_MIGRATION_SOURCE_VERSION = '5.6.0';

export const builtinDlcDefinitions = [
  jubaoqiankun, taohuazhuozhuo, xingluowanxiang, zhutianguren, jiewaixinke, zhongshengbaixiang, zhanxianmeng,
  characterCreator, mvuStatusbar, chiyuStatusbar, qiyueStatusbar,
];

export const builtinDlcs = builtinDlcDefinitions.map(bundle => ({
  ...bundle,
  version: BUNDLE_CORE_VERSION,
  uids: bundle.memberEntryIds.flatMap(entryId => builtinUids.get(entryId) ?? []),
  regexIds: bundle.memberEntryIds.flatMap(entryId => builtinRegexIds.get(entryId) ?? []),
}));

export { injectionId };

export function injectionForCard(version: string) {
  return WORKSHOP_CHARACTER_POOL_CORE_VERSIONS.some(v => v === version)
    ? { packageId: injectionId, displayName: '创意工坊注入', version }
    : undefined;
}

export function cardDlcs(version: string) {
  const pool = injectionForCard(version);
  return [...cardBundles(version), ...(pool ? [pool] : [])];
}

export function isBuiltinDlc(packageId: string): boolean {
  return packageId === injectionId || builtinDlcDefinitions.some(bundle => bundle.packageId === packageId);
}

export function builtinDlcsForManifest(version: string, hash: string) {
  if (version === BUNDLE_CORE_VERSION && hash !== registeredCardHash(version)) {
    throw new Error('Unexpected CardManifest hash for built-in DLCs');
  }
  return cardBundles(version);
}

export function registeredCardHash(version: string) {
  return historicalOwners.get(version)?.hash;
}

export function historicalOwner(version: string, id: string, hash?: string) {
  const card = historicalOwners.get(version);
  if (hash && card?.hash !== hash) throw new Error('Unexpected historical CardManifest hash');
  return card?.owners.get(id);
}

export function bundleOwnerByEntryId(version: string, entryId: string) {
  return cardBundles(version).find(bundle => bundle.memberEntryIds.includes(entryId));
}

export function cardBundles(version: string) {
  return version === BUNDLE_CORE_VERSION ? builtinDlcs : [];
}

export function bundleUid(packageId: string, entryId: string) {
  return bundleOwnerByEntryId(BUNDLE_CORE_VERSION, entryId)?.packageId === packageId ? builtinUids.get(entryId) : undefined;
}
