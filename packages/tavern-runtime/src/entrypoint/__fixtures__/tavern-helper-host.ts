import { runInNewContext } from 'node:vm';
import { vi } from 'vitest';
import * as z from 'zod';
import { compareUtf16CodeUnits } from '@daoyuan/schema/text';

/**
 * A SillyTavern page running Tavern Helper, reduced to the character-script
 * contracts read from the sources at JS-Slash-Runner cee1fb45 and the local
 * SillyTavern checkout. It grants nothing the host lacks:
 *
 * - Helper parses a character's `data.extensions.tavern_helper` with its own
 *   schemas when the character loads (`src/store/settings/character.ts`,
 *   `src/type/scripts.ts`, `src/type/settings.ts`); an unreadable item empties
 *   the collection.
 * - `replaceScriptTrees` parses and sets the store synchronously and returns
 *   nothing to await (`src/function/script.ts`). Helper's deep watcher then
 *   saves later through `writeExtensionField`, which skips an equal value,
 *   sets the value on SillyTavern's loaded card, posts that card's extensions
 *   as JSON to `/api/characters/edit` and only logs a failure
 *   (`src/util/tavern.ts`). The loaded card keeps values JSON cannot hold
 *   (undefined, non-finite numbers) that the stored card drops or nulls.
 *   Before 4.11.0 the save names the file `<name>.png`, not the card's
 *   avatar, so a card stored under another file name never receives it.
 * - Script variable and button APIs rewrite a running script's store object
 *   (`src/function/variables.ts`, `src/function/script.ts`).
 * - Helper runs enabled scripts only while the character is listed in
 *   `script.enabled.characters`, ordered by ID (`src/store/scripts.ts`,
 *   `src/store/iframe_runtimes/script.ts`). Releases before 4.11.0 list its
 *   display name (4.9.3); later ones its avatar, reading a list stored by name
 *   as avatars without saving it back (`src/store/settings/global.ts`).
 *   Those earlier releases also keep the previous card's store when the user
 *   switches between cards sharing a display name
 *   (`src/store/settings/character.ts`).
 * - Loading a character rewrites a script ID that collides with a global or
 *   preset script (`src/panel/script/use_resolve_id_conflict.ts`).
 * - `/api/characters/merge-attributes` deep-merges objects and replaces
 *   arrays; `getOneCharacter` reloads one card without events
 *   (SillyTavern `src/endpoints/characters.js`, `src/util.js`,
 *   `public/script.js`).
 * - The owner bridge is bound to a Helper script iframe, while the controller
 *   runs in the SillyTavern page: the iframe's `structuredClone` returns
 *   objects of the iframe realm.
 */
let generatedScriptIds = 0;
const generatedScriptId = () => `00000000-0000-4000-8000-${String(++generatedScriptIds).padStart(12, '0')}`;

const HelperScriptButton = z.object({ name: z.coerce.string(), visible: z.boolean() });
const HelperScriptExportWith = z.object({
  data: z.boolean().prefault(true).catch(true),
  button: z.boolean().prefault(true).catch(true),
}).prefault({});
const HelperScript = z.object({
  type: z.literal('script').default('script'),
  enabled: z.boolean().default(false),
  name: z.coerce.string().default(''),
  id: z.coerce.string().default(generatedScriptId),
  content: z.coerce.string().default(''),
  info: z.coerce.string().default(''),
  button: z.object({
    enabled: z.boolean().default(true),
    buttons: z.array(HelperScriptButton).default([]),
  }).prefault({}),
  data: z.record(z.string(), z.any()).default({}).catch({}),
  export_with: HelperScriptExportWith,
});
const HelperScriptFolder = z.object({
  type: z.literal('folder').default('folder'),
  enabled: z.boolean().default(false),
  name: z.coerce.string().default(''),
  id: z.coerce.string().default(generatedScriptId),
  icon: z.string().default('fa-solid fa-folder'),
  color: z.string().default('#e18a24'),
  scripts: z.array(HelperScript).default([]),
});
const HelperScriptTree = z.discriminatedUnion('type', [HelperScript, HelperScriptFolder]);
const HelperCharacterSettings = z.object({
  scripts: z.array(HelperScriptTree).default([]).catch([]),
  variables: z.record(z.string(), z.any()).default({}).catch({}),
}).prefault({});

type HelperScriptTree = z.infer<typeof HelperScriptTree>;
type HelperCharacterSettings = z.infer<typeof HelperCharacterSettings>;
type CharacterCard = {
  name: string;
  avatar: string;
  data: { extensions: Record<string, unknown>; description?: string };
};

function clone<Value>(value: Value): Value {
  return structuredClone(value);
}

/** A value as SillyTavern's server stores and returns it: JSON. */
function persisted<Value>(value: Value): Value {
  return JSON.parse(JSON.stringify(value)) as Value;
}

function loadedCharacter(card: CharacterCard) {
  return { ...clone(card), json_data: JSON.stringify({ data: card.data }) };
}

const scriptRealm = runInNewContext('({ Object, Array })') as Readonly<{ Object: ObjectConstructor; Array: ArrayConstructor }>;
/** `structuredClone` of a script iframe: the copy's objects and arrays belong to that realm. */
function cloneIntoScriptRealm<Value>(value: Value): Value {
  if (Array.isArray(value)) {
    const copy = new scriptRealm.Array();
    for (const item of value) copy.push(cloneIntoScriptRealm(item));
    return copy as Value;
  }
  if (typeof value !== 'object' || value === null) return value;
  const copy = new scriptRealm.Object() as Record<string, unknown>;
  for (const [key, item] of Object.entries(value)) copy[key] = cloneIntoScriptRealm(item);
  return copy as Value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** SillyTavern's `deepMerge` (`src/util.js`): objects merge, arrays are replaced. */
function sillyTavernDeepMerge(target: unknown, source: unknown): unknown {
  const output: Record<string, unknown> = Object.assign({}, target);
  if (isRecord(target) && isRecord(source)) {
    for (const key of Object.keys(source)) {
      output[key] = isRecord(source[key]) && key in target
        ? sillyTavernDeepMerge(target[key], source[key])
        : source[key];
    }
  }
  return output;
}

function sameJson(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

/** Lodash `isEqual` for JSON values: key order is irrelevant. */
function sameValue(left: unknown, right: unknown): boolean {
  if (Array.isArray(left) || Array.isArray(right)) {
    return Array.isArray(left) && Array.isArray(right) && left.length === right.length
      && left.every((value, index) => sameValue(value, right[index]));
  }
  if (isRecord(left) && isRecord(right)) {
    const keys = Object.keys(left);
    return keys.length === Object.keys(right).length
      && keys.every((key) => Object.hasOwn(right, key) && sameValue(left[key], right[key]));
  }
  return Object.is(left, right);
}

function readSettings(card: CharacterCard): HelperCharacterSettings {
  const raw = card.data.extensions.tavern_helper;
  const parsed = HelperCharacterSettings.safeParse(
    raw === undefined ? {} : Array.isArray(raw) ? Object.fromEntries(raw) : raw,
  );
  return parsed.success ? parsed.data : HelperCharacterSettings.parse({});
}

export type TavernHelperHostFixtureOptions = Readonly<{
  avatar?: string;
  /** The stored `tavern_helper` extension field, exactly as persisted. */
  tavernHelper?: unknown;
  globalScripts?: readonly unknown[];
  presetScripts?: readonly unknown[];
  /** `getTavernHelperVersion()`; it decides how the master switch names a character. */
  helperVersion?: string;
  /** Whether the character is in Helper's character master-switch list. */
  characterScriptsEnabled?: boolean;
  /** The stored master-switch list, exactly as persisted; overrides `characterScriptsEnabled`. */
  enabledCharacters?: readonly string[];
  /** Further loaded cards, without scripts, after the current one. */
  otherCharacters?: readonly Readonly<{ name: string; avatar: string }>[];
}>;

export function createTavernHelperHostFixture(options: TavernHelperHostFixtureOptions = {}) {
  const avatar = options.avatar ?? 'character-avatar.png';
  const initialCard: CharacterCard = {
    name: 'Character',
    avatar,
    data: {
      extensions: {
        world: '',
        ...(options.tavernHelper === undefined ? {} : { tavern_helper: clone(options.tavernHelper) }),
      },
    },
  };
  const otherCards = (options.otherCharacters ?? []).map(({ name, avatar: other }): CharacterCard => (
    { name, avatar: other, data: { extensions: { world: '' } } }
  ));
  /** The character files on the SillyTavern server. */
  const stored = new Map<string, CharacterCard>(
    [initialCard, ...otherCards].map((card) => [card.avatar, persisted(card)]),
  );
  /** SillyTavern's loaded `characters` list and current index. */
  const characters = [initialCard, ...otherCards].map(loadedCharacter);
  const characterId = 0;
  // SillyTavern's character form, editing the current card: the hidden card
  // JSON, the edited card's avatar and one visible field.
  const form = document.createElement('form');
  form.id = 'form_create';
  form.setAttribute('actiontype', 'editcharacter');
  const field = Object.assign(document.createElement('input'), {
    id: 'character_json_data', name: 'json_data', type: 'hidden', value: characters[characterId]!.json_data,
  });
  const avatarField = Object.assign(document.createElement('input'), {
    id: 'avatar_url_pole', name: 'avatar_url', type: 'hidden', value: avatar,
  });
  const description = Object.assign(document.createElement('textarea'), {
    id: 'description_textarea', name: 'description',
  });
  form.append(field, avatarField, description);
  document.body.replaceChildren(form);
  const editor = {
    form,
    field,
    description,
    /**
     * SillyTavern's native character save (`/api/characters/edit`,
     * `charaFormatData`): the posted hidden card JSON is the base of the whole
     * stored card, an empty one an empty card, and the visible fields replace
     * theirs. The page then reloads the card, not the form.
     */
    nativeSave: () => {
      const target = avatarField.value;
      const base: unknown = field.value === '' ? {} : JSON.parse(field.value);
      const card = isRecord(base) ? base : {};
      const data = isRecord(card.data) ? card.data : {};
      stored.set(target, persisted({
        ...card,
        name: stored.get(target)!.name,
        avatar: target,
        data: { ...data, description: description.value },
      }) as CharacterCard);
      const index = characters.findIndex((loaded) => loaded.avatar === target);
      characters[index] = loadedCharacter(stored.get(target)!);
    },
  };
  const helperVersion = options.helperVersion ?? '4.11.3';
  const [major = 0, minor = 0] = helperVersion.split('.').map(Number);
  const keyedByAvatar = major > 4 || (major === 4 && minor >= 11);
  const switchKey = (card: CharacterCard) => (keyedByAvatar ? card.avatar : card.name);
  const storedSwitch = [...(options.enabledCharacters
    ?? (options.characterScriptsEnabled === false ? [] : [switchKey(initialCard)]))];
  const extensionSettings: Record<string, unknown> = {
    tavern_helper: {
      script: { enabled: { global: true, presets: [], characters: clone(storedSwitch) } },
    },
  };
  /** Helper's in-memory master-switch list. */
  let enabledCharacters = keyedByAvatar && storedSwitch.length > 0 && !storedSwitch[0]!.endsWith('.png')
    ? storedSwitch.map((item) => (item.endsWith('.png') ? item : `${item}.png`))
    : storedSwitch;
  const globalTrees = (options.globalScripts ?? []).map((tree) => HelperScriptTree.parse(tree));
  const presetTrees = (options.presetScripts ?? []).map((tree) => HelperScriptTree.parse(tree));
  let settings = readSettings(characters[characterId]!);
  const pendingSaves = new Set<Promise<void>>();
  const merges: unknown[] = [];

  let releaseHeldSaves: (() => void) | null = null;
  let heldSaves: Promise<void> | null = null;
  const awaitingHeldSave: (() => void)[] = [];
  const server = {
    beforeEdit: null as (() => Promise<void>) | null,
    failEdit: false,
    /** Set to make the next merge respond 500, or answer 200 without storing. */
    nextMerge: 'store' as 'store' | 'http-error' | 'ignore',
    /** Runs after a merge is stored, before its response returns. */
    afterMerge: null as (() => void) | null,
    read: (characterAvatar = avatar) => clone(stored.get(characterAvatar)!),
    /**
     * Another client's edit of the current card's `tavern_helper` field, stored
     * exactly as given and reloaded into SillyTavern's card. Helper's store,
     * which holds the parsed settings, does not change.
     */
    replaceHelperField: (value: unknown) => {
      const card = characters[characterId]!;
      card.data.extensions.tavern_helper = clone(value);
      card.json_data = JSON.stringify({ data: card.data });
      const previous = stored.get(card.avatar)!;
      stored.set(card.avatar, persisted({
        ...previous,
        data: { ...previous.data, extensions: { ...previous.data.extensions, tavern_helper: value } },
      }));
    },
  };

  /** Helper's deep settings watcher: a save scheduled after the current task. */
  function scheduleHelperSave(): void {
    const save = (async () => {
      await Promise.resolve();
      const value = clone(settings);
      const card = characters[characterId]!;
      if (sameValue(card.data.extensions.tavern_helper, value)) return;
      card.data.extensions.tavern_helper = value;
      card.json_data = JSON.stringify({ data: card.data });
      editor.field.value = card.json_data;
      const body = new FormData();
      body.set('avatar_url', keyedByAvatar ? card.avatar : `${card.name}.png`);
      body.set('extensions', JSON.stringify(card.data.extensions));
      // A save held here has already serialized the loaded card but is not yet observable.
      if (heldSaves !== null) {
        for (const resolve of awaitingHeldSave.splice(0)) resolve();
        await heldSaves;
      }
      await window.fetch('/api/characters/edit', { method: 'POST', body });
    })();
    pendingSaves.add(save);
    void save.finally(() => pendingSaves.delete(save));
  }

  function characterStore(): HelperScriptTree[] {
    return settings.scripts;
  }

  function findRunningScript(id: string) {
    for (const tree of characterStore()) {
      if (tree.type === 'script' && tree.id === id) return tree;
      if (tree.type === 'folder') {
        const nested = tree.scripts.find((script) => script.id === id);
        if (nested !== undefined) return nested;
      }
    }
    return undefined;
  }

  function scopeTrees(type: unknown): HelperScriptTree[] {
    if (type === 'character') return characterStore();
    if (type === 'global') return globalTrees;
    if (type === 'preset') return presetTrees;
    throw new TypeError('Unknown script scope');
  }

  const getOneCharacter = vi.fn(async (characterAvatar: string) => {
    const index = characters.findIndex((card) => card.avatar === characterAvatar);
    characters[index] = loadedCharacter(stored.get(characterAvatar)!);
  });

  const context = {
    get characterId() { return characterId; },
    characters,
    extensionSettings,
    getRequestHeaders: () => ({}),
    getOneCharacter,
    selectCharacterById: vi.fn(async () => undefined),
    reloadCurrentChat: vi.fn(async () => undefined),
    saveSettingsDebounced: vi.fn(),
    getPresetManager: () => null,
  };

  const fetch = vi.fn(async (pathname: string, request: RequestInit) => {
    if (pathname === '/api/characters/edit' && request.body instanceof FormData) {
      if (server.beforeEdit) await server.beforeEdit();
      if (server.failEdit) return { ok: false, status: 500 };
      const file = z.string().parse(request.body.get('avatar_url'));
      const previous = stored.get(file);
      const extensions = JSON.parse(z.string().parse(request.body.get('extensions'))) as CharacterCard['data']['extensions'];
      stored.set(file, {
        ...(previous ?? { name: characters[characterId]!.name, avatar: file }),
        data: { ...previous?.data, extensions },
      });
      return { ok: true, status: 200 };
    }
    if (typeof request.body !== 'string') throw new TypeError('SillyTavern requests carry JSON text');
    const body = JSON.parse(request.body) as Record<string, unknown>;
    if (pathname === '/api/characters/get') {
      const card = stored.get(String(body.avatar_url));
      return card === undefined
        ? { ok: false, status: 404 }
        : { ok: true, status: 200, json: async () => persisted(card) };
    }
    if (pathname === '/api/characters/merge-attributes') {
      merges.push(clone(body));
      const outcome = server.nextMerge;
      server.nextMerge = 'store';
      if (outcome === 'http-error') return { ok: false, status: 500 };
      if (outcome === 'store') {
        const card = stored.get(String(body.avatar))!;
        stored.set(String(body.avatar), sillyTavernDeepMerge(card, body) as CharacterCard);
      }
      server.afterMerge?.();
      return { ok: true, status: 200 };
    }
    throw new TypeError(`Unexpected SillyTavern request ${pathname}`);
  });

  const window = {
    document,
    fetch,
    SillyTavern: { getContext: () => context },
    getTavernHelperVersion: () => helperVersion,
    getScriptTrees: (option: Readonly<{ type: unknown }>) => clone(scopeTrees(option.type)),
    replaceScriptTrees: (trees: readonly unknown[], option: Readonly<{ type: unknown }>) => {
      const parsed = trees.map((tree) => HelperScriptTree.parse(tree));
      if (option.type !== 'character') throw new TypeError('Fixture writes only character scripts');
      settings = { ...settings, scripts: parsed };
      scheduleHelperSave();
    },
    // Unrelated owner capabilities the bridge requires to construct.
    eventOn: vi.fn(),
    eventRemoveListener: vi.fn(),
    getCurrentCharacterId: () => avatar,
    getCurrentCharacterName: () => 'Character',
    getCharWorldbookNames: () => ({ primary: null, additional: [] }),
    setCurrentCharLorebooks: vi.fn(),
    createOrReplaceWorldbook: vi.fn(),
    structuredClone: cloneIntoScriptRealm,
  } as unknown as Window;

  const helper = {
    /** Helper's in-memory character collection. */
    characterTrees: () => clone(characterStore()),
    /** IDs and code of the character scripts Helper is running, by ID. */
    runningScripts: () => {
      if (!enabledCharacters.includes(switchKey(characters[characterId]!))) return [];
      return characterStore()
        .filter((tree) => tree.enabled)
        .flatMap((tree) => tree.type === 'script' ? [tree] : tree.scripts.filter((script) => script.enabled))
        .map(({ id, content }) => ({ id, content }))
        .sort((left, right) => compareUtf16CodeUnits(left.id, right.id));
    },
    /** A running script's own variable API: `replaceVariables(..., { type: 'script' })`. */
    replaceScriptData: (id: string, data: Record<string, unknown>) => {
      const script = findRunningScript(id);
      if (script === undefined) return;
      script.data = data;
      scheduleHelperSave();
    },
    /** A running script's `replaceScriptButtons`. */
    replaceScriptButtons: (id: string, buttons: readonly { name: string; visible: boolean }[]) => {
      const script = findRunningScript(id);
      if (script === undefined || sameJson(script.button.buttons, buttons)) return;
      script.button.buttons = clone([...buttons]);
      scheduleHelperSave();
    },
    /** `replaceVariables(..., { type: 'character' })`, kept next to the scripts. */
    replaceCharacterVariables: (variables: Record<string, unknown>) => {
      settings = { ...settings, variables: clone(variables) };
      scheduleHelperSave();
    },
    /** The user toggling a script in Helper's panel. */
    setEnabled: (id: string, enabled: boolean) => {
      const script = findRunningScript(id);
      if (script === undefined) return;
      script.enabled = enabled;
      scheduleHelperSave();
    },
    /** The user saving a script in Helper's editor. */
    editScript: (id: string, changes: Readonly<Record<string, unknown>>) => {
      const script = findRunningScript(id);
      if (script === undefined) return;
      Object.assign(script, clone(changes));
      scheduleHelperSave();
    },
    /**
     * Returning to this character: Helper reloads its settings from the loaded
     * card and rewrites IDs that collide with global or preset scripts.
     */
    reloadCharacter: () => {
      settings = readSettings(characters[characterId]!);
      const others = new Set([...globalTrees, ...presetTrees].flatMap((tree) => (
        tree.type === 'script' ? [tree.id] : [tree.id, ...tree.scripts.map(({ id }) => id)]
      )));
      let changed = false;
      for (const tree of settings.scripts) {
        for (const item of tree.type === 'script' ? [tree] : [tree, ...tree.scripts]) {
          if (others.has(item.id)) {
            item.id = generatedScriptId();
            changed = true;
          }
        }
      }
      if (changed) scheduleHelperSave();
    },
    /** The user importing a global script, which Helper keeps as given. */
    addGlobalScript: (tree: unknown) => {
      globalTrees.push(HelperScriptTree.parse(tree));
    },
    /** The user answering Helper's prompt or toggling the switch; its watcher saves the list. */
    setCharacterScriptsEnabled: (enabled: boolean) => {
      const key = switchKey(characters[characterId]!);
      enabledCharacters = enabledCharacters.filter((item) => item !== key);
      if (enabled) enabledCharacters.push(key);
      (extensionSettings.tavern_helper as {
        script: { enabled: { characters: string[] } };
      }).script.enabled.characters = clone(enabledCharacters);
    },
    /** Keeps Helper's saves in flight until the returned function runs. */
    holdSaves: () => {
      heldSaves = new Promise<void>((resolve) => {
        releaseHeldSaves = resolve;
      });
      return () => {
        heldSaves = null;
        releaseHeldSaves?.();
      };
    },
    /**
     * Resolves once the next save Helper starts has updated the loaded card and
     * waits on `holdSaves`, so the loaded card leads the stored one.
     */
    nextHeldSave: () => new Promise<void>((resolve) => { awaitingHeldSave.push(resolve); }),
    /** Waits for every save Helper scheduled to settle. */
    settle: async () => {
      while (pendingSaves.size > 0) await Promise.all([...pendingSaves]);
    },
  };

  return {
    avatar,
    window,
    context,
    editor,
    server,
    helper,
    merges,
    loadedCard: () => clone(characters[characterId]!),
  };
}
