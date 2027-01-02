import fc from 'fast-check';
import { expect, it } from 'vitest';

import { directoryControllerState, workshopDirectoryController } from './directory-contract';

const padding = fc.array(fc.constantFrom(' ', '\t', '\u3000', '\u00a0', '\ufeff'), { maxLength: 8 }).map(chars => chars.join(''));
const lineBreak = fc.constantFrom('\n', '\r\n', '\r', '\u2028', '\u2029');

it('accepts whitespace around signed reads without accepting extra or mixed reads', () => {
  fc.assert(fc.property(padding, padding, lineBreak, (left, right, end) => {
    for (const controller of workshopDirectoryController.controllers) {
      const line = (tag: string) => left + tag + right;
      const body = ['Local note', ...controller.reads.map(read => line(read.after))].join(end);
      expect(directoryControllerState(body, controller).status).toBe('edited');
      for (const { before, after } of controller.reads) {
        expect(directoryControllerState(body.replace(after, () => 'Text' + after), controller).status).toBe('incomplete');
        for (const extra of [before, after]) {
          expect(directoryControllerState(body + end + line(extra), controller).status).toBe('incomplete');
          expect(directoryControllerState(body + end + 'Text' + extra, controller).status).toBe('incomplete');
          expect(directoryControllerState(extra + 'Text' + end + body, controller).status).toBe('incomplete');
        }
      }
    }
  }), { seed: 571, numRuns: 60 });
});

it('recognizes formatted reads and rejects an extra read of any directory in either controller', () => {
  const { controllers } = workshopDirectoryController;
  const all = controllers.flatMap(controller => controller.reads);
  fc.assert(fc.property(padding, lineBreak, fc.constantFrom(...all), (indent, end, extra) => {
    const format = (tag: string) => tag.replace('<%- ', '<%-' + indent).replace(' ?? ', ' ??' + end + indent)
      .replace('getwi(null, ', 'getwi ( null,' + end + indent).replaceAll("'", '"');
    for (const controller of controllers) {
      const body = controller.reads.map(({ after }) => format(after)).join(end);
      expect(directoryControllerState(body, controller).status).toBe('edited');
      for (const tag of [extra.before, extra.after]) {
        expect(directoryControllerState(body + end + 'Note ' + format(tag), controller).status).toBe('incomplete');
      }
    }
  }), { seed: 572, numRuns: 60 });
});

it.each([
  ['joined identifiers', 'await window', 'awaitwindow'],
  ['split member', 'directories', 'direc tories'],
  ['changed lookup string', '仙界关键人物', '仙界关键人物 '],
  ['changed operator', '??', '||'],
  ['changed fallback text', 'is unavailable', 'isunavailable'],
  ['escaped EJS', '<%-', '<%%-'],
])('rejects a read with %s', (_, before, after) => {
  const controller = workshopDirectoryController.controllers[1];
  const body = controller.reads[0]!.after.replace(before, after);
  expect(directoryControllerState(body, controller).status).toBe('changed');
});

it('counts executable reads without treating local examples as extra calls', () => {
  const controller = workshopDirectoryController.controllers[1];
  const { after } = controller.reads[0]!;
  const call = "getwi(null, '仙界关键人物')";
  const body = [
    after,
    '<%# ' + call + ' %>',
    '<%%- await ' + call + ' -%>',
    '<% // ' + call + ' %>',
    '<% /* ' + call + ' */ %>',
    '<%- "' + call + '" %>',
    "<%- await getwi(null, '仙界关键人物' + '补充') %>",
  ].join('\n');
  expect(directoryControllerState(body, controller).status).toBe('edited');
  expect(directoryControllerState(body + '\n<%- await ' + call + ' -%>', controller).status).toBe('incomplete');
  const extra = '<%- await getwi(/* book */ null, `仙界关键人物`, {}) -%>';
  expect(directoryControllerState(body + '\n' + extra, controller).status).toBe('incomplete');
});
