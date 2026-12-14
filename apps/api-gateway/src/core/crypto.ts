import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import { env } from "./env.js";

const ALGORITHM = "aes-256-gcm";
const OAUTH_STATE_PURPOSE = "google_calendar_oauth";

function getEncryptionKey(): Buffer {
  const secret = process.env.TOKEN_ENCRYPTION_KEY ?? env.JWT_SECRET;
  return crypto.createHash("sha256").update(secret).digest();
}

/** Encrypts a sensitive token using AES-256-GCM. */
export function encryptToken(plaintext: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGORITHM, getEncryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString("base64url")}:${tag.toString("base64url")}:${encrypted.toString("base64url")}`;
}

/** Decrypts a token previously encrypted with `encryptToken`. */
export function decryptToken(ciphertext: string): string {
  const parts = ciphertext.split(":");
  const [version, ivB64, tagB64, dataB64] = parts;
  if (parts.length !== 4 || version !== "v1" || !ivB64 || !tagB64 || !dataB64) {
    throw new Error("Invalid encrypted token format");
  }
  const decipher = crypto.createDecipheriv(
    ALGORITHM,
    getEncryptionKey(),
    Buffer.from(ivB64, "base64url")
  );
  decipher.setAuthTag(Buffer.from(tagB64, "base64url"));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataB64, "base64url")),
    decipher.final(),
  ]);
  return decrypted.toString("utf8");
}

export interface CalendarOAuthState {
  sub: string;
  codeVerifier?: string | undefined;
  provider?: "google" | "microsoft" | undefined;
}

/** Signs a short-lived CSRF state token for Calendar OAuth2, encrypting any PKCE verifier. */
export function signOAuthState(payload: CalendarOAuthState): string {
  const { codeVerifier, provider, ...rest } = payload;
  return jwt.sign(
    {
      ...rest,
      ...(provider ? { provider } : {}),
      ...(codeVerifier ? { encVerifier: encryptToken(codeVerifier) } : {}),
      purpose: OAUTH_STATE_PURPOSE,
      nonce: crypto.randomBytes(16).toString("hex"),
    },
    env.JWT_SECRET,
    { expiresIn: "10m" }
  );
}

/** Verifies and decodes a Calendar OAuth2 CSRF state token. */
export function verifyOAuthState(state: string): CalendarOAuthState {
  const decoded = jwt.verify(state, env.JWT_SECRET) as {
    sub?: string;
    encVerifier?: string;
    codeVerifier?: string;
    provider?: "google" | "microsoft";
    purpose?: string;
  };
  if (decoded.purpose !== OAUTH_STATE_PURPOSE || !decoded.sub) {
    throw new Error("Invalid OAuth state");
  }
  const codeVerifier = decoded.encVerifier
    ? decryptToken(decoded.encVerifier)
    : decoded.codeVerifier;
  return {
    sub: decoded.sub,
    codeVerifier,
    provider: decoded.provider ?? "google",
  };
}
