/** @vitest-environment jsdom */

import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type {
  ConsumerReleaseContentV1,
  ConsumerReleaseReadmePageV1,
} from '@/modules/registry/domain/release-document-presentation';

import { ReadmeSection } from './ReadmeSection';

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

async function renderSection(page: ConsumerReleaseReadmePageV1 | null) {
  const view = render(
    <ReadmeSection
      page={page}
      pending={false}
      readme={readme}
      regionId="release-showcase-test"
      visitedOffsetCount={1}
      onContinue={vi.fn()}
      onNext={vi.fn()}
      onPrevious={vi.fn()}
    />,
  );
  await act(() => vi.dynamicImportSettled());
  return view;
}

describe('ReadmeSection', () => {
  it('renders the preview as Markdown', async () => {
    await renderSection(null);

    expect(
      await screen.findByRole('heading', { name: '概览标题' }),
    ).toBeInTheDocument();
  });

  it('continues from the preview and exposes its pending state', async () => {
    const onContinue = vi.fn();
    const imageUrl = 'https://assets.example/readme/portrait.webp';
    const readmeWithImage = {
      ...readme,
      preview: `![portrait](${imageUrl})\n\n${readme.preview}`,
      allowedImageUrls: [imageUrl],
    };
    const view = render(
      <ReadmeSection
        page={null}
        pending={false}
        readme={readmeWithImage}
        regionId="release-showcase-test"
        visitedOffsetCount={0}
        onContinue={onContinue}
        onNext={vi.fn()}
        onPrevious={vi.fn()}
      />,
    );
    await act(() => vi.dynamicImportSettled());

    const continueButton = await screen.findByRole('button', {
      name: "Continue viewing",
    });
    const image = screen.getByRole('img', { name: 'portrait' });
    fireEvent.click(continueButton);
    expect(onContinue).toHaveBeenCalledWith(readmeWithImage.preview.length);

    view.rerender(
      <ReadmeSection
        page={null}
        pending
        readme={readmeWithImage}
        regionId="release-showcase-test"
        visitedOffsetCount={0}
        onContinue={onContinue}
        onNext={vi.fn()}
        onPrevious={vi.fn()}
      />,
    );
    expect(screen.getByRole('button', { name: "Reading" })).toBeDisabled();
    expect(screen.getByRole('img', { name: 'portrait' })).toBe(image);
  });

  it('keeps rendering Markdown for paged continuations instead of raw source', async () => {
    await renderSection(continuationPage('## 续篇标题\n\n- 后续要点'));

    expect(
      await screen.findByRole('heading', { name: '续篇标题' }),
    ).toBeInTheDocument();
    expect(screen.getByText('后续要点')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: "Previous section" })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: "Next section" })).toBeInTheDocument();
  });
});
