import { translate } from '@daoyuan/i18n/core';
import { expect, it } from 'vitest';

import { contentPresentationMessages } from './content-presentation-messages';
import { entryFieldLabel, entryFieldValue, listPhrase } from './entry-fields';

const m = (key: keyof typeof contentPresentationMessages.en) => translate(contentPresentationMessages, 'zh', key);

it.each([
  ['/worldbook/keys/-', m('entry.keys')],
  ['/worldbook/extensions/position', m('entry.position')],
  ['/worldbook/extensions/sticky', 'sticky'],
  ['/content', m('entry.code')],
  ['/markdownOnly', m('effect.display')],
  ['/injection/automaticEncounters', m('entry.automaticEncounters')],
  ['/openingPresets/entry/values', m('package.openingPresets')],
  ['', '/'],
])('names the field at %s', (pointer, label) => {
  expect(entryFieldLabel(pointer, 'zh')).toBe(label);
});

const phrase = (pointer: string, value: unknown) => entryFieldValue(pointer, value, 'zh').phrase;

it.each([
  ['/worldbook/extensions/position', 4, m('position.4')],
  ['/worldbook/extensions/probability', 60, '60%'],
  ['/worldbook/enabled', false, m('value.off')],
  ['/worldbook/keys', ['洛璃', '青云宗'], '洛璃、青云宗'],
  ['/placement', [1, 2], `${m('placement.1')}、${m('placement.2')}`],
  ['/placement/-', 2, m('placement.2')],
  ['/minDepth', null, m('depth.unlimited')],
  ['/info', '', m('value.none')],
  ['/worldbook/keys', [], m('value.none')],
  ['/data/rounds', '3', '"3"'],
  ['/data/rounds', 3, '3'],
])('reads the value at %s as a phrase: %j', (pointer, value, text) => {
  expect(phrase(pointer, value)).toBe(text);
});

it('shows a placement of a patch that Tavern has no text for by its code', () => {
  expect(phrase('/placement', [4])).toBe('4');
});

it('reads a list of any length in one phrase', () => {
  const keywords = Array.from({ length: 40 }, (_, index) => `keyword ${index}`);
  expect(listPhrase(keywords, 'en')).toBe(keywords.join(', '));
});

it.each([
  ['a comma inside a keyword and between two', '/worldbook/keys', [['a、b'], ['a', 'b'], ['a, b']]],
  ['no keywords, an empty one and one that says so', '/worldbook/keys', [[], [''], [m('value.none')]]],
  ['white space around, inside and outside of sight', '/info', ['a b', ' a b', 'a  b', 'a\u00a0b', 'a\u200b b', '" a b"']],
  ['an empty text and one that says so', '/info', ['', m('value.none'), '""']],
  ['members of data that differ in type only', '/data/x', [1, '1', true, 'true', null, 'null', '']],
])('tells apart %s', (_case, pointer, values) => {
  const phrases = values.map((value) => phrase(pointer, value));
  expect(phrases).not.toContain(null);
  expect(new Set(phrases).size).toBe(values.length);
});

it.each([
  ['/content', 'run()', 'run()', 'javascript'],
  ['/info', 'first\nsecond', 'first\nsecond', undefined],
  ['/data', { rounds: 3 }, '{\n  "rounds": 3\n}', 'json'],
])('leaves the value at %s to a source of its own', (pointer, value, source, language) => {
  expect(entryFieldValue(pointer, value, 'en')).toEqual({ phrase: null, source, language });
});
