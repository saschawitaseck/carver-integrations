import { randomToken } from "./crypto.ts";
import type { KeyValueStore } from "./store.ts";

export interface TokenRecord {
  access_token: string;
  refresh_token: string;
  expires_at: number;
  scope?: string;
  extra?: Record<string, string>;
}

export async function createOAuthState(
  store: KeyValueStore,
  prefix: string,
  payload: Record<string, string> = {},
): Promise<string> {
  const state = randomToken(24);
  await store.put(`${prefix}:state:${state}`, JSON.stringify(payload), 600);
  return state;
}

export async function consumeOAuthState(
  store: KeyValueStore,
  prefix: string,
  state: string | null,
): Promise<Record<string, string> | null> {
  if (!state) {
    return null;
  }
  const key = `${prefix}:state:${state}`;
  const raw = await store.get(key);
  if (!raw) {
    return null;
  }
  await store.delete(key);
  return JSON.parse(raw) as Record<string, string>;
}

export function basicAuthHeader(clientId: string, clientSecret: string): string {
  return `Basic ${btoa(`${clientId}:${clientSecret}`)}`;
}

export function tokenNeedsRefresh(record: TokenRecord, skewMs = 5 * 60 * 1000): boolean {
  return record.expires_at - skewMs <= Date.now();
}

export async function saveTokenRecord(
  store: KeyValueStore,
  prefix: string,
  id: string,
  record: TokenRecord,
  encryptionKey: string,
  encrypt: (secret: string, plaintext: string) => Promise<string>,
): Promise<void> {
  const packed = await encrypt(encryptionKey, JSON.stringify(record));
  await store.put(`${prefix}:token:${id}`, packed);
}

export async function loadTokenRecord(
  store: KeyValueStore,
  prefix: string,
  id: string,
  encryptionKey: string,
  decrypt: (secret: string, packed: string) => Promise<string>,
): Promise<TokenRecord | null> {
  const packed = await store.get(`${prefix}:token:${id}`);
  if (!packed) {
    return null;
  }
  return JSON.parse(await decrypt(encryptionKey, packed)) as TokenRecord;
}

export async function deleteTokenRecord(
  store: KeyValueStore,
  prefix: string,
  id: string,
): Promise<void> {
  await store.delete(`${prefix}:token:${id}`);
}
