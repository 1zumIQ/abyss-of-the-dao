import { describe, expect, it } from 'vitest';

import {
  WORKSHOP_SCRIPT_CODE_MAX_NESTING,
  analyzeTavernHelperScriptCode,
  tavernHelperScriptModule,
} from './script-code';

const codes = (content: string) => analyzeTavernHelperScriptCode(content).map(({ code }) => code);

describe('Tavern Helper script code analysis', () => {
  it('accepts code that runs as the host inline module script', () => {
    expect(codes([
      'const label = "道源";',
      'await new Promise((resolve) => setTimeout(resolve, 0));',
      'export const ready = true;',
      'export default label;',
      'console.info(import.meta.url, `${label}`);',
      'eventOn(tavern_events.MESSAGE_SENT, () => toastr.info(label));',
    ].join('\n'))).toEqual([]);
    expect(codes('')).toEqual([]);
  });

  it('reports syntax errors at their authored position', () => {
    expect(analyzeTavernHelperScriptCode('const ok = 1;\nconst broken = ;\n')).toEqual([{
      code: 'script_syntax_invalid',
      message: 'JavaScript syntax error: Unexpected token. The code may not run in Tavern Helper; syntax analysis is incomplete.',
      textRange: { start: { line: 2, column: 16 }, end: { line: 2, column: 17 } },
    }]);
  });

  it('parses with the module goal the host uses', () => {
    // Module code is strict and cannot use HTML-like comments.
    expect(codes('with (Math) { max(1, 2); }')).toEqual(['script_syntax_invalid']);
    expect(codes('const value = 010;')).toEqual(['script_syntax_invalid']);
    expect(codes('<!-- legacy comment\nconst value = 1;')).toEqual(['script_syntax_invalid']);
    // The host inserts a line break before the code, so a hashbang is not first.
    expect(codes('#!/usr/bin/env node\nconst value = 1;')).toEqual(['script_syntax_invalid']);
  });

  it('reports every form that loads another module', () => {
    const findings = analyzeTavernHelperScriptCode([
      "import 'https://example.com/side-effect.js';",
      "import { helper } from 'https://example.com/helper.js';",
      "export * from './all.js';",
      "export { named } from './named.js';",
      'async function later() {',
      "  return import('https://example.com/lazy.js');",
      '}',
    ].join('\n'));
    expect(findings.map(({ code, textRange }) => [code, textRange.start.line])).toEqual([
      ['script_static_import_unsupported', 1],
      ['script_static_import_unsupported', 2],
      ['script_reexport_unsupported', 3],
      ['script_reexport_unsupported', 4],
      ['script_dynamic_import_unsupported', 6],
    ]);
    expect(findings[4]!.textRange).toEqual({
      start: { line: 6, column: 10 },
      end: { line: 6, column: 47 },
    });
  });

  it('explains that remote module bytes and mutable references are not frozen by submission', () => {
    const [finding] = analyzeTavernHelperScriptCode(
      "import('https://cdn.jsdelivr.net/gh/fanfan0309/daoyuan-baiyi-panel@main/index.js')",
    );

    expect(finding).toMatchObject({ code: 'script_dynamic_import_unsupported' });
    expect(finding?.message).toContain('not frozen with the submission');
    expect(finding?.message).toMatch(/@main.*change after review/u);
  });

  it('does not mistake other uses of the word import for module loads', () => {
    expect(codes([
      "const text = \"import x from 'y'\";",
      '// import("z") in a comment',
      '/* export * from "w" */',
      'const options = { import: true, export: false };',
      'options.import = loader.import(text);',
      'const template = `import(${text})`;',
      'const pattern = /import\\(/u;',
    ].join('\n'))).toEqual([]);
  });

  it('analyzes the code inside one host Markdown fence at its authored position', () => {
    const findings = analyzeTavernHelperScriptCode("\n```javascript\nconst ok = 1;\nimport x from 'y';\n```\n");
    expect(findings).toEqual([expect.objectContaining({
      code: 'script_static_import_unsupported',
      textRange: { start: { line: 4, column: 1 }, end: { line: 4, column: 19 } },
    })]);
    // Without a closing fence the host runs the content itself.
    expect(codes('```js\nconst ok = 1;')).toEqual(['script_syntax_invalid']);
  });

  it('exposes the module text the host runs with its offset in the content', () => {
    const content = "\n```javascript\nconst ok = 1;\nimport x from 'y';\n```\n";
    expect(tavernHelperScriptModule(content)).toEqual({
      code: "const ok = 1;\nimport x from 'y';",
      offset: content.indexOf('const'),
    });
    expect(tavernHelperScriptModule('```js\nconst ok = 1;')).toEqual({ code: '```js\nconst ok = 1;', offset: 0 });
  });

  it('reports text that would end the inline module script early', () => {
    expect(analyzeTavernHelperScriptCode('const html = "</SCRIPT><b>";').map(({ code, textRange }) => [code, textRange]))
      .toEqual([[
        'script_inline_end_tag',
        { start: { line: 1, column: 15 }, end: { line: 1, column: 23 } },
      ]]);
    // The host appends a line break, which also completes the end tag.
    expect(codes('const html = 1; // </script')).toEqual(['script_inline_end_tag']);
    expect(codes('const html = "<\\/script>"; const other = ["</scripts>", "</script"];')).toEqual([]);
  });

  it('bounds nesting deterministically instead of exhausting the parser stack', () => {
    const nested = (depth: number) => `const value = ${'('.repeat(depth)}1${')'.repeat(depth)};`;
    expect(codes(nested(WORKSHOP_SCRIPT_CODE_MAX_NESTING))).toEqual([]);
    expect(analyzeTavernHelperScriptCode(nested(WORKSHOP_SCRIPT_CODE_MAX_NESTING + 1))).toEqual([
      expect.objectContaining({
        code: 'script_nesting_exceeded',
        textRange: expect.objectContaining({
          start: { line: 1, column: 15 + WORKSHOP_SCRIPT_CODE_MAX_NESTING },
        }),
      }),
    ]);
    expect(codes(`const value = ${'!'.repeat(200_000)}true;`)).toEqual(['script_nesting_exceeded']);
  });
});
