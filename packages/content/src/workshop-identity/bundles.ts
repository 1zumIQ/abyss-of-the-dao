import { builtinManifestHash, builtinUids } from './generated';
import jubaoqiankun from './preinstalled-dlcs/5.7.0/jubaoqiankun.json' with { type: 'json' };
import taohuazhuozhuo from './preinstalled-dlcs/5.7.0/taohuazhuozhuo.json' with { type: 'json' };
import xingluowanxiang from './preinstalled-dlcs/5.7.0/xingluowanxiang.json' with { type: 'json' };
import zhutianguren from './preinstalled-dlcs/5.7.0/zhutianguren.json' with { type: 'json' };
import jiewaixinke from './preinstalled-dlcs/5.7.0/jiewaixinke.json' with { type: 'json' };
import zhongshengbaixiang from './preinstalled-dlcs/5.7.0/zhongshengbaixiang.json' with { type: 'json' };
import zhanxianmeng from './preinstalled-dlcs/5.7.0/zhanxianmeng.json' with { type: 'json' };

export const BUNDLE_CORE_VERSION = '5.7.0';
export const BUNDLE_MIGRATION_SOURCE_VERSION = '5.6.0';

export const builtinDlcDefinitions = [
  jubaoqiankun, taohuazhuozhuo, xingluowanxiang, zhutianguren, jiewaixinke, zhongshengbaixiang, zhanxianmeng,
];

export const builtinDlcs = builtinDlcDefinitions.map(bundle => ({
  ...bundle,
  version: BUNDLE_CORE_VERSION,
  uids: bundle.memberEntryIds.map(entryId => builtinUids.get(entryId)!),
}));

export function isBuiltinDlc(packageId: string): boolean {
  return builtinDlcDefinitions.some(bundle => bundle.packageId === packageId);
}

export function builtinDlcsForManifest(version: string, hash: string) {
  if (version === BUNDLE_CORE_VERSION && hash !== builtinManifestHash) {
    throw new Error('Unexpected CardManifest hash for built-in DLCs');
  }
  return cardBundles(version);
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
