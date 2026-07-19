import { describe, expect, it } from '@jest/globals';

import { localEntryIssues } from './local-validation';

describe('localEntryIssues', () => {
  it('maps release-schema feedback to stable editor pointers and human copy', () => {
    const issues = localEntryIssues({
      type: 'regex',
      content: {
        id: '550e8400-e29b-41d4-a716-446655440000',
        scriptName: '',
        disabled: false,
        runOnEdit: false,
        findRegex: '',
        trimStrings: [],
        replaceString: '',
        placement: [],
        substituteRegex: 0,
        minDepth: null,
        maxDepth: null,
        markdownOnly: false,
        promptOnly: false,
      },
    });

    expect(issues).toEqual(expect.arrayContaining([
      { pointer: '/content/scriptName', message: '脚本名称不能为空，首尾不能包含空格。' },
      { pointer: '/content/findRegex', message: '匹配表达式不能为空。' },
    ]));
  });
});
