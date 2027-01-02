import fc from 'fast-check';
import { expect, it } from 'vitest';

import { planCardEntryGroupSwitches, summarizeCardEntryGroup } from './entry-groups';

const switches = fc.array(fc.record({
  enabled: fc.constantFrom(true, false, null),
  editable: fc.boolean(),
  effectiveDefault: fc.boolean(),
  skipEnableAll: fc.boolean(),
})).map(rows => rows.map((row, index) => ({ ...row, entryId: String(index) })));

it('offers exactly the group actions that change a switch, including mixed and unavailable members', () => {
  fc.assert(fc.property(switches, members => {
    const summary = summarizeCardEntryGroup(members);
    expect(summary.canEnableAll).toBe(planCardEntryGroupSwitches('enable-all', members).length > 0);
    expect(summary.canDisableAll).toBe(planCardEntryGroupSwitches('disable-all', members).length > 0);
    expect(summary.canRestoreDefaults).toBe(planCardEntryGroupSwitches('restore-defaults', members).length > 0);
  }), { seed: 571, numRuns: 100 });
});
