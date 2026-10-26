type RecordValue = Readonly<Record<string, unknown>>;
type WorkloadItem = Readonly<{
  id: string | null;
  name: string | null;
  enabled: boolean;
  contentChars: number;
}>;

/**
 * The failed subject and the Regex IDs its evidence names. Matching Regexes
 * are always listed, whatever their size, so the general five-largest sample
 * cannot hide them.
 */
export type TavernWorkloadFocus = Readonly<{
  regexIds: readonly string[];
  entry: Readonly<{ packageId: string; entryId: string }> | null;
}>;

type FocusedItem = WorkloadItem & Readonly<{
  /** 1-based position in its source list. */
  position: number;
  matchedBy: 'regex-id' | 'entry-marker' | 'regex-id-and-entry-marker';
}>;

const FOCUSED_ITEM_LIMIT = 16;

function record(value: unknown): RecordValue | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as RecordValue
    : undefined;
}

function read<Value>(operation: () => Value): Value | null {
  try { return operation(); } catch { return null; }
}

function label(value: unknown): string | null {
  return typeof value === 'string' ? value.slice(0, 120) : null;
}

function included(values: unknown, value: unknown): boolean | null {
  return Array.isArray(values) && typeof value === 'string' ? values.includes(value) : null;
}

function both(left: boolean | null, right: boolean | null): boolean | null {
  return left === false || right === false ? false : left === null || right === null ? null : true;
}

/** Only counts and five largest identities leave the host; source text is never copied. */
function focusMatch(
  focus: TavernWorkloadFocus | undefined,
  id: unknown,
  name: unknown,
): FocusedItem['matchedBy'] | null {
  if (focus === undefined) return null;
  const byId = typeof id === 'string' && focus.regexIds.includes(id);
  // A Workshop marker ends with its entry and names its package before '#'.
  const byMarker = focus.entry !== null && typeof name === 'string'
    && name.endsWith(`[${focus.entry.entryId}]`)
    && name.includes(`[${focus.entry.packageId}#`);
  return byId && byMarker ? 'regex-id-and-entry-marker' : byId ? 'regex-id' : byMarker ? 'entry-marker' : null;
}

function summarize(
  input: unknown,
  kind: 'regex' | 'script',
  scopeEnabled: boolean | null,
  focus?: TavernWorkloadFocus,
  foundRegexIds?: Set<string>,
) {
  if (!Array.isArray(input)) return null;
  let count = 0;
  let configuredEnabledCount = 0;
  let contentChars = 0;
  let invalidItems = 0;
  let folderCount = 0;
  const largest: WorkloadItem[] = [];
  // ID matches are kept ahead of marker-only matches, so a scope with many
  // same-entry markers cannot crowd out a Regex the evidence names by ID.
  const idMatches: FocusedItem[] = [];
  const markerMatches: FocusedItem[] = [];
  let focusedCount = 0;
  const add = (value: unknown, folderEnabled = true): void => {
    const item = record(value);
    if (item === undefined || (kind === 'script' && item.type !== 'script')) {
      invalidItems += 1;
      return;
    }
    count += 1;
    const enabled = folderEnabled && (kind === 'regex' ? item.disabled !== true : item.enabled === true);
    if (enabled) configuredEnabledCount += 1;
    const size = kind === 'script'
      ? (typeof item.content === 'string' ? item.content.length : 0)
      : (typeof item.findRegex === 'string' ? item.findRegex.length : 0)
        + (typeof item.replaceString === 'string' ? item.replaceString.length : 0);
    contentChars += size;
    const summary = {
      id: label(item.id),
      name: label(kind === 'regex' ? item.scriptName : item.name),
      enabled,
      contentChars: size,
    };
    const matchedBy = kind === 'regex' ? focusMatch(focus, item.id, item.scriptName) : null;
    if (matchedBy !== null) {
      focusedCount += 1;
      const matches = matchedBy === 'entry-marker' ? markerMatches : idMatches;
      if (matches.length < FOCUSED_ITEM_LIMIT) matches.push({ ...summary, position: count, matchedBy });
      if (matchedBy !== 'entry-marker' && typeof item.id === 'string') foundRegexIds?.add(item.id);
    }
    largest.push(summary);
    largest.sort((left, right) => right.contentChars - left.contentChars);
    if (largest.length > 5) largest.pop();
  };
  for (const value of input) {
    const item = record(value);
    if (kind === 'script' && item?.type === 'folder') {
      folderCount += 1;
      if (Array.isArray(item.scripts)) {
        for (const script of item.scripts) add(script, item.enabled === true);
      } else {
        invalidItems += 1;
      }
    } else {
      add(value);
    }
  }
  const focused = [...idMatches, ...markerMatches.slice(0, Math.max(0, FOCUSED_ITEM_LIMIT - idMatches.length))]
    .sort((left, right) => left.position - right.position);
  return {
    count, configuredEnabledCount, scopeEnabled, contentChars, invalidItems,
    ...(kind === 'script' ? { folderCount } : {}),
    largest,
    omittedItems: count - largest.length,
    ...(focus === undefined || kind !== 'regex'
      ? {}
      : { focused, omittedFocusedItems: focusedCount - focused.length }),
  };
}

/**
 * Read synchronous, already-loaded settings at failure time. Do not use the
 * helper's getScriptTrees: it deep-clones all script source and variable data.
 * A null source means unavailable, while an empty available list has count 0.
 */
function captureTavernWorkload(sourceWindow: Window, focus?: TavernWorkloadFocus) {
  const tavern = record((sourceWindow as Window & { SillyTavern?: unknown }).SillyTavern);
  const context = typeof tavern?.getContext === 'function'
    ? record((tavern.getContext as () => unknown).call(tavern)) : undefined;
  if (context == null) return null;
  const settings = record(context.extensionSettings);
  const character = read(() => {
    const characters = context.characters as Record<string | number, unknown> | undefined;
    return typeof context.characterId === 'string' || typeof context.characterId === 'number'
      ? record(characters?.[context.characterId]) : undefined;
  });
  const characterData = record(character?.data);
  const extensions = record(characterData?.extensions);
  const helper = record(settings?.tavern_helper);
  const scriptSettings = record(helper?.script);
  const scriptEnabled = record(scriptSettings?.enabled);
  const regexEnabled = Array.isArray(settings?.disabledExtensions)
    ? !settings.disabledExtensions.includes('regex') : null;
  const preset = read(() => {
    if (typeof context.getPresetManager !== 'function') return null;
    const value = (context.getPresetManager as () => unknown).call(context);
    if (value == null) return { manager: null, name: null };
    const manager = record(value);
    if (manager === undefined) return null;
    return typeof manager.getSelectedPresetName === 'function'
      ? { manager, name: (manager.getSelectedPresetName as () => unknown).call(manager) } : null;
  });
  // SillyTavern's readPresetExtensionField returns the existing memory field;
  // it does not clone settings, issue a request, or load another preset.
  const presetField = (path: string): unknown => {
    if (preset === null) return undefined;
    if (preset.manager === null || !preset.name) return [];
    if (typeof preset.manager.readPresetExtensionField !== 'function') return undefined;
    return (preset.manager.readPresetExtensionField as (options: { path: string }) => unknown)
      .call(preset.manager, { path }) ?? [];
  };
  const presetRegexAllowed = preset === null ? null : preset.manager === null ? false : included(
    record(settings?.preset_allowed_regex)?.[String(preset.manager.apiId)], preset.name,
  );
  const characterScripts = read(() => {
    const value = extensions?.tavern_helper;
    if (value === undefined) return helper === undefined ? undefined : [];
    // JS-Slash-Runner also reads the released key/value-array card encoding.
    const normalized = record(Array.isArray(value) ? Object.fromEntries(value) : value);
    return normalized === undefined ? undefined : normalized.scripts ?? [];
  });
  // Counted before the focused cap, so an omitted match is not reported absent.
  const foundRegexIds = new Set<string>();
  const workload = {
    source: 'host-memory',
    chatMessageCount: Array.isArray(context.chat) ? context.chat.length : null,
    regex: {
      global: read(() => summarize(settings === undefined ? undefined : settings.regex ?? [], 'regex', regexEnabled, focus, foundRegexIds)),
      character: read(() => summarize(characterData === undefined ? undefined : extensions?.regex_scripts ?? [], 'regex',
        both(regexEnabled, included(settings?.character_allowed_regex, character?.avatar)), focus, foundRegexIds)),
      preset: read(() => summarize(presetField('regex_scripts'), 'regex', both(regexEnabled, presetRegexAllowed), focus, foundRegexIds)),
    },
    scripts: {
      // The current helper schema defaults an absent script section/list to
      // empty; a missing helper or a malformed section remains unavailable.
      global: read(() => summarize(helper === undefined || (helper.script !== undefined && scriptSettings === undefined)
        ? undefined : scriptSettings?.scripts ?? [], 'script',
        typeof scriptEnabled?.global === 'boolean' ? scriptEnabled.global : null)),
      character: read(() => summarize(characterData === undefined ? undefined : characterScripts, 'script',
        included(scriptEnabled?.characters, character?.avatar))),
      preset: read(() => summarize(presetField('tavern_helper.scripts'), 'script',
        preset == null ? null : included(scriptEnabled?.presets, preset.name))),
    },
  };
  if (focus === undefined) return workload;
  return {
    ...workload,
    focus: {
      regexIds: focus.regexIds,
      entry: focus.entry,
      // Absent from every readable scope: unavailable scopes stay null above.
      regexIdsNotFound: focus.regexIds.filter((id) => !foundRegexIds.has(id)),
    },
  };
}

export function readTavernWorkload(sourceWindow: Window, focus?: TavernWorkloadFocus) {
  return read(() => captureTavernWorkload(sourceWindow, focus));
}
