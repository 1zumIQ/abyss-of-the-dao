/** @vitest-environment jsdom */

import { translate } from '@daoyuan/i18n/core';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type {
  ConsumerReleaseContentV1,
  ConsumerReleaseReadmePageV1,
} from '@daoyuan/registry/domain/release-document-presentation';

import { workshopShellMessages } from '@daoyuan/workshop-client/testing/messages';
import { registryMessages } from '@daoyuan/registry/messages';

import { ReadmeSection } from './ReadmeSection';

const t = (key: keyof typeof registryMessages.en) => translate(registryMessages, 'en', key);

const readme: ConsumerReleaseContentV1['readme'] = {
  preview: '# 概览标题',
  totalByteLength: 10_240,
  truncated: true,
  allowedImageUrls: [],
};

function continuationPage(source: string): ConsumerReleaseReadmePageV1 {
  return {
    packageId: 'dlc:daoyuan.consumer_content',
    version: '1.0.0',
    page: {
      offset: 128,
      source,
      totalLength: 9_000,
      totalByteLength: 10_240,
      nextOffset: null,
    },
  };
}

type SectionProps = Readonly<{
  page: ConsumerReleaseReadmePageV1 | null;
  pending?: boolean;
  readme?: ConsumerReleaseContentV1['readme'];
  visitedOffsetCount?: number;
  onContinue?: (offset: number) => void;
}>;

function section({ page, pending = false, readme: shown = readme, visitedOffsetCount = 1, onContinue = vi.fn() }: SectionProps) {
  return (
    <ReadmeSection
      page={page}
      pending={pending}
      readme={shown}
      regionId="release-showcase-test"
      visitedOffsetCount={visitedOffsetCount}
      onContinue={onContinue}
      onNext={vi.fn()}
      onPrevious={vi.fn()}
    />
  );
}

async function renderSection(props: SectionProps) {
  const view = render(section(props));
  await act(() => vi.dynamicImportSettled());
  return view;
}

const imageUrl = 'https://assets.example/readme/portrait.webp';
const readmeWithImage = {
  ...readme,
  preview: `![portrait](${imageUrl})\n\n${readme.preview}`,
  allowedImageUrls: [imageUrl],
};

describe('ReadmeSection', () => {
  it('renders the preview as Markdown under the release notes heading', async () => {
    await renderSection({ page: null });

    const notes = screen.getByRole('region', { name: t('release_notes') });
    expect(await within(notes).findByRole('heading', { name: '概览标题' })).toBeInTheDocument();
  });

  it('continues reading from the end of a truncated preview', async () => {
    const onContinue = vi.fn();
    await renderSection({ page: null, readme: readmeWithImage, visitedOffsetCount: 0, onContinue });

    fireEvent.click(await screen.findByRole('button', { name: t('continue_viewing') }));

    expect(onContinue).toHaveBeenCalledWith(readmeWithImage.preview.length);
  });

  it('disables continuing while the next part loads, keeping the rendered preview', async () => {
    const view = await renderSection({ page: null, readme: readmeWithImage, visitedOffsetCount: 0 });
    const image = await screen.findByRole('img', { name: 'portrait' });

    view.rerender(section({ page: null, pending: true, readme: readmeWithImage, visitedOffsetCount: 0 }));

    expect(screen.getByRole('button', { name: t('reading') })).toBeDisabled();
    expect(screen.getByRole('img', { name: 'portrait' })).toBe(image);
  });

  it('keeps rendering Markdown for paged continuations instead of raw source', async () => {
    await renderSection({ page: continuationPage('## 续篇标题\n\n- 后续要点') });

    expect(await screen.findByRole('heading', { name: '续篇标题' })).toBeInTheDocument();
    expect(screen.getByText('后续要点')).toBeInTheDocument();
    expect(screen.queryByText(/## 续篇标题/u)).not.toBeInTheDocument();
  });

  it('pages a continuation by section', async () => {
    await renderSection({ page: continuationPage('## 续篇标题') });

    expect(screen.getByRole('button', { name: translate(workshopShellMessages, 'en', 'pagerlabels.previousSection') })).toBeEnabled();
    expect(screen.getByRole('button', { name: translate(workshopShellMessages, 'en', 'pagerlabels.nextSection') })).toBeDisabled();
  });
});
