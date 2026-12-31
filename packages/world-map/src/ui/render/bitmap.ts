import * as z from 'zod/mini';
import type { Picture } from '../art/index';

/** Sent by the page for lettering and by the image worker for decoded pictures. */
export const bitmap = z.custom<ImageBitmap>((value) => value instanceof ImageBitmap);

/**
 * WebKit may paint the next bitmap of the same size over one that has been moved to another thread, so there a copy goes instead. No small
 * trial tells reliably which browser does so. Every browser on iOS is WebKit, and all others that say so name Chromium as well.
 */
const COPIES = /AppleWebKit(?!.*Chrom)/u.test(navigator.userAgent);
/** Sends a message with a bitmap to another thread, and nothing of it stays behind. */
export function sendBitmap(to: Readonly<{ postMessage(message: unknown, options: StructuredSerializeOptions): void }>, message: unknown, sent: ImageBitmap) {
  to.postMessage(message, { transfer: COPIES ? [] : [sent] });
  sent.close();
}

const id = z.number();
const request = z.object({ id, url: z.string(), width: z.optional(z.number()), tall: z.optional(z.number()) }) satisfies z.ZodMiniType<Pick<Picture, 'url' | 'width' | 'tall'>>;
/** A number alone ends that request: the picture is no longer wanted, or the map is done with it. */
const cancel = z.object({ id, url: z.optional(z.never()), width: z.optional(z.never()), tall: z.optional(z.never()) });
export const asked = z.union([request, cancel]);
export const answer = z.union([z.object({ id, bitmap }), z.object({ id, failure: z.string() })]);
export type Asked = Readonly<z.output<typeof asked>>;
export type Answer = Readonly<z.output<typeof answer>>;
