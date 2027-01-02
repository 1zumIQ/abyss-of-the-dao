import fc from 'fast-check';
import { expect, it } from 'vitest';

import { directoryControllerState, workshopDirectoryController } from './directory-contract';

const padding = fc.array(fc.constantFrom(' ', '\t', '\u3000'), { maxLength: 8 }).map(chars => chars.join(''));

it('accepts whitespace around signed reads without accepting extra or mixed reads', () => {
  fc.assert(fc.property(padding, padding, fc.constantFrom('\n', '\r\n'), (left, right, end) => {
    for (const controller of workshopDirectoryController.controllers) {
      const line = (tag: string) => left + tag + right;
      const body = ['Local note', ...controller.reads.map(read => line(read.after))].join(end);
      expect(directoryControllerState(body, controller)).toBe('edited');
      for (const { before, after } of controller.reads) {
        expect(directoryControllerState(body.replace(after, () => 'Text' + after), controller)).toBe('incomplete');
        for (const extra of [before, after]) {
          expect(directoryControllerState(body + end + line(extra), controller)).toBe('incomplete');
          expect(directoryControllerState(body + end + 'Text' + extra, controller)).toBe('incomplete');
          expect(directoryControllerState(extra + 'Text' + end + body, controller)).toBe('incomplete');
        }
      }
    }
  }), { seed: 571, numRuns: 60 });
});
