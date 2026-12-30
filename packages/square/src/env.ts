import type { KeyValueStore, KvLike } from "@carver/core";

export interface Env {
  PUBLIC_BASE_URL: string;
  SQUARE_ENV: string;
  SQUARE_REDIRECT_URI: string;
  SQUARE_WEBHOOK_URL: string;
  SQUARE_VERSION: string;
  SQUARE_APPLICATION_ID?: string;
  SQUARE_APPLICATION_SECRET?: string;
  SQUARE_WEBHOOK_SIGNATURE_KEY?: string;
  TOKEN_ENCRYPTION_KEY?: string;
  SYNC_SECRET?: string;
  TOKENS?: KvLike | KeyValueStore;
}
