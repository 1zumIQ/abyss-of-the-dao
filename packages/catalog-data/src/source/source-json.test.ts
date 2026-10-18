import { describe, expect, it } from 'vitest';

import {
  decodeSourceBookEntries,
  decodeSourceRegexScripts,
} from './source-json';

describe('catalog source JSON decoders', () => {
  it('normalizes the supported source fields and strips future additions', () => {
    const source = {
      data: {
        character_book: {
          entries: [{
            id: 1,
            comment: '人物详情：林若悠',
            enabled: true,
            keys: ['林若悠'],
            content: '正文',
            futureEntryField: true,
          }],
          futureBookField: true,
        },
        extensions: {
          regex_scripts: [{
            scriptName: 'MVU状态栏',
            replaceString: '<main />',
            futureScriptField: true,
          }],
        },
        futureDataField: true,
      },
      futureRootField: true,
    };

    expect(decodeSourceBookEntries(source)).toEqual([{
      id: 1,
      comment: '人物详情：林若悠',
      enabled: true,
      keys: ['林若悠'],
      content: '正文',
    }]);
    expect(decodeSourceRegexScripts(source)).toEqual([{
      scriptName: 'MVU状态栏',
      replaceString: '<main />',
    }]);
  });

  it('fails closed when required source collections are missing or malformed', () => {
    expect(() => decodeSourceBookEntries({ data: {} })).toThrow(
      'Missing or invalid data.character_book.entries',
    );
    expect(() => decodeSourceRegexScripts({
      data: { extensions: { regex_scripts: 'not-an-array' } },
    })).toThrow('Missing or invalid data.extensions.regex_scripts');
  });
});
