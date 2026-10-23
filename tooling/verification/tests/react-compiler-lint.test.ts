import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { Linter, type ESLint } from 'eslint';
import { parser } from 'typescript-eslint';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const hooksDirectory = dirname(require.resolve('eslint-plugin-react-hooks'));

describe.each(['development', 'production'])('React compiler lint %s bundle', (bundle) => {
  const hooks = require(join(hooksDirectory, 'cjs', `eslint-plugin-react-hooks.${bundle}.js`)) as ESLint.Plugin;

  function lint(rule: string, code: string, options?: Record<string, unknown>) {
    return new Linter().verify(code, [{
      files: ['**/*.tsx'],
      languageOptions: { parser },
      plugins: { hooks },
      rules: { [`hooks/${rule}`]: ['error', ...(options ? [options] : [])] },
    }], { filename: 'component.tsx' });
  }

  it('reports impure renders and accepts pure renders', () => {
    const invalid = lint('purity', 'export function Component() { const id = Math.random(); return <div key={id}>Content</div>; }');
    expect(invalid.map(({ ruleId }) => ruleId)).toEqual(['hooks/purity']);
    expect(lint('purity', 'export function Component({id}: {id: string}) { return <div key={id}>Content</div>; }')).toEqual([]);
  });

  it('reports invalid dynamic gating and accepts valid gating', () => {
    const options = { dynamicGating: { source: './gating' } };
    const invalid = lint('gating', 'export function Component() { "use memo if(foo-bar)"; return <div />; }', options);
    expect(invalid.map(({ ruleId }) => ruleId)).toEqual(['hooks/gating']);
    expect(lint('gating', 'export function Component() { "use memo if(enabled)"; return <div />; }', options)).toEqual([]);
  });

  it('rejects unsupported compiler targets and accepts supported targets', () => {
    const code = 'export function Component() { return <div />; }';
    expect(() => lint('config', code, { target: '16' })).toThrow(/Not a valid target/u);
    expect(lint('config', code, { target: '19' })).toEqual([]);
  });
});
