import type { CanvasClozeRegion, VectorStroke } from '../types/canvas';
import type { EncryptedNotePayload, NoteBlock, NoteFootnote } from '../types/note';

export interface DecryptedNoteSecret {
  blocks: NoteBlock[];
  footnotes: NoteFootnote[];
  strokes: VectorStroke[];
  canvasClozes: CanvasClozeRegion[];
}

const PBKDF2_ITERATIONS = 120_000;

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(b64);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function assertSubtleCrypto(): SubtleCrypto {
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    throw new Error('이 환경에서는 Web Crypto API(AES-GCM)를 사용할 수 없습니다. HTTPS 또는 앱 환경에서 시도해 주세요.');
  }
  return crypto.subtle;
}

async function deriveAesKey(password: string, salt: Uint8Array<ArrayBuffer>, iterations: number): Promise<CryptoKey> {
  const subtle = assertSubtleCrypto();
  const encoder = new TextEncoder();
  const keyMaterial = await subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, [
    'deriveKey',
  ]);
  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function encryptNoteSecret(
  secret: DecryptedNoteSecret,
  password: string,
  hint?: string
): Promise<EncryptedNotePayload> {
  if (!password || password.length < 4) {
    throw new Error('암호는 최소 4자 이상 입력해 주세요.');
  }
  const subtle = assertSubtleCrypto();
  const salt = new Uint8Array(new ArrayBuffer(16));
  const iv = new Uint8Array(new ArrayBuffer(12));
  crypto.getRandomValues(salt);
  crypto.getRandomValues(iv);

  const key = await deriveAesKey(password, salt, PBKDF2_ITERATIONS);
  const encoded = new TextEncoder().encode(JSON.stringify(secret));
  const cipherBuffer = await subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded);

  return {
    alg: 'AES-GCM',
    kdf: 'PBKDF2-SHA256',
    iterations: PBKDF2_ITERATIONS,
    saltB64: bytesToBase64(salt),
    ivB64: bytesToBase64(iv),
    ciphertextB64: bytesToBase64(new Uint8Array(cipherBuffer)),
    hint: hint?.trim() || undefined,
  };
}

export async function decryptNoteSecret(
  payload: EncryptedNotePayload,
  password: string
): Promise<DecryptedNoteSecret> {
  const subtle = assertSubtleCrypto();
  const salt = base64ToBytes(payload.saltB64);
  const iv = base64ToBytes(payload.ivB64);
  const ciphertext = base64ToBytes(payload.ciphertextB64);

  try {
    const key = await deriveAesKey(password, salt, payload.iterations || PBKDF2_ITERATIONS);
    const plainBuffer = await subtle.decrypt({ name: 'AES-GCM', iv }, key, ciphertext);
    const decoded = new TextDecoder().decode(plainBuffer);
    const parsed = JSON.parse(decoded) as DecryptedNoteSecret;
    return {
      blocks: Array.isArray(parsed.blocks) ? parsed.blocks : [],
      footnotes: Array.isArray(parsed.footnotes) ? parsed.footnotes : [],
      strokes: Array.isArray(parsed.strokes) ? parsed.strokes : [],
      canvasClozes: Array.isArray(parsed.canvasClozes) ? parsed.canvasClozes : [],
    };
  } catch {
    throw new Error('암호가 일치하지 않습니다. 다시 확인해 주세요.');
  }
}

// Binary container header for encrypted media assets: "SAGOENC1" (8B) + salt (16B) + iv (12B) + ciphertext
const BINARY_MAGIC = new Uint8Array([0x53, 0x41, 0x47, 0x4f, 0x45, 0x4e, 0x43, 0x31]);
const BINARY_HEADER_BYTES = BINARY_MAGIC.length + 16 + 12;

export function isEncryptedBinaryBuffer(buffer: ArrayBuffer): boolean {
  if (buffer.byteLength <= BINARY_HEADER_BYTES) return false;
  const view = new Uint8Array(buffer, 0, BINARY_MAGIC.length);
  for (let i = 0; i < BINARY_MAGIC.length; i += 1) {
    if (view[i] !== BINARY_MAGIC[i]) return false;
  }
  return true;
}

export async function encryptBinaryBuffer(
  plainBuffer: ArrayBuffer,
  password: string
): Promise<ArrayBuffer> {
  if (isEncryptedBinaryBuffer(plainBuffer)) return plainBuffer;
  const subtle = assertSubtleCrypto();
  const salt = new Uint8Array(new ArrayBuffer(16));
  const iv = new Uint8Array(new ArrayBuffer(12));
  crypto.getRandomValues(salt);
  crypto.getRandomValues(iv);

  const key = await deriveAesKey(password, salt, PBKDF2_ITERATIONS);
  const cipherBuffer = await subtle.encrypt({ name: 'AES-GCM', iv }, key, plainBuffer);
  const cipherBytes = new Uint8Array(cipherBuffer);

  const outBuffer = new ArrayBuffer(BINARY_HEADER_BYTES + cipherBytes.byteLength);
  const out = new Uint8Array(outBuffer);
  out.set(BINARY_MAGIC, 0);
  out.set(salt, BINARY_MAGIC.length);
  out.set(iv, BINARY_MAGIC.length + 16);
  out.set(cipherBytes, BINARY_HEADER_BYTES);
  return outBuffer;
}

export async function decryptBinaryBuffer(
  encryptedBuffer: ArrayBuffer,
  password: string
): Promise<ArrayBuffer> {
  if (!isEncryptedBinaryBuffer(encryptedBuffer)) return encryptedBuffer;
  const subtle = assertSubtleCrypto();
  const bytes = new Uint8Array(encryptedBuffer);
  const salt = new Uint8Array(new ArrayBuffer(16));
  salt.set(bytes.subarray(BINARY_MAGIC.length, BINARY_MAGIC.length + 16));
  const iv = new Uint8Array(new ArrayBuffer(12));
  iv.set(bytes.subarray(BINARY_MAGIC.length + 16, BINARY_HEADER_BYTES));
  const cipher = new Uint8Array(new ArrayBuffer(bytes.byteLength - BINARY_HEADER_BYTES));
  cipher.set(bytes.subarray(BINARY_HEADER_BYTES));

  const key = await deriveAesKey(password, salt, PBKDF2_ITERATIONS);
  return subtle.decrypt({ name: 'AES-GCM', iv }, key, cipher);
}

export async function encryptBinaryBlob(blob: Blob, password: string): Promise<Blob> {
  const buf = await blob.arrayBuffer();
  const encrypted = await encryptBinaryBuffer(buf, password);
  return new Blob([encrypted], { type: 'application/x-sago-encrypted' });
}

export async function decryptBinaryBlob(
  blob: Blob,
  originalMimeType: string,
  password: string
): Promise<Blob> {
  const buf = await blob.arrayBuffer();
  const plain = await decryptBinaryBuffer(buf, password);
  return new Blob([plain], { type: originalMimeType || 'application/octet-stream' });
}
