import { describe, expect, it } from "vitest";
import {
  decryptSecret,
  encryptSecret,
  hmacSha256Base64,
  timingSafeEqual,
  verifyEd25519,
} from "../src/index.ts";

describe("crypto helpers", () => {
  it("computes a stable HMAC and compares in constant time", async () => {
    const signature = await hmacSha256Base64("verifier", '{"ok":true}');
    expect(signature.length).toBeGreaterThan(10);
    expect(timingSafeEqual(signature, signature)).toBe(true);
    expect(timingSafeEqual(signature, "nope")).toBe(false);
  });

  it("round-trips AES-GCM secrets", async () => {
    const packed = await encryptSecret("local-dev-key", "refresh-token");
    expect(packed).not.toContain("refresh-token");
    expect(await decryptSecret("local-dev-key", packed)).toBe("refresh-token");
  });

  it("verifies an Ed25519 signature over the raw body", async () => {
    const keys = await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"]);
    const payload = new TextEncoder().encode('{"type":"INSTALL"}');
    const signature = new Uint8Array(
      await crypto.subtle.sign({ name: "Ed25519" }, keys.privateKey, payload),
    );
    const spki = new Uint8Array(await crypto.subtle.exportKey("spki", keys.publicKey));
    const pem = `-----BEGIN PUBLIC KEY-----\n${btoa(String.fromCharCode(...spki))}\n-----END PUBLIC KEY-----`;
    const signatureBase64 = btoa(String.fromCharCode(...signature));
    expect(await verifyEd25519(pem, payload, signatureBase64)).toBe(true);
    expect(await verifyEd25519(pem, new TextEncoder().encode("tampered"), signatureBase64)).toBe(
      false,
    );
  });
});
