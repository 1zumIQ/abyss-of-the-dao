import { describe, expect, it } from 'vitest';
import { migrationTitlesByCoreVersion } from './generated';

describe('migration source matrix', () => {
  it('keeps every historical source through the 5.7 target', () => {
    for (const version of ['5.4.2', '5.5.0', '5.5.7', '5.6.0', '5.7.0']) {
      expect(migrationTitlesByCoreVersion.get(version)?.size).toBeGreaterThan(0);
    }
  });

  it('maps the same bundled entry to its source title in each release', () => {
    const entryId = 'daoyuan.worldbook.势力详情_桃花宗';
    for (const version of ['5.4.2', '5.5.0', '5.5.7', '5.6.0']) {
      expect([...migrationTitlesByCoreVersion.get(version)!.values()]
        .some(value => value.entryId === entryId)).toBe(true);
    }
  });
});
