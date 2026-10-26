import 'server-only';

export const ARTIFACT_DOWNLOAD_CAPABILITY_TTL_MS = 300_000 as const;

type PrivateArtifactSigningInput = Readonly<{
  pathname: string;
  issuedAtMs: number;
}>;

type PrivateArtifactSigningResult = Readonly<{
  url: string;
  validUntil: string;
}>;

export type PrivateArtifactSigner = (
  input: PrivateArtifactSigningInput,
) => Promise<PrivateArtifactSigningResult>;
