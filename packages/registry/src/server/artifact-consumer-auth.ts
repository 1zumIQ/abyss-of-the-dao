import 'server-only';

import type { PackageReleaseEnvironment } from '@daoyuan/domain/mod-content/release-identity';
import { createHmac } from 'node:crypto';

import { readVerifiedAuthSession } from '@daoyuan/auth/server/principal';
import {
  derivePseudonymousConsumerSubject,
} from '@daoyuan/auth/server/dpop-consumer';
import {
  AUTH_SESSION_PRIMARY_WITH_EMBED_FALLBACK,
} from '@daoyuan/auth/session/server';
import {
  parseConsumerSubjectRuntimeConfigSchema,
} from '@daoyuan/auth/consumer-subject/config';
import {
  resolveWorkshopDeploymentEnvironment,
} from '@daoyuan/schema/workshop-runtime-environment';
import * as Effect from 'effect/Effect';

import { runServerEffect } from '@daoyuan/monitoring/effect';

export type ArtifactConsumerResource = Readonly<{
  method: 'GET' | 'HEAD';
  canonicalPath: string;
}>;

type ArtifactConsumerDpopResult =
  | Readonly<{ kind: 'authenticated'; subject: string }>
  | Readonly<{ kind: 'unauthenticated' }>
  | Readonly<{ kind: 'unavailable'; cause?: unknown }>;

export type ArtifactConsumerDpopVerifier = (
  request: Request,
  resource: ArtifactConsumerResource,
) => Promise<ArtifactConsumerDpopResult>;

/**
 * Verifies the Workshop operator Bearer token (Workshop Governance owns it).
 * Only `verified` authenticates; anything else continues with Cookie/DPoP.
 */
export type ArtifactConsumerOperatorVerifier = (
  request: Request,
  environment: Readonly<Record<string, string | undefined>>,
) =>
  | Readonly<{ kind: 'absent' | 'rejected' }>
  /** `consumerIdentity` is the operator's own quota subject, outside every consumer namespace. */
  | Readonly<{ kind: 'verified'; consumerIdentity: string }>;

type ArtifactConsumerPrincipal = Readonly<{
  subject: string;
  identifier: string;
  transport: 'cookie' | 'dpop' | 'operator';
}>;

export type ArtifactConsumerAuthenticationResult =
  | Readonly<{ kind: 'authenticated'; principal: ArtifactConsumerPrincipal }>
  | Readonly<{ kind: 'unauthenticated' }>
  | Readonly<{ kind: 'unavailable'; cause?: unknown }>;

export type ArtifactConsumerAuthenticator = (
  request: Request,
  resource: ArtifactConsumerResource,
  environment?: Readonly<Record<string, string | undefined>>,
  /**
   * The Cookie session a gate already verified for this request, or null when
   * it found none. Left undefined, the authenticator verifies the Cookie.
   */
  verifiedSession?: Awaited<ReturnType<typeof readVerifiedAuthSession>>,
) => Promise<ArtifactConsumerAuthenticationResult>;

function identifier(
  subject: string,
  environmentName: PackageReleaseEnvironment,
  secret: Uint8Array,
): string {
  if (subject.length === 0 || subject.length > 512) {
    throw new TypeError('Artifact consumer subject is invalid');
  }
  return createHmac('sha256', secret)
    .update(
      `workshop-artifact-download-consumer:v1\0${environmentName}\0${subject}`,
      'utf8',
    )
    .digest('hex');
}

export function createArtifactConsumerAuthenticator(options: Readonly<{
  dpopVerifier?: ArtifactConsumerDpopVerifier;
  verifyOperator?: ArtifactConsumerOperatorVerifier;
}> = {}): ArtifactConsumerAuthenticator {
  const authenticate = Effect.fn('registry.artifact-consumer.authenticate')(function* (
    request: Request,
    resource: ArtifactConsumerResource,
    environment: Readonly<Record<string, string | undefined>>,
    verifiedSession: Parameters<ArtifactConsumerAuthenticator>[3],
  ): Effect.fn.Return<Awaited<ReturnType<ArtifactConsumerAuthenticator>>> {
    const subjectConfig = parseConsumerSubjectRuntimeConfigSchema(environment).config;
    if (!subjectConfig) {
      return Object.freeze({ kind: 'unavailable' });
    }
    let target: PackageReleaseEnvironment;
    try {
      target = resolveWorkshopDeploymentEnvironment(environment);
    } catch (cause) {
      return Object.freeze({ kind: 'unavailable', cause });
    }

    // The operator token is a Bearer credential, never a DPoP-bound one, so it
    // must be recognized before the Authorization header is treated as DPoP.
    try {
      const operator = options.verifyOperator?.(request, environment);
      if (operator?.kind === 'verified') {
        return Object.freeze({
          kind: 'authenticated',
          principal: Object.freeze({
            subject: derivePseudonymousConsumerSubject(operator.consumerIdentity, subjectConfig),
            identifier: identifier(operator.consumerIdentity, target, subjectConfig.hmacSecret),
            transport: 'operator',
          }),
        });
      }
    } catch (cause) {
      return Object.freeze({ kind: 'unavailable', cause });
    }

    const unavailable = (cause: unknown) => Effect.succeed(Object.freeze({ kind: 'unavailable' as const, cause }));
    const cookie = yield* (verifiedSession === undefined
      ? Effect.tryPromise({
          try: () => readVerifiedAuthSession(request, environment, {
            sources: AUTH_SESSION_PRIMARY_WITH_EMBED_FALLBACK,
          }),
          catch: (cause) => cause,
        })
      : Effect.succeed(verifiedSession)
    ).pipe(
      Effect.map((session) => {
        if (!session) return null;
        const subject = derivePseudonymousConsumerSubject(session.principal.subject, subjectConfig);
        return Object.freeze({
          kind: 'authenticated' as const,
          principal: Object.freeze({
            subject,
            identifier: identifier(subject, target, subjectConfig.hmacSecret),
            transport: 'cookie' as const,
          }),
        });
      }),
      Effect.catchDefect(Effect.fail),
      Effect.catch(unavailable),
    );
    if (cookie) return cookie;

    const carriesDpop = request.headers.has('authorization')
      || request.headers.has('dpop');
    if (!carriesDpop) return Object.freeze({ kind: 'unauthenticated' });
    if (!options.dpopVerifier) return Object.freeze({ kind: 'unavailable' });

    const { dpopVerifier } = options;
    return yield* Effect.tryPromise({
      try: () => dpopVerifier(request, resource),
      catch: (cause) => cause,
    }).pipe(
      Effect.map((result) => result.kind !== 'authenticated' ? result : Object.freeze({
        kind: 'authenticated' as const,
        principal: Object.freeze({
          subject: result.subject,
          identifier: identifier(result.subject, target, subjectConfig.hmacSecret),
          transport: 'dpop' as const,
        }),
      })),
      Effect.catchDefect(Effect.fail),
      Effect.catch(unavailable),
    );
  });

  return (request, resource, environment = process.env, verifiedSession) => runServerEffect(
    authenticate(request, resource, environment, verifiedSession),
  );
}
