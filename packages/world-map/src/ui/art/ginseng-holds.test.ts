import { expect, it } from 'vitest';
import { holds } from '../../../tooling/ginseng/holds';
import { HOLDS } from './ginseng-holds';

it('holds leaves, pot and berry where the poses of the root have them now', () => {
  expect(HOLDS).toEqual(holds().flat());
});
