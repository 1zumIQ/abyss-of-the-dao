import { describe, expect, it } from 'vitest';
import { excerptOf } from './excerpt';

const source = [
  '## 来历',
  '- **身份**：玉灵宫圣女，自幼随师[修行](/lore/x)。',
  '',
  '她 awakens at dawn，虚实难测。',
].join('\n');

describe('excerptOf', () => {
  it('surrounds a passage with only the rest of its own paragraph', () => {
    expect(excerptOf(source, '自幼随师修行')).toEqual({
      before: '身份：玉灵宫圣女，',
      selected: '自幼随师修行',
      after: '',
    });
    expect(excerptOf(source, 'awakens at dawn')).toEqual({
      before: '她',
      selected: 'awakens at dawn',
      after: '虚实难测。',
    });
  });

  it('reads a passage as the page showed it, across paragraphs', () => {
    expect(excerptOf(source, '身份：玉灵宫圣女，自幼随师修行。\n\n她 awakens')).toMatchObject({
      before: '',
      after: 'at dawn，虚实难测。',
    });
  });

  it('finds no place for a passage the text no longer has', () => {
    expect(excerptOf(source, '身份：玉灵宫长老')).toBeNull();
    expect(excerptOf(source, '**')).toBeNull();
  });
});
