import type { BoundDpopAttemptEnvelope, ConsumerPolicyId, DaoyuanWikiLegalVersion } from '@daoyuan/auth/contracts';
import type {
  DpopAttemptCompletion,
  DpopAttemptRepository,
  DpopAttemptState,
  DpopSecurityRepository,
} from '@/modules/auth/dpop-consumer/server';
import type {
  ExternalEmbedAttemptCompletion,
  ExternalEmbedAttemptRepository,
  ExternalEmbedAttemptState,
} from '@/modules/auth/external-embed/server';

// Only the remote persistence ports are replaced. Production routes own attempt
// binding, OAuth/PKCE, grant signing, proof verification and token exchange.
export class RedisDpopAttemptRepository implements DpopAttemptRepository {
  private readonly records = new Map<string, { state: DpopAttemptState; expiresAt: number }>();

  async create(attempt: BoundDpopAttemptEnvelope, secretDigest: string, ttlSeconds: number) {
    if (await this.read(attempt.data.attemptId)) return false;
    this.records.set(attempt.data.attemptId, {
      state: { status: 'created', attempt, secretDigest },
      expiresAt: Date.now() + ttlSeconds * 1_000,
    });
    return true;
  }

  async claim(attemptId: string) {
    const state = await this.read(attemptId);
    if (state?.status !== 'created') return null;
    this.records.get(attemptId)!.state = { ...state, status: 'started' };
    return state.attempt;
  }

  async complete(attempt: BoundDpopAttemptEnvelope, result: DpopAttemptCompletion) {
    const state = await this.read(attempt.data.attemptId);
    if (state?.status !== 'started' || JSON.stringify(state.attempt) !== JSON.stringify(attempt)) {
      return false;
    }
    this.records.get(attempt.data.attemptId)!.state = { ...state, status: 'completed', result };
    return true;
  }

  read(attemptId: string): Promise<DpopAttemptState | null> {
    const record = this.records.get(attemptId);
    if (!record || record.expiresAt <= Date.now()) {
      this.records.delete(attemptId);
      return Promise.resolve(null);
    }
    return Promise.resolve(record.state);
  }

  async consume(attemptId: string) {
    const state = await this.read(attemptId);
    this.records.delete(attemptId);
    return state;
  }
}

export class RedisDpopSecurityRepository implements DpopSecurityRepository {
  private readonly proofs = new Map<string, number>();

  claimProof(policyId: ConsumerPolicyId, jkt: string, proofId: string, ttlSeconds: number) {
    const key = `${policyId}:${jkt}:${proofId}`;
    if ((this.proofs.get(key) ?? 0) > Date.now()) return Promise.resolve(false);
    this.proofs.set(key, Date.now() + ttlSeconds * 1_000);
    return Promise.resolve(true);
  }

  // Rate-limit persistence is covered by repository tests, not this browser fixture.
  consumeRequest() {
    return Promise.resolve({ allowed: true, retryAfterSeconds: 0 });
  }

  consumeExchange() {
    return Promise.resolve({ allowed: true, retryAfterSeconds: 0 });
  }
}

export class RedisExternalEmbedAttemptRepository implements ExternalEmbedAttemptRepository {
  private readonly records = new Map<string, { state: ExternalEmbedAttemptState; expiresAt: number }>();

  private current(attemptId: string) {
    const record = this.records.get(attemptId);
    if (!record || record.expiresAt <= Date.now()) {
      this.records.delete(attemptId);
      return null;
    }
    return record;
  }

  async create(attemptId: string, secretDigest: string, legalVersion: DaoyuanWikiLegalVersion, ttlSeconds: number) {
    if (this.current(attemptId)) return false;
    this.records.set(attemptId, {
      state: { status: 'created', secretDigest, legalVersion },
      expiresAt: Date.now() + ttlSeconds * 1_000,
    });
    return true;
  }

  async claim(attemptId: string) {
    const record = this.current(attemptId);
    if (record?.state.status !== 'created') return null;
    record.state = { ...record.state, status: 'started' };
    return record.state.legalVersion;
  }

  async complete(attemptId: string, result: ExternalEmbedAttemptCompletion) {
    const record = this.current(attemptId);
    if (record?.state.status !== 'started') return false;
    record.state = { ...record.state, status: 'completed', result };
    return true;
  }

  read(attemptId: string): Promise<ExternalEmbedAttemptState | null> {
    return Promise.resolve(this.current(attemptId)?.state ?? null);
  }

  async consume(attemptId: string) {
    const state = this.current(attemptId)?.state ?? null;
    this.records.delete(attemptId);
    return state;
  }
}

const attempts = new RedisDpopAttemptRepository();
const security = new RedisDpopSecurityRepository();
const externalAttempts = new RedisExternalEmbedAttemptRepository();
export const createRuntimeDpopAttemptRepository = () => attempts;
export const createRuntimeDpopSecurityRepository = () => security;
export const createRuntimeExternalEmbedAttemptRepository = () => externalAttempts;
