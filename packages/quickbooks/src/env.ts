import type { KeyValueStore, KvLike } from "@carver/core";

export interface Env {
  PUBLIC_BASE_URL: string;
  QBO_ENV: string;
  QBO_REDIRECT_URI: string;
  QBO_MINOR_VERSION: string;
  QBO_CLIENT_ID?: string;
  QBO_CLIENT_SECRET?: string;
  QBO_WEBHOOK_VERIFIER?: string;
  TOKEN_ENCRYPTION_KEY?: string;
  SYNC_SECRET?: string;
  TOKENS?: KvLike | KeyValueStore;
}
