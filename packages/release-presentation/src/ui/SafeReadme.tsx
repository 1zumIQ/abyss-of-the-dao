'use client';

import { SafeMarkdown } from './SafeMarkdown';

interface SafeReadmeProps {
  source: string;
  allowedImageUrls: readonly string[];
}

/** Render release notes using the safe Markdown pipeline with README-specific anchors. */
export function SafeReadme({ source, allowedImageUrls }: SafeReadmeProps) {
  return (
    <SafeMarkdown
      fragmentIdPrefix="readme-"
      source={source}
      allowedImageUrls={allowedImageUrls}
    />
  );
}
