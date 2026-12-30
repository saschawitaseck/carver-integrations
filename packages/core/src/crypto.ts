const encoder = new TextEncoder();

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

export function base64ToBytes(value: string): Uint8Array<ArrayBuffer> {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function toBufferSource(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy;
}

export function timingSafeEqual(left: string, right: string): boolean {
  const a = encoder.encode(left);
  const b = encoder.encode(right);
  if (a.length !== b.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a[i]! ^ b[i]!;
  }
  return diff === 0;
}

export async function hmacSha256(secret: string, payload: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    "raw",
    toBufferSource(encoder.encode(secret)),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, toBufferSource(encoder.encode(payload)));
  return new Uint8Array(signature);
}

export async function hmacSha256Base64(secret: string, payload: string): Promise<string> {
  return bytesToBase64(await hmacSha256(secret, payload));
}

export async function hmacSha256Hex(secret: string, payload: string): Promise<string> {
  const bytes = await hmacSha256(secret, payload);
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function pemToBytes(pem: string): Uint8Array {
  const body = pem
    .replace("-----BEGIN PUBLIC KEY-----", "")
    .replace("-----END PUBLIC KEY-----", "")
    .replace(/\s+/g, "");
  return base64ToBytes(body);
}

export async function verifyEd25519(
  publicKeyPem: string,
  payload: Uint8Array,
  signatureBase64: string,
): Promise<boolean> {
  try {
    const key = await crypto.subtle.importKey(
      "spki",
      toBufferSource(pemToBytes(publicKeyPem)),
      { name: "Ed25519" },
      false,
      ["verify"],
    );
    return await crypto.subtle.verify(
      { name: "Ed25519" },
      key,
      toBufferSource(base64ToBytes(signatureBase64)),
      toBufferSource(payload),
    );
  } catch {
    return false;
  }
}

async function aesKeyFromSecret(secret: string): Promise<CryptoKey> {
  const digest = await crypto.subtle.digest("SHA-256", toBufferSource(encoder.encode(secret)));
  return crypto.subtle.importKey("raw", digest, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

export async function encryptSecret(secret: string, plaintext: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await aesKeyFromSecret(secret);
  const cipher = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    toBufferSource(encoder.encode(plaintext)),
  );
  return `${bytesToBase64(iv)}.${bytesToBase64(new Uint8Array(cipher))}`;
}

export async function decryptSecret(secret: string, packed: string): Promise<string> {
  const [ivPart, dataPart] = packed.split(".");
  if (!ivPart || !dataPart) {
    throw new Error("Encrypted value is malformed.");
  }
  const key = await aesKeyFromSecret(secret);
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: toBufferSource(base64ToBytes(ivPart)) },
    key,
    toBufferSource(base64ToBytes(dataPart)),
  );
  return new TextDecoder().decode(plain);
}

export function randomToken(bytes = 24): string {
  const buffer = crypto.getRandomValues(new Uint8Array(bytes));
  return bytesToBase64(buffer).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
