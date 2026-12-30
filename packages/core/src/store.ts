export interface KeyValueStore {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, ttlSeconds?: number): Promise<void>;
  delete(key: string): Promise<void>;
}

export interface KvLike {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
  delete(key: string): Promise<void>;
}

export class MemoryStore implements KeyValueStore {
  private readonly data = new Map<string, { value: string; expiresAt?: number }>();

  async get(key: string): Promise<string | null> {
    const entry = this.data.get(key);
    if (!entry) {
      return null;
    }
    if (entry.expiresAt && entry.expiresAt <= Date.now()) {
      this.data.delete(key);
      return null;
    }
    return entry.value;
  }

  async put(key: string, value: string, ttlSeconds?: number): Promise<void> {
    if (ttlSeconds) {
      this.data.set(key, { value, expiresAt: Date.now() + ttlSeconds * 1000 });
    } else {
      this.data.set(key, { value });
    }
  }

  async delete(key: string): Promise<void> {
    this.data.delete(key);
  }
}

export class KvStore implements KeyValueStore {
  constructor(private readonly kv: KvLike) {}

  get(key: string): Promise<string | null> {
    return this.kv.get(key);
  }

  async put(key: string, value: string, ttlSeconds?: number): Promise<void> {
    await this.kv.put(key, value, ttlSeconds ? { expirationTtl: ttlSeconds } : undefined);
  }

  async delete(key: string): Promise<void> {
    await this.kv.delete(key);
  }
}

export function storeFromEnv(
  kv: KvLike | KeyValueStore | undefined,
  fallback: KeyValueStore,
): KeyValueStore {
  if (!kv) {
    return fallback;
  }
  if (kv instanceof MemoryStore || kv instanceof KvStore) {
    return kv;
  }
  return new KvStore(kv as KvLike);
}
