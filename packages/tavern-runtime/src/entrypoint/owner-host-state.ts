/** Host state the owner bridge reads for Regex execution and character-pool generation, and the scan input it sets. */
import { z } from 'zod';

import type { TavernFrame } from '../host-operations/tavern-frame';
import { cloneHostValue, getCurrentCharacterRegexState, isRecord } from './owner-host';

const CHARACTER_POOL_SCAN_PROMPT_KEY = 'daoyuan-workshop-character-pool-scan';
// SillyTavern extension_prompt_types.NONE: World Info scans the prompt, but
// it is never placed in the model request.
const EXTENSION_PROMPT_NONE = -1;
const stringArraySchema = z.array(z.string());
const unknownArraySchema = z.array(z.unknown());

type RegexExecutionCapture = Readonly<{
  extensionEnabled: boolean;
  characterAllowed: boolean;
  activePreset: Readonly<{
    apiId: string;
    name: string;
    allowed: boolean;
  }> | null;
}>;

export function getExtensionSettings(
  frame: TavernFrame,
): Readonly<Record<string, unknown>> {
  const settings = frame.readExtensionSettings();
  if (!isRecord(settings)) {
    throw new TypeError('SillyTavern Regex execution state is unavailable');
  }
  return settings;
}

function getActivePresetManager(frame: TavernFrame): Readonly<{
  readExtensionField: ((path: string) => unknown) | null;
  apiId: string;
  name: string;
}> | null {
  const manager = frame.readPresetManager();
  if (manager.status === 'unavailable') {
    throw new TypeError('SillyTavern preset state is unavailable');
  }
  if (manager.status === 'none') return null;
  const { apiId, selectedName: name } = manager;
  if (typeof apiId !== 'string' || apiId.length === 0) {
    throw new TypeError('SillyTavern preset state is unavailable');
  }
  if (name === null || name === undefined || name === '') return null;
  if (typeof name !== 'string') {
    throw new TypeError('SillyTavern preset state is unavailable');
  }
  return { readExtensionField: manager.readExtensionField, apiId, name };
}

export function captureWorkshopRegexExecution(
  frame: TavernFrame,
): RegexExecutionCapture {
  const { avatar } = getCurrentCharacterRegexState(frame);
  const settings = getExtensionSettings(frame);
  const disabledExtensions = stringArraySchema.parse(settings.disabledExtensions);
  const characterAllowedRegex = stringArraySchema.parse(settings.character_allowed_regex);
  const activePreset = getActivePresetManager(frame);
  let capturedPreset: RegexExecutionCapture['activePreset'] = null;
  if (activePreset !== null) {
    if (!isRecord(settings.preset_allowed_regex)) {
      throw new TypeError('SillyTavern Regex execution state is unavailable');
    }
    const allowedNames = stringArraySchema.parse(
      settings.preset_allowed_regex[activePreset.apiId] ?? [],
    );
    capturedPreset = Object.freeze({
      apiId: activePreset.apiId,
      name: activePreset.name,
      allowed: allowedNames.includes(activePreset.name),
    });
  }
  return Object.freeze({
    extensionEnabled: !disabledExtensions.includes('regex'),
    characterAllowed: characterAllowedRegex.includes(avatar),
    activePreset: capturedPreset,
  });
}

/**
 * The generation-start facts the character-pool preparation needs, or null
 * when no single character owns the Regex scope (group chats).
 */
export function readCharacterPoolGeneration(frame: TavernFrame): Readonly<{
  chatId: unknown;
  lastMessageId: number;
  regexExecutionAllowed: boolean;
  regexes: readonly unknown[];
}> | null {
  const { characterId, chat } = frame.readChat();
  if (characterId === undefined || characterId === null) {
    return null;
  }
  if (!frame.has('getCurrentChatId') || !Array.isArray(chat)) {
    throw new TypeError('SillyTavern chat state is unavailable');
  }
  const chatId: unknown = frame.readCurrentChatId();
  const { regexes } = getCurrentCharacterRegexState(frame);
  const execution = captureWorkshopRegexExecution(frame);
  return Object.freeze({
    chatId,
    lastMessageId: chat.length - 1,
    regexExecutionAllowed: execution.extensionEnabled && execution.characterAllowed,
    regexes: Object.freeze(cloneHostValue(frame.window, regexes)),
  });
}

/**
 * SillyTavern and Tavern Helper mark the body from the point a request passes
 * its preflight checks until it ends; a request that exits during preflight
 * (offline, failed ping) never marks it.
 */
export function isHostGenerating(sourceWindow: Window): boolean {
  const { document } = sourceWindow as Window & Record<string, unknown>;
  const body = isRecord(document) ? document.body : undefined;
  return isRecord(body) && isRecord(body.dataset) && body.dataset.generating === 'true';
}

/** Sets or removes the one extension prompt this feature owns. */
export function setCharacterPoolScanInput(frame: TavernFrame, text: unknown): void {
  if (text === null) {
    if (!frame.has('extensionPrompts')) {
      throw new TypeError('SillyTavern extension prompts are unavailable');
    }
    frame.removeExtensionPrompt(CHARACTER_POOL_SCAN_PROMPT_KEY);
    return;
  }
  // The probe requires a context before the input is judged.
  const writable = frame.has('setExtensionPrompt');
  if (typeof text !== 'string' || text.length === 0) {
    throw new TypeError('Workshop character-pool scan input must be text');
  }
  if (!writable) {
    throw new TypeError('SillyTavern extension prompts are unavailable');
  }
  frame.writeExtensionPrompt(
    CHARACTER_POOL_SCAN_PROMPT_KEY,
    text,
    EXTENSION_PROMPT_NONE,
    0,
    true,
  );
}

export function readWorkshopGlobalRegexes(frame: TavernFrame): readonly unknown[] {
  const globalRegexes = unknownArraySchema.parse(getExtensionSettings(frame).regex ?? []);
  return Object.freeze(cloneHostValue(
    frame.window,
    globalRegexes,
  ));
}

export function readWorkshopPresetRegexes(frame: TavernFrame): readonly unknown[] {
  const activePreset = getActivePresetManager(frame);
  if (activePreset === null) return Object.freeze([]);
  if (activePreset.readExtensionField === null) {
    throw new TypeError('SillyTavern preset state is unavailable');
  }
  const raw: unknown = activePreset.readExtensionField('regex_scripts');
  if (raw === null || raw === undefined) return Object.freeze([]);
  if (!Array.isArray(raw)) {
    throw new TypeError('SillyTavern preset Regex data is incompatible');
  }
  return Object.freeze(cloneHostValue(frame.window, raw));
}
