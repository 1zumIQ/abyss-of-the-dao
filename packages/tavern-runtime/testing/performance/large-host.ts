/**
 * Deterministic production-scale SillyTavern host data for the #1308 Save
 * benchmark: large global, preset and character Regex collections
 * (beautification rules with long HTML/CSS replacements), Helper script
 * bundles, a large primary Worldbook and the settings response that carries
 * the global collections. Text mixes CJK, ASCII markup, quotes, backslashes
 * and newlines, so canonical escaping and UTF-8 widths are representative.
 */

/** The generator seed; a run with the same seed and scale sees the same bytes. */
export const LARGE_HOST_SEED = 0x2f_6b_1d_3a;

let seed = LARGE_HOST_SEED;
function random(): number {
  seed ^= seed << 13;
  seed >>>= 0;
  seed ^= seed >>> 17;
  seed ^= seed << 5;
  seed >>>= 0;
  return seed / 0x1_0000_0000;
}

const cjk = '的一是在不了有和人这中大为上个国我以要他时来用们生到作地于出就分对成会可主发年动同工也能下过子说产种面而方后多定行学法所民得经十三之进着等部度家电力里如水化高自二理起小物现实加量都两体制机当使点从业本去把性好应开它合还因由其些然前外天政四日那社义事平形相全表间样与关各重新线内数正心反你明看原又么利比或但质气第向道命此变条只没结解问意建月公无系军很情者最立代想已通并提直题党程展五果料象员革位入常文总次品式活设及管特件长求老头基资边流路级少图山统接知较将组见计别她手角期根论运农指几九区强放决西被干做必战先回则任取据处理府研质';
const markup = [
  '<div class="status">', '</div>', '<span style="color:#c9a">', '</span>', '\n', '\\n', '"', '\\',
  '{{char}}', '{{user}}', '<br>', '  ', '$1', '\t', 'background: linear-gradient(90deg,#111,#222);',
];

/** Mixed text of about `length` UTF-16 units. */
function text(length: number): string {
  const parts: string[] = [];
  let size = 0;
  while (size < length) {
    const roll = random();
    let part: string;
    if (roll < 0.55) {
      const run = 4 + Math.floor(random() * 40);
      part = '';
      for (let index = 0; index < run; index += 1) part += cjk[Math.floor(random() * cjk.length)];
    } else if (roll < 0.85) {
      part = markup[Math.floor(random() * markup.length)]!;
    } else {
      part = `word${Math.floor(random() * 1e6)} `;
    }
    parts.push(part);
    size += part.length;
  }
  return parts.join('').slice(0, length);
}

/** Mostly short rules, some long ones and a few very long beautification bodies. */
function replacementLength(): number {
  const roll = random();
  if (roll < 0.8) return 300 + Math.floor(random() * 1_700);
  if (roll < 0.97) return 5_000 + Math.floor(random() * 35_000);
  return 150_000 + Math.floor(random() * 450_000);
}

function uuid(prefix: number, index: number): string {
  const hex = (prefix * 1_000_000 + index).toString(16).padStart(12, '0');
  return `123e4567-e89b-42d3-a456-${hex}`;
}

/** Observed Regex V1 shape. */
function regex(prefix: number, index: number) {
  return {
    id: uuid(prefix, index),
    scriptName: `美化 ${prefix}-${index} ${text(12).replaceAll(/[\n\t\\"]/gu, ' ')}`,
    enabled: random() < 0.8,
    findRegex: `/<status_${index}>([\\s\\S]*?)<\\/status_${index}>/gu`,
    replaceString: text(replacementLength()),
    trimStrings: [],
    source: { userInput: false, aiOutput: true, slashCommand: false, worldInfo: false, reasoning: false },
    destination: { display: true, prompt: false },
    runOnEdit: true,
    substituteRegex: 0,
    minDepth: null,
    maxDepth: null,
  };
}

/** SillyTavern's stored Regex script shape, as it appears in settings.json. */
function storedRegex(prefix: number, index: number) {
  const observed = regex(prefix, index);
  return {
    id: observed.id,
    scriptName: observed.scriptName,
    disabled: !observed.enabled,
    runOnEdit: true,
    findRegex: observed.findRegex,
    replaceString: observed.replaceString,
    trimStrings: [],
    placement: [2],
    substituteRegex: 0,
    minDepth: null,
    maxDepth: null,
    markdownOnly: true,
    promptOnly: false,
  };
}

function worldbookEntry(uid: number) {
  const length = random() < 0.98 ? 200 + Math.floor(random() * 2_800) : 20_000 + Math.floor(random() * 60_000);
  return {
    uid,
    name: `条目 ${uid}`,
    enabled: random() < 0.9,
    strategy: {
      type: random() < 0.3 ? 'constant' : 'selective',
      keys: [`关键词${uid}`, `别名${uid}`],
      keysSecondary: { logic: 'and_any', keys: [] },
      scanDepth: 'same_as_global',
    },
    position: { type: 'at_depth', role: 'system', depth: 4, order: 100 + (uid % 50) },
    content: text(length),
    probability: 100,
    recursion: { preventIncoming: false, preventOutgoing: false, delayUntil: null },
    effect: { sticky: null, cooldown: null, delay: null },
    group: '',
    groupOverride: false,
    groupWeight: 100,
    useGroupScoring: 'same_as_global',
    outletName: '',
    matchWholeWords: null,
    caseSensitive: null,
    automationId: '',
    matchPersonaDescription: false,
    matchCharacterDescription: false,
    matchCharacterPersonality: false,
    matchCharacterDepthPrompt: false,
    matchScenario: false,
    matchCreatorNotes: false,
    triggers: [],
    ignoreBudget: false,
    extra: {},
  };
}

function script(prefix: number, index: number, length: number) {
  return {
    type: 'script',
    enabled: random() < 0.7,
    name: `脚本 ${prefix}-${index}`,
    id: uuid(prefix + 50, index),
    content: `/* bundle ${index} */\n${text(length)}`,
    info: text(200),
    button: { enabled: true, buttons: [{ name: `按钮${index}`, visible: true }] },
    data: { layout: { columns: (index % 3) + 1 } },
  };
}

export type LargeHostScale = Readonly<{
  globalRegexes: number;
  presetRegexes: number;
  characterRegexes: number;
  worldbookEntries: number;
  characterScripts: number;
  globalScripts: number;
  presets: number;
  characterBindings: number;
}>;

/**
 * `production` matches the largest observed user hosts. `small` is a quick
 * check that the harness still runs; its numbers say nothing about #1308.
 */
export const LARGE_HOST_SCALES = {
  production: {
    globalRegexes: 1_500,
    presetRegexes: 200,
    characterRegexes: 150,
    worldbookEntries: 6_000,
    characterScripts: 12,
    globalScripts: 30,
    presets: 30,
    characterBindings: 300,
  },
  small: {
    globalRegexes: 150,
    presetRegexes: 20,
    characterRegexes: 15,
    worldbookEntries: 600,
    characterScripts: 3,
    globalScripts: 3,
    presets: 3,
    characterBindings: 30,
  },
} as const satisfies Record<string, LargeHostScale>;

export type LargeHostScaleName = keyof typeof LARGE_HOST_SCALES;

export function isLargeHostScaleName(value: string): value is LargeHostScaleName {
  return Object.hasOwn(LARGE_HOST_SCALES, value);
}

/** The character's own data and the external Regexes a capture reads. */
export function largeHost(scale: LargeHostScale) {
  seed = LARGE_HOST_SEED;
  const globalRegexes = Array.from({ length: scale.globalRegexes }, (_, index) => regex(1, index));
  const presetRegexes = Array.from({ length: scale.presetRegexes }, (_, index) => regex(2, index));
  const characterRegexes = Array.from({ length: scale.characterRegexes }, (_, index) => regex(3, index));
  const worldbookEntries = Array.from({ length: scale.worldbookEntries }, (_, uid) => worldbookEntry(uid));
  const characterScripts = Array.from({ length: scale.characterScripts }, (_, index) => (
    script(4, index, 20_000 + Math.floor(random() * 580_000))
  ));
  return { globalRegexes, presetRegexes, characterRegexes, worldbookEntries, characterScripts };
}

/**
 * The `/api/settings/get` response body: settings.json (pretty-printed, as
 * SillyTavern writes it) holding the global Regex and Helper script
 * collections and the character Worldbook bindings, plus the preset list.
 */
export function largeSettingsResponse(scale: LargeHostScale): string {
  // Same seed as `largeHost`: settings.json stores the same global Regexes.
  seed = LARGE_HOST_SEED;
  const globalRegexes = Array.from({ length: scale.globalRegexes }, (_, index) => storedRegex(1, index));
  const globalScripts = Array.from({ length: scale.globalScripts }, (_, index) => (
    script(9, index, 50_000 + (index % 7) * 250_000)
  ));
  const charLore = Array.from({ length: scale.characterBindings }, (_, index) => ({
    name: `character-${index}`,
    extraBooks: [`书 ${index}`, `书 ${index + 1}`],
  }));
  const settings = {
    firstRun: false,
    currentVersion: '1.13.0',
    username: 'User',
    active_character: 'character-0.png',
    power_user: { theme: 'Default', custom_css: text(20_000), instruct: { enabled: false } },
    world_info_settings: { world_info: { globalSelect: ['全局书 1', '全局书 2'], charLore }, world_info_depth: 2 },
    extension_settings: {
      regex: globalRegexes,
      tavern_helper: { script: { enabled: { global: true, presets: [], characters: [] }, scripts: globalScripts } },
      quickReplyV2: { config: { setList: [] } },
      memory: {},
      note: {},
    },
  };
  const presets = Array.from({ length: scale.presets }, () => (
    JSON.stringify({ prompts: [{ content: text(150_000) }] }, null, 4)
  ));
  return JSON.stringify({
    settings: JSON.stringify(settings, null, 4),
    koboldai_settings: [],
    koboldai_setting_names: [],
    world_names: Array.from({ length: scale.characterBindings + 100 }, (_, index) => `书 ${index}`),
    novelai_settings: [],
    novelai_setting_names: [],
    openai_settings: presets,
    openai_setting_names: presets.map((_, index) => `preset ${index}`),
    textgenerationwebui_presets: [],
    textgenerationwebui_preset_names: [],
    themes: [],
    movingUIPresets: [],
    quickReplyPresets: [],
    instruct: [],
    context: [],
    sysprompt: [],
    reasoning: [],
    enable_extensions: true,
  });
}
