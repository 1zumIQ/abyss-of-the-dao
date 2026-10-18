import type { Metadata } from 'next';
import { VersionGallery } from '@/app/composition/VersionGallery';
import type { ShareLandingResult } from '@/modules/catalog/sharing/server';

export function metadataFromShareLanding(result: Exclude<ShareLandingResult, { kind: 'invalid' }>): Metadata {
  return {
    title: result.title,
    description: result.description,
    openGraph: {
      title: result.title,
      description: result.description,
      images: [
        {
          url: result.ogImagePath,
          width: 1200,
          height: 630,
          alt: result.title,
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title: result.title,
      description: result.description,
      images: [result.ogImagePath],
    },
  };
}

export async function ShareLandingBackground({ result }: { result: Exclude<ShareLandingResult, { kind: 'invalid' }> }) {
  const initialShareToastMessage = result.kind === 'expired' ? result.toastMessage : undefined;

  return (
    <>
      {await VersionGallery({
        version: result.backgroundVersion,
        initialShareToastMessage,
      })}
    </>
  );
}
