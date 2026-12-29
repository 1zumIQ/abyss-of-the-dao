import * as z from 'zod/mini';
import type { Picture } from '../art/index';

/** Transferred by the page for lettering and by the image worker for decoded pictures. */
export const bitmap = z.custom<ImageBitmap>((value) => value instanceof ImageBitmap);

const id = z.number();
const request = z.object({ id, url: z.string(), width: z.optional(z.number()), tall: z.optional(z.number()) }) satisfies z.ZodMiniType<Pick<Picture, 'url' | 'width' | 'tall'>>;
/** A number alone ends that request: the picture is no longer wanted, or the map is done with it. */
const cancel = z.object({ id, url: z.optional(z.never()), width: z.optional(z.never()), tall: z.optional(z.never()) });
export const asked = z.union([request, cancel]);
export const answer = z.union([z.object({ id, bitmap }), z.object({ id, failure: z.string() })]);
export type Asked = Readonly<z.output<typeof asked>>;
export type Answer = Readonly<z.output<typeof answer>>;
