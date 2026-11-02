// SillyTavern and Tavern Helper are reached only through the host-operations
// kernel; see docs/compose/spec/tavern-runtime-host-operations.md.
const message = 'Reach SillyTavern and Tavern Helper through @daoyuan/tavern-runtime/host-operations (Runtime: host-operations/tavern-frame).';

// Host globals, SillyTavern context members and Tavern Helper functions that
// no Daoyuan module names for anything else.
const tavernHostNames = [
  'SillyTavern', 'TavernHelper', 'eventSource', 'eventOn', 'eventMakeFirst', 'eventEmit', 'eventRemoveListener',
  'tavern_events', 'toastr', 'getRequestHeaders', 'saveWorldInfo', 'reloadWorldInfoEditor', 'loadWorldInfo',
  'reloadCurrentChat', 'selectCharacterById', 'saveSettingsDebounced', 'getOneCharacter', 'setExtensionPrompt',
  'extensionPrompts', 'extensionSettings', 'getPresetManager', 'getSelectedPresetName', 'readPresetExtensionField',
  'streamingProcessor', 'SlashCommandParser', 'SlashCommand', 'addCommandObject', 'setCurrentCharLorebooks',
  'getScriptTrees', 'replaceScriptTrees', 'getButtonEvent', 'getTavernHelperVersion', 'getTavernVersion',
  'createChatMessages', 'setChatLorebook', 'rebindCharWorldbooks', 'getGlobalWorldbookNames', 'stopGenerationById',
  'retrieveDisplayedMessage', 'getChatMessages', 'getCurrentMessageId',
];
// Helper function names that the shipped Runtime bridge and Creator's
// TavernHost reuse as method names: banned only when read from a window.
const tavernBridgeNames = [
  'getCurrentCharacterId', 'getCurrentCharacterName', 'getCharWorldbookNames', 'getWorldbookNames',
  'createOrReplaceWorldbook', 'createWorldbook', 'rebindGlobalWorldbooks',
];

// esquery ends a regex at its first `/`, so paths spell it \x2F.
const exactly = (names) => `/^(?:${names.join('|')})$/`;
const HOST = exactly(tavernHostNames);
const BRIDGE = exactly(tavernBridgeNames);
const ANY = exactly([...tavernHostNames, ...tavernBridgeNames, 'getContext']);
const WINDOW = '/^(?:window|globalThis|self|parent|top|frames|\\w+Window)$/';
// A string literal or an expression-free template literal at `path`.
const stringAt = (path, pattern) => `:matches([${path}.value=${pattern}], `
  + `[${path}.type='TemplateLiteral'][${path}.expressions.length=0][${path}.quasis.0.value.cooked=${pattern}])`;
const windowAt = (path) => `:matches([${path}.type='TSAsExpression'], [${path}.name=${WINDOW}], [${path}.property.name=${WINDOW}])`;

export const tavernHostRestrictionsById = {
  // SillyTavern.getContext(), owner.TavernHelper, context.saveWorldInfo
  member: { selector: `MemberExpression[computed=false][property.name=${HOST}]`, message },
  // globalThis['TavernHelper'], context[`saveWorldInfo`]
  computed: { selector: `MemberExpression[computed=true]${stringAt('property', ANY)}`, message },
  // const { SillyTavern, 'getContext': read } = window
  destructure: {
    selector: `ObjectPattern > Property:matches([computed=false][key.name=${exactly([...tavernHostNames, 'getContext'])}], ${stringAt('key', ANY)})`,
    message,
  },
  // Reflect.get(window, 'TavernHelper'), Object.hasOwn(window, `SillyTavern`)
  reflect: {
    selector: 'CallExpression[callee.object.name=/^(?:Reflect|Object)$/]'
      + '[callee.property.name=/^(?:get|has|set|hasOwn|getOwnPropertyDescriptor|defineProperty|deleteProperty)$/]'
      + stringAt('arguments.1', ANY),
    message,
  },
  // 'TavernHelper' in window
  in: { selector: `BinaryExpression[operator='in']${stringAt('left', ANY)}`, message },
  // window.getCharWorldbookNames, (frame as HelperWindow).createOrReplaceWorldbook,
  // const { getCurrentCharacterId } = ownerWindow
  bridgeName: {
    selector: `MemberExpression[computed=false][property.name=${BRIDGE}]${windowAt('object')}, `
      + `VariableDeclarator${windowAt('init')} > ObjectPattern.id > Property[computed=false][key.name=${BRIDGE}]`,
    message,
  },
  // context.getContext; canvas.getContext('2d') passes its context type.
  getContext: {
    selector: "MemberExpression[computed=false][property.name='getContext']:not(CallExpression[arguments.length>0] > MemberExpression.callee)",
    message,
  },
  kernelImport: {
    selector: ':matches(ImportDeclaration, ExportNamedDeclaration, ExportAllDeclaration, ImportExpression)'
      + '[source.value=/(?:^|\\x2F)host-operations\\x2F(?:http|host-window|host-function)(?:\\.[cm]?[jt]s)?$/]',
    message: 'Raw host lookups and Tavern HTTP are kernel-internal; use connectTavernFrame or the host-operations entry.',
  },
};
export const tavernHostRestrictions = Object.values(tavernHostRestrictionsById);

// Tavern script code posts to SillyTavern's own /api; Wiki and Workshop own theirs.
export const tavernApiRestriction = {
  selector: 'Literal[value=/^\\x2Fapi\\x2F/], TemplateLiteral[quasis.0.value.cooked=/^\\x2Fapi\\x2F/]',
  message: 'SillyTavern /api requests belong to the host-operations kernel.',
};

export const cryptoSubtleRestriction = {
  selector: "MemberExpression[property.name='subtle'], MemberExpression[computed=true]"
    + stringAt('property', "'subtle'") + ", ObjectPattern > Property[key.name='subtle']",
  message: 'Use @daoyuan/crypto instead of reaching SubtleCrypto directly.',
};

export const tavernHostGlobals = [...tavernHostNames, ...tavernBridgeNames, 'getContext'].map((name) => ({ name, message }));
