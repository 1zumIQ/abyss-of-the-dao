import { getOpeningBuiltinData, getOpeningEroFortunePool } from '@daoyuan/card-data/opening';
import type { OpeningRandomState } from '@daoyuan/domain/opening/draft';

/**
 * The random state a shipped creator stored for a hard-mode 5.7.1 draw: five
 * standard candidates and five extra ones, before 5.7.1 drew five in total.
 */
export function shippedHardDraw(coreVersion: string): OpeningRandomState {
  const data = getOpeningBuiltinData(coreVersion);
  const candidate = (kind: 'normal' | 'ero') => (name: string) => {
    const source = (kind === 'ero' ? getOpeningEroFortunePool(data) : data.restrictedFortunePresets).find((entry) => entry.name === name);
    if (!source) throw new Error(`${coreVersion} has no fortune ${name}`);
    return { fortune: { name, description: source.desc }, kind, isTrue: false };
  };
  const normal = ['伪·扫地僧', '伪·龙王归来', '伪·黄泉引路人', '伪·键盘侠道', '伪·大荒囚天指'].map(candidate('normal'));
  const extra = ['淫·魔镜分身', '淫·双性支配', '淫·催眠常识', '淫·扶她之身', '淫·爱奴契约'].map(candidate('ero'));
  return {
    spiritRootRolls: 3, fortuneRolls: 4, spiritRootResult: '凡品 · 金灵根 (杂乱不堪，四/五灵根混杂)',
    candidates: [...normal, ...extra], selected: [normal[0]!, extra[0]!],
    cheat: false, ero: true, heavy: false, customSelection: false,
  };
}
