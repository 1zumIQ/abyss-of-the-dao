import * as z from 'zod';
import {
  OPENING_LINE_MAX_LENGTH, OPENING_PARAGRAPH_MAX_LENGTH,
  companionSchema, fortuneSchema, modeSchema, openingNameSchema, openingSchema, openingUniqueNames,
  protagonistFieldsSchema, techniqueSchema,
  type Mode,
} from './contracts';

export const openingFortuneCandidateSchema = z.object({
  fortune: fortuneSchema, kind: z.enum(['normal', 'ero']), isTrue: z.boolean(),
}).strict();
export type OpeningFortuneCandidate = z.infer<typeof openingFortuneCandidateSchema>;
export function openingFortuneKey({ kind, isTrue, fortune }: OpeningFortuneCandidate): string {
  return JSON.stringify([kind, isTrue, fortune.name, fortune.description]);
}

export function sameOpeningFortuneCandidate(left: OpeningFortuneCandidate, right: OpeningFortuneCandidate): boolean {
  return openingFortuneKey(left) === openingFortuneKey(right);
}

/** The most spirit root rolls any mode of any card allows. */
export const OPENING_SPIRIT_ROOT_MAX_ROLLS = 20;

export const openingRandomStateSchema = z.object({
  spiritRootRolls: z.number().int().nonnegative().max(OPENING_SPIRIT_ROOT_MAX_ROLLS),
  spiritRootTenUsed: z.literal(true).optional(),
  fortuneRolls: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  spiritRootResult: z.string().max(OPENING_PARAGRAPH_MAX_LENGTH).nullable(),
  candidates: z.array(openingFortuneCandidateSchema),
  selected: z.array(openingFortuneCandidateSchema),
  cheat: z.boolean(), ero: z.boolean(), heavy: z.boolean(), customSelection: z.boolean(),
}).strict();
export type OpeningRandomState = z.infer<typeof openingRandomStateSchema>;
const draftProtagonistSchema = protagonistFieldsSchema.extend({
  name: z.union([z.literal(''), openingNameSchema]),
  gender: z.string().max(OPENING_LINE_MAX_LENGTH), race: z.string().max(OPENING_LINE_MAX_LENGTH),
  appearance: z.string().max(OPENING_PARAGRAPH_MAX_LENGTH), identity: z.string().max(OPENING_PARAGRAPH_MAX_LENGTH),
  realm: z.string().max(OPENING_LINE_MAX_LENGTH), spiritRoot: z.string().max(OPENING_PARAGRAPH_MAX_LENGTH),
  techniques: z.array(techniqueSchema).refine(openingUniqueNames),
  fortunes: z.array(fortuneSchema).refine(openingUniqueNames),
});
export const openingDraftSchema = z.object({
  mode: modeSchema,
  protagonist: draftProtagonistSchema,
  companions: z.array(companionSchema).refine(openingUniqueNames),
  opening: openingSchema,
  random: openingRandomStateSchema,
}).strict();
export type OpeningDraft = z.infer<typeof openingDraftSchema>;
export function createOpeningRandomState(): OpeningRandomState {
  return { spiritRootRolls: 0, fortuneRolls: 0, spiritRootResult: null, candidates: [], selected: [], cheat: false, ero: false, heavy: false, customSelection: false };
}
export function createOpeningDraft(mode: Mode = 'simple'): OpeningDraft {
  return {
    mode: modeSchema.parse(mode),
    protagonist: { name: '', gender: '', race: '人族', appearance: '', identity: '', realm: mode === 'simple' ? '凡人（DC:0）' : '未修炼', spiritRoot: '', fortunes: [], techniques: [] },
    companions: [], opening: { kind: 'generated', scene: '' }, random: createOpeningRandomState(),
  };
}
