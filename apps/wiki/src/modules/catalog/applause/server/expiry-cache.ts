import 'server-only';

export class BoundedExpiryCache {
  private readonly entries = new Map<string, number>();

  constructor(private readonly capacity = 2_048) {
    if (!Number.isSafeInteger(capacity) || capacity < 1) {
      throw new TypeError('BoundedExpiryCache capacity must be a positive integer');
    }
  }

  get(key: string, nowMs: number): number | undefined {
    const expiresAt = this.entries.get(key);
    if (expiresAt === undefined) return undefined;
    if (expiresAt <= nowMs) {
      this.entries.delete(key);
      return undefined;
    }
    return expiresAt;
  }

  set(key: string, expiresAt: number, nowMs: number): void {
    for (const [candidate, candidateExpiry] of this.entries) {
      if (candidateExpiry <= nowMs) this.entries.delete(candidate);
    }
    if (!this.entries.has(key) && this.entries.size >= this.capacity) {
      const oldest = this.entries.keys().next().value as string | undefined;
      if (oldest !== undefined) this.entries.delete(oldest);
    }
    if (this.entries.has(key)) this.entries.delete(key);
    this.entries.set(key, expiresAt);
  }
}

type ExpiringValue<T> = {
  expiresAt: number;
  value: T;
};

export class BoundedExpiryMap<T> {
  private readonly entries = new Map<string, ExpiringValue<T>>();

  constructor(private readonly capacity = 2_048) {
    if (!Number.isSafeInteger(capacity) || capacity < 1) {
      throw new TypeError('BoundedExpiryMap capacity must be a positive integer');
    }
  }

  get(key: string, nowMs: number): T | undefined {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt <= nowMs) {
      this.entries.delete(key);
      return undefined;
    }
    return entry.value;
  }

  set(key: string, value: T, expiresAt: number, nowMs: number): void {
    for (const [candidate, entry] of this.entries) {
      if (entry.expiresAt <= nowMs) this.entries.delete(candidate);
    }
    if (!this.entries.has(key) && this.entries.size >= this.capacity) {
      const oldest = this.entries.keys().next().value as string | undefined;
      if (oldest !== undefined) this.entries.delete(oldest);
    }
    if (this.entries.has(key)) this.entries.delete(key);
    this.entries.set(key, { expiresAt, value });
  }
}
