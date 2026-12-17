import { XRAY_DRAFT_MAX_BYTES } from './propertyXrayDraft';

// Versioned binary envelope: magic (8), salt (16), nonce (12), AES-GCM ciphertext + tag.
const MAGIC = new TextEncoder().encode('XRAYENC1');
const HEADER_BYTES = 36;
const TAG_BYTES = 16;
const ITERATIONS = 310_000;
export const XRAY_ENCRYPTED_MAX_BYTES = XRAY_DRAFT_MAX_BYTES + HEADER_BYTES + TAG_BYTES;

function subtleCrypto(): SubtleCrypto {
  if (!globalThis.crypto?.subtle) throw new Error('crypto-unavailable');
  return globalThis.crypto.subtle;
}
function checkPassword(password: string): void {
  if (password.length < 12 || password.length > 1024) throw new Error('password-length');
}
async function deriveKey(password: string, salt: Uint8Array): Promise<CryptoKey> {
  checkPassword(password);
  const subtle = subtleCrypto();
  const material = await subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  return subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', iterations: ITERATIONS, salt: new Uint8Array(salt) }, material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
export function isEncryptedXrayDraft(bytes: Uint8Array): boolean {
  return bytes.length >= MAGIC.length && MAGIC.every((byte, i) => bytes[i] === byte);
}
export async function encryptXrayDraft(text: string, password: string): Promise<Uint8Array> {
  const plain = new TextEncoder().encode(text);
  if (plain.length > XRAY_DRAFT_MAX_BYTES) throw new Error('size');
  checkPassword(password);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(password, salt);
  const header = new Uint8Array(HEADER_BYTES);
  header.set(MAGIC); header.set(salt, 8); header.set(nonce, 24);
  const ciphertext = new Uint8Array(await subtleCrypto().encrypt({ name: 'AES-GCM', iv: nonce, additionalData: header }, key, plain));
  const result = new Uint8Array(header.length + ciphertext.length);
  result.set(header); result.set(ciphertext, header.length);
  return result;
}
export async function decryptXrayDraft(bytes: Uint8Array, password: string): Promise<string> {
  if (!isEncryptedXrayDraft(bytes) || bytes.length < HEADER_BYTES + TAG_BYTES || bytes.length > XRAY_ENCRYPTED_MAX_BYTES) throw new Error('format');
  const header = bytes.slice(0, HEADER_BYTES);
  const key = await deriveKey(password, header.slice(8, 24));
  const plain = await subtleCrypto().decrypt({ name: 'AES-GCM', iv: header.slice(24, 36), additionalData: header }, key, bytes.slice(HEADER_BYTES));
  if (plain.byteLength > XRAY_DRAFT_MAX_BYTES) throw new Error('size');
  return new TextDecoder('utf-8', { fatal: true }).decode(plain);
}
