import { z } from 'zod';

export const DAOYUAN_WIKI_LEGAL_VERSION = '2026-08-26' as const;
export const DAOYUAN_WIKI_LEGAL_EFFECTIVE_DATE = DAOYUAN_WIKI_LEGAL_VERSION;

export const daoyuanWikiLegalVersionSchema = z.literal(DAOYUAN_WIKI_LEGAL_VERSION);

export type DaoyuanWikiLegalVersion = z.infer<typeof daoyuanWikiLegalVersionSchema>;

export const DAOYUAN_WIKI_LEGAL_DOCUMENTS = Object.freeze([
  Object.freeze({
    kind: 'terms' as const,
    title: '道渊 WIKI 用户协议',
    href: '/legal/terms' as const,
  }),
  Object.freeze({
    kind: 'privacy' as const,
    title: '道渊WIKI 隐私政策',
    href: '/legal/privacy' as const,
  }),
  Object.freeze({
    kind: 'disclaimer' as const,
    title: '道渊 WIKI 免责声明',
    href: '/legal/disclaimer' as const,
  }),
]);

export type DaoyuanWikiLegalDocument = (typeof DAOYUAN_WIKI_LEGAL_DOCUMENTS)[number];
export type DaoyuanWikiLegalDocumentKind = DaoyuanWikiLegalDocument['kind'];

export function getDaoyuanWikiLegalDocument(
  kind: DaoyuanWikiLegalDocumentKind,
): DaoyuanWikiLegalDocument {
  const document = DAOYUAN_WIKI_LEGAL_DOCUMENTS.find((candidate) => (
    candidate.kind === kind
  ));
  if (!document) throw new TypeError('Unknown DaoYuan WIKI legal document');
  return document;
}
