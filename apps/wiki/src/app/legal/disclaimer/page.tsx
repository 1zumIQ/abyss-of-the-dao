import type { Metadata } from 'next';
import { DAOYUAN_WIKI_LEGAL_DOCUMENT } from '@daoyuan/auth/contracts';
import { DisclaimerContent } from '../_components/DisclaimerContent';

export const metadata: Metadata = {
  title: DAOYUAN_WIKI_LEGAL_DOCUMENT.title,
  description: 'Terms, notices and necessary service disclosures for DaoYuan WIKI and Workshop.',
};

export default function DisclaimerPage() {
  return <DisclaimerContent />;
}
