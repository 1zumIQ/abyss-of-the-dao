/** @vitest-environment jsdom */

import { render, screen } from '@testing-library/react';
import {
  DAOYUAN_WIKI_LEGAL_EFFECTIVE_DATE,
  DAOYUAN_WIKI_LEGAL_VERSION,
  getDaoyuanWikiLegalDocument,
  type DaoyuanWikiLegalDocumentKind,
} from '@daoyuan/auth/contracts';
import { describe, expect, it } from 'vitest';

import DisclaimerPage, { metadata as disclaimerMetadata } from './disclaimer/page';
import PrivacyPage, { metadata as privacyMetadata } from './privacy/page';
import TermsPage, { metadata as termsMetadata } from './terms/page';

const cases = [
  { kind: 'terms', Page: TermsPage, metadata: termsMetadata },
  { kind: 'privacy', Page: PrivacyPage, metadata: privacyMetadata },
  { kind: 'disclaimer', Page: DisclaimerPage, metadata: disclaimerMetadata },
] satisfies readonly {
  kind: DaoyuanWikiLegalDocumentKind;
  Page: () => React.JSX.Element;
  metadata: typeof termsMetadata;
}[];

describe.each(cases)('$kind legal page', ({ kind, Page, metadata }) => {
  it('renders the canonical Wiki document identity and shared current version', () => {
    const document = getDaoyuanWikiLegalDocument(kind);
    const { container } = render(<Page />);

    expect(metadata.title).toBe(document.title);
    expect(screen.getByRole('heading', { level: 1, name: document.title }))
      .toBeInTheDocument();
    expect(screen.getAllByText(DAOYUAN_WIKI_LEGAL_VERSION)).toHaveLength(
      DAOYUAN_WIKI_LEGAL_EFFECTIVE_DATE === DAOYUAN_WIKI_LEGAL_VERSION ? 2 : 1,
    );
    expect(container).toHaveTextContent('Workshop');
    expect(container.textContent).not.toContain('《道渊》');
  });
});
