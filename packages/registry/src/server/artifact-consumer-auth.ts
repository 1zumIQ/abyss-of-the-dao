import 'server-only';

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
  | Readonly<{ kind: 'verified'; profileId: string }>;

type ArtifactConsumerPrincipal = Readonly<{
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
) => Promise<ArtifactConsumerAuthenticationResult>;

function identifier(
  subject: string,
  environmentName: 'preview' | 'production',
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
  return async (request, resource, environment = process.env) => {
    const subjectConfig = parseConsumerSubjectRuntimeConfigSchema(environment).config;
    if (!subjectConfig) {
      return Object.freeze({ kind: 'unavailable' });
    }
    let target: 'preview' | 'production';
    try {
      target = resolveWorkshopDeploymentEnvironment(environment);
    } catch (cause) {
      return Object.freeze({ kind: 'unavailable', cause });
    }

    // The operator token is a Bearer credential, never a DPoP-bound one, so it
    // must be recognized before the Authorization header is treated as DPoP.
    // Its subject namespace cannot collide with consumer subjects.
    try {
      const operator = options.verifyOperator?.(request, environment);
      if (operator?.kind === 'verified') {
        return Object.freeze({
          kind: 'authenticated',
          principal: Object.freeze({
            identifier: identifier(
              `workshop-operator:${operator.profileId}`,
              target,
              subjectConfig.hmacSecret,
            ),
            transport: 'operator',
          }),
        });
      }
    } catch (cause) {
      return Object.freeze({ kind: 'unavailable', cause });
    }

    try {
      const session = await readVerifiedAuthSession(request, environment, {
        sources: AUTH_SESSION_PRIMARY_WITH_EMBED_FALLBACK,
      });
      if (session) {
        return Object.freeze({
          kind: 'authenticated',
          principal: Object.freeze({
            identifier: identifier(
              derivePseudonymousConsumerSubject(
                session.principal.subject,
                {
                  environment: subjectConfig.environment,
                  hmacSecret: subjectConfig.hmacSecret,
                },
              ),
              target,
              subjectConfig.hmacSecret,
            ),
            transport: 'cookie',
          }),
        });
      }
    } catch (cause) {
      return Object.freeze({ kind: 'unavailable', cause });
    }

    const carriesDpop = request.headers.has('authorization')
      || request.headers.has('dpop');
    if (!carriesDpop) return Object.freeze({ kind: 'unauthenticated' });
    if (!options.dpopVerifier) return Object.freeze({ kind: 'unavailable' });

    try {
      const result = await options.dpopVerifier(request, resource);
      if (result.kind !== 'authenticated') return result;
      return Object.freeze({
        kind: 'authenticated',
        principal: Object.freeze({
          identifier: identifier(
            result.subject,
            target,
            subjectConfig.hmacSecret,
          ),
          transport: 'dpop',
        }),
      });
    } catch (cause) {
      return Object.freeze({ kind: 'unavailable', cause });
    }
  };
}
