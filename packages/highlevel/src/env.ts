import type { KeyValueStore, KvLike } from "@carver/core";

export interface Env {
  PUBLIC_BASE_URL: string;
  GHL_REDIRECT_URI: string;
  GHL_API_VERSION: string;
  GHL_CLIENT_ID?: string;
  GHL_CLIENT_SECRET?: string;
  GHL_WEBHOOK_PUBLIC_KEY?: string;
  TOKEN_ENCRYPTION_KEY?: string;
  SYNC_SECRET?: string;
  TOKENS?: KvLike | KeyValueStore;
}
