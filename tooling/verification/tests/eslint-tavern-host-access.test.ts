import { ESLint, type Linter, RuleTester } from 'eslint';
import { builtinRules } from 'eslint/use-at-your-own-risk';
import vue from 'eslint-plugin-vue';
import tseslint from 'typescript-eslint';
import { describe, expect, it } from 'vitest';

import {
  cryptoSubtleRestriction,
  type GlobalRestriction,
  type SyntaxRestriction,
  tavernApiRestriction,
  tavernHostGlobals,
  tavernHostRestrictions,
  tavernHostRestrictionsById,
} from '../host-access/restrictions.mjs';

RuleTester.describe = describe;
RuleTester.it = it;
RuleTester.itOnly = it.only;

const ruleTester = new RuleTester({
  languageOptions: { parser: tseslint.parser, sourceType: 'module' },
});
const noRestrictedSyntax = builtinRules.get('no-restricted-syntax')!;
const noRestrictedGlobals = builtinRules.get('no-restricted-globals')!;

// Host-shaped names that Daoyuan's own objects legitimately use.
const falsePositiveGuards = [
  "bridge.getCharWorldbookNames('current');",
  'host.createOrReplaceWorldbook(name, entries, options, null);',
  "const { getCurrentCharacterId } = host;",
  "canvas.getContext('2d');",
  'Reflect.get(window, KEY);',
  'fetch(`${origin}/api/v1/x`);',
  "fetch('/workshop/api/registry');",
  'window.parent.postMessage(message, origin);',
  'type T = { eventOn(): void };',
  'interface Host { getContext(): unknown; SillyTavern: unknown }',
  'frame.reloadChat();',
  "import { connectTavernFrame } from '../host-operations/tavern-frame';",
  'source[`${name}Changed`];',
];

const cases: Readonly<Record<string, Readonly<{ restriction: SyntaxRestriction; valid: string[]; invalid: string[] }>>> = {
  member: {
    restriction: tavernHostRestrictionsById.member,
    valid: ['frame.window.document;'],
    invalid: [
      'window.SillyTavern;',
      'owner.TavernHelper;',
      'context.saveWorldInfo(name, data);',
      'context.eventSource.on(event, listener);',
      'window.toastr?.error(text);',
    ],
  },
  computed: {
    restriction: tavernHostRestrictionsById.computed,
    valid: ['record[key];', "record['saveWorld'];"],
    invalid: [
      "globalThis['TavernHelper'];",
      "window['SillyTavern'];",
      'context[`saveWorldInfo`](name, data);',
      "frame['getCharWorldbookNames']('current');",
      "context['getContext'];",
    ],
  },
  destructure: {
    restriction: tavernHostRestrictionsById.destructure,
    valid: ['const { characters, chat } = context;'],
    invalid: [
      'const { SillyTavern } = window;',
      'const { saveWorldInfo: save } = context;',
      "const { 'getContext': read } = host;",
      'const { [`SillyTavern`]: x } = window;',
      'function install({ eventOn }: HelperWindow) { return eventOn; }',
    ],
  },
  reflect: {
    restriction: tavernHostRestrictionsById.reflect,
    valid: ["Reflect.get(target, 'value');", "Object.hasOwn(options, 'signal');"],
    invalid: [
      "Reflect.get(window, 'TavernHelper');",
      'Reflect.get(globalThis, `SillyTavern`);',
      "Object.hasOwn(frame, 'getCharWorldbookNames');",
      "Object.getOwnPropertyDescriptor(window, 'eventOn');",
    ],
  },
  in: {
    restriction: tavernHostRestrictionsById.in,
    valid: ["'signal' in options;"],
    invalid: ["'TavernHelper' in window;", '`getContext` in host;'],
  },
  bridgeName: {
    restriction: tavernHostRestrictionsById.bridgeName,
    valid: ['host.getWorldbookNames();', 'const { createWorldbook } = bridge;'],
    invalid: [
      'window.getCharWorldbookNames();',
      'globalThis.getCurrentCharacterId();',
      'window.parent.getCurrentCharacterName();',
      'ownerWindow.createOrReplaceWorldbook(name, entries);',
      '(frame as HelperWindow).rebindGlobalWorldbooks([]);',
      'const { getWorldbookNames } = frameWindow;',
    ],
  },
  getContext: {
    restriction: tavernHostRestrictionsById.getContext,
    valid: ["canvas.getContext('2d', { alpha: false });"],
    invalid: ['host.getContext();', 'const read = SillyTavern.getContext;', 'window.SillyTavern?.getContext?.();'],
  },
  kernelImport: {
    restriction: tavernHostRestrictionsById.kernelImport,
    valid: ["import { createTavernScope } from '../host-operations/scope';", "import { post } from './http';"],
    invalid: [
      "import { postTavernJson } from '../host-operations/http';",
      "import { findTavernHelper } from '../host-operations/host-window.ts';",
      "export { requireFunction } from './host-operations/host-function';",
      "export * from '../host-operations/http';",
      "await import('../host-operations/host-window');",
    ],
  },
  api: {
    restriction: tavernApiRestriction,
    valid: ["fetch('api/settings');", "new URL('/workshop/api/registry', origin);"],
    invalid: ["postTavernJson(frame, context, '/api/settings/get', {});", 'fetch(`/api/worldinfo/${action}`);'],
  },
  subtle: {
    restriction: cryptoSubtleRestriction,
    valid: ['const subtleCss = theme.subtleText;'],
    invalid: ['crypto.subtle.digest(algorithm, data);', "crypto['subtle'];", 'crypto[`subtle`];', 'const { subtle } = crypto;'],
  },
};

for (const [id, { restriction, valid, invalid }] of Object.entries(cases)) {
  const options = [restriction];
  ruleTester.run(`no-restricted-syntax (${id})`, noRestrictedSyntax, {
    valid: valid.map((code) => ({ code, options })),
    invalid: invalid.map((code) => ({ code, options, errors: [{ message: restriction.message }] })),
  });
}

// Character Creator's .vue files reach the same selectors through vue-eslint-parser.
const vueParser = vue.configs['flat/base']
  .find((config) => config.languageOptions?.parser)!.languageOptions!.parser as Linter.Parser;

// A selector set reports when any selector matches, so one run guards every restriction.
const allRestrictions = [cryptoSubtleRestriction, ...tavernHostRestrictions, tavernApiRestriction];

ruleTester.run('no-restricted-syntax (Tavern host restrictions)', noRestrictedSyntax, {
  valid: falsePositiveGuards.map((code) => ({ code, options: allRestrictions })),
  invalid: [{
    code: '<script setup lang="ts">\nconst context = window.SillyTavern.getContext();\n</script>\n',
    filename: 'CharacterCreatorApp.vue',
    languageOptions: {
      parser: vueParser,
      parserOptions: { parser: tseslint.parser },
    },
    options: [...tavernHostRestrictions],
    errors: [{ message: tavernHostRestrictionsById.member.message }, { message: tavernHostRestrictionsById.getContext.message }],
  }],
});

ruleTester.run('no-restricted-globals (Tavern host globals)', noRestrictedGlobals, {
  valid: [
    "function subscribe(eventOn: (name: string) => void) { eventOn('x'); }",
    'const toastr = createToaster(); toastr.error("x");',
    'type T = { eventOn(): void; toastr: unknown };',
  ].map((code) => ({ code, options: [...tavernHostGlobals] })),
  invalid: [
    { code: "eventOn('x', listener);", errors: 1 },
    { code: "toastr.error('x');", errors: 1 },
    { code: 'const context = SillyTavern.getContext();', errors: 1 },
    { code: "getCharWorldbookNames('current');", errors: 1 },
  ].map((testCase) => ({ ...testCase, options: [...tavernHostGlobals] })),
});

describe('Tavern host access lint scope', () => {
  const eslint = new ESLint({ cwd: process.cwd() });
  // Disabled or absent rules have no options.
  const optionsOf = <T>(setting: Linter.RuleEntry | readonly unknown[] | undefined): T[] => (
    Array.isArray(setting) && setting[0] !== 0 && setting[0] !== 'off' ? setting.slice(1) as T[] : []);
  const subtle = [cryptoSubtleRestriction.selector];
  const host = [...subtle, ...tavernHostRestrictions.map(({ selector }) => selector)];
  const tavernScript = [...host, tavernApiRestriction.selector];

  it.each([
    ['packages/terms-widget/src/adapters/silly-tavern/tavern-event-bridge.ts', tavernScript, true],
    ['packages/tavern-runtime/src/entrypoint/owner-bridge.ts', tavernScript, true],
    ['packages/character-creator/src/ui/CharacterCreatorApp.vue', tavernScript, true],
    ['packages/applause/src/widget/runtime/index.ts', tavernScript, true],
    ['apps/scripts/src/entrypoints/workshop-bootstrap.ts', tavernScript, true],
    ['apps/scripts/src/app/scripts/page.tsx', host, true],
    ['apps/wiki/src/proxy.ts', host, true],
    ['packages/applause/src/client/client-store.ts', host, true],
    ['packages/tavern-runtime/src/host-operations/http.ts', subtle, false],
    ['packages/tavern-runtime/src/entrypoint/owner-bridge.test.ts', subtle, false],
    ['packages/tavern-runtime/src/entrypoint/__fixtures__/tavern-helper-host.ts', subtle, false],
    ['tooling/verification/module-boundaries/rules.ts', subtle, false],
    ['apps/scripts/e2e/character-creator/fixture.ts', subtle, false],
    ['packages/assets/testing/memory-blob-platform.ts', subtle, false],
    ['apps/workshop/src/app/workshop/api/registry/_lib/__tests__/registry-fixture.ts', subtle, false],
    ['apps/workshop/tooling/testing/browser-fixtures/cloudflare-preview/preview-worker.spec.ts', subtle, false],
    ['apps/scripts/src/vue-shim.d.ts', [], false],
    ['packages/crypto/src/ed25519.ts', [], false],
  ] as const)('%s', async (filePath, selectors, restrictsGlobals) => {
    const config = await eslint.calculateConfigForFile(filePath);
    expect(optionsOf<SyntaxRestriction>(config?.rules?.['no-restricted-syntax']).map(({ selector }) => selector))
      .toEqual(selectors);
    expect(optionsOf<GlobalRestriction>(config?.rules?.['no-restricted-globals']))
      .toEqual(restrictsGlobals ? tavernHostGlobals : []);
  }, 60_000);
});
