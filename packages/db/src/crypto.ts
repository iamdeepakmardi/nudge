import crypto from "node:crypto";

const ALGORITHM = "aes-256-gcm";
const SECRET_CONFIG_KEYS = new Set([
  "notionApiKey",
  "hubspotAccessToken",
  "linearApiKey",
  "jiraApiToken",
  "asanaAccessToken",
  "salesforceAccessToken",
  "pipedriveApiToken",
  "webhookSecret",
]);

function getEncryptionKey(): Buffer {
  const secret =
    process.env.TOKEN_ENCRYPTION_KEY ?? process.env.JWT_SECRET ?? "dev-jwt-secret-change-in-prod";
  return crypto.createHash("sha256").update(secret).digest();
}

/** Encrypts a sensitive string using AES-256-GCM. */
export function encryptSecret(plaintext: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGORITHM, getEncryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString("base64url")}:${tag.toString("base64url")}:${encrypted.toString("base64url")}`;
}

/**
 * Decrypts a value encrypted with `encryptSecret`.
 * If the value does not have the `v1:` prefix (legacy plaintext), returns it as-is.
 */
export function decryptSecret(ciphertext: string): string {
  if (!ciphertext.startsWith("v1:")) {
    return ciphertext;
  }
  const parts = ciphertext.split(":");
  const [version, ivB64, tagB64, dataB64] = parts;
  if (parts.length !== 4 || version !== "v1" || !ivB64 || !tagB64 || !dataB64) {
    throw new Error("Invalid encrypted secret format");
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

export function encryptIntegrationConfig(
  config: Record<string, string> | null | undefined
): Record<string, string> | undefined {
  if (!config) return undefined;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(config)) {
    if (typeof v === "string" && v && SECRET_CONFIG_KEYS.has(k) && !v.startsWith("v1:")) {
      out[k] = encryptSecret(v);
    } else {
      out[k] = v;
    }
  }
  return out;
}

export function decryptIntegrationConfig(
  config: unknown
): Record<string, string> | null {
  if (!config || typeof config !== "object" || Array.isArray(config)) {
    return null;
  }
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(config as Record<string, unknown>)) {
    if (typeof v === "string") {
      if (SECRET_CONFIG_KEYS.has(k)) {
        try {
          out[k] = decryptSecret(v);
        } catch {
          out[k] = "";
        }
      } else {
        out[k] = v;
      }
    }
  }
  return out;
}
