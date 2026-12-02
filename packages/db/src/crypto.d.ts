/** Encrypts a sensitive string using AES-256-GCM. */
export declare function encryptSecret(plaintext: string): string;
/**
 * Decrypts a value encrypted with `encryptSecret`.
 * If the value does not have the `v1:` prefix (legacy plaintext), returns it as-is.
 */
export declare function decryptSecret(ciphertext: string): string;
export declare function encryptIntegrationConfig(config: Record<string, string> | null | undefined): Record<string, string> | undefined;
export declare function decryptIntegrationConfig(config: unknown): Record<string, string> | null;
//# sourceMappingURL=crypto.d.ts.map