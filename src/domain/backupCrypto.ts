/**
 * SANAD v1.8 — Encrypted Backup Protocol (.sanadbackup)
 * Implements Section 13.2:
 * - Password normalized NFKC -> UTF-8, min 8 chars
 * - PBKDF2WithHmacSHA256, 16-byte random salt, 600,000 iterations (bounds 100,000..2,000,000)
 * - AES-256-GCM, 12-byte random IV/nonce, 128-bit auth tag
 * - Canonical JSON header passed as AAD (max 4KB)
 * - Max encrypted file 64MB, streaming decompression guard 512MB
 * - Never persists password or derived key
 */

export const BACKUP_LIMITS = {
  MIN_PASSWORD_LENGTH: 8,
  DEFAULT_ITERATIONS: 600_000,
  MIN_ITERATIONS: 100_000,
  MAX_ITERATIONS: 2_000_000,
  MAX_HEADER_BYTES: 4 * 1024,
  MAX_FILE_BYTES: 64 * 1024 * 1024,
  MAX_DECOMPRESSED_BYTES: 512 * 1024 * 1024,
  SALT_BYTES: 16,
  NONCE_BYTES: 12,
  TAG_BITS: 128,
  MAGIC: 'SNDBK1',
} as const;

export interface SanadBackupHeader {
  format_version: number;
  schema_version: number;
  kdf_algorithm: 'PBKDF2WithHmacSHA256';
  kdf_iterations: number;
  salt: string; // base64
  cipher_algorithm: 'AES-256-GCM';
  nonce: string; // base64
  tag_length: 128;
  compression_algorithm: 'gzip' | 'none';
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/** Deterministic canonical JSON serialization for AAD integrity */
export function canonicalHeaderBytes(header: SanadBackupHeader): Uint8Array {
  const ordered: SanadBackupHeader = {
    cipher_algorithm: header.cipher_algorithm,
    compression_algorithm: header.compression_algorithm,
    format_version: header.format_version,
    kdf_algorithm: header.kdf_algorithm,
    kdf_iterations: header.kdf_iterations,
    nonce: header.nonce,
    salt: header.salt,
    schema_version: header.schema_version,
    tag_length: header.tag_length,
  };
  return new TextEncoder().encode(JSON.stringify(ordered));
}

export async function sha256Hex(input: string | Uint8Array): Promise<string> {
  const data =
    typeof input === 'string'
      ? new TextEncoder().encode(input)
      : input;
  const buf = await crypto.subtle.digest('SHA-256', data as BufferSource);
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function deriveAesKey(
  password: string,
  salt: Uint8Array,
  iterations: number
): Promise<CryptoKey> {
  // Normalize NFKC per Section 13.2 (critical for Arabic passwords)
  const normalized = password.normalize('NFKC');
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(normalized),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

async function compressPayload(
  raw: Uint8Array
): Promise<{ bytes: Uint8Array; algorithm: 'gzip' | 'none' }> {
  if (typeof CompressionStream === 'undefined') {
    return { bytes: raw, algorithm: 'none' };
  }
  const cs = new CompressionStream('gzip');
  const writer = cs.writable.getWriter();
  writer.write(raw as BufferSource);
  writer.close();
  const reader = cs.readable.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    total += value.byteLength;
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return { bytes: out, algorithm: 'gzip' };
}

async function decompressPayload(
  bytes: Uint8Array,
  algorithm: 'gzip' | 'none',
  maxDecompressedBytes: number = BACKUP_LIMITS.MAX_DECOMPRESSED_BYTES
): Promise<Uint8Array> {
  if (algorithm === 'none') {
    if (bytes.byteLength > maxDecompressedBytes) {
      throw new Error('حجم البيانات بعد فك التغليف تجاوز الحد المسموح به.');
    }
    return bytes;
  }
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('المتصفح لا يدعم فك ضغط gzip.');
  }
  const ds = new DecompressionStream('gzip');
  const writer = ds.writable.getWriter();
  const writePromise = writer.write(bytes as BufferSource).then(() => writer.close()).catch(() => {});

  const reader = ds.readable.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxDecompressedBytes) {
        await reader.cancel().catch(() => {});
        throw new Error('تم إيقاف فك الضغط: تجاوز الحجم الحد الأمني الأقصى (حماية Zip Bomb).');
      }
      chunks.push(value);
    }
  } finally {
    await writePromise;
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}

export function validateBackupPassword(password: string): string | null {
  const normalized = password.normalize('NFKC');
  if (normalized.length < BACKUP_LIMITS.MIN_PASSWORD_LENGTH) {
    return `كلمة المرور يجب أن تكون ${BACKUP_LIMITS.MIN_PASSWORD_LENGTH} محارف على الأقل.`;
  }
  return null;
}

/**
 * Exports JSON payload into binary .sanadbackup envelope:
 * [6 bytes magic "SNDBK1"][4 bytes uint32 BE headerLen][header JSON bytes][ciphertext + 16B GCM tag]
 */
export async function exportEncryptedBackup(
  payloadObject: unknown,
  password: string,
  schemaVersion: number = 1,
  iterations: number = BACKUP_LIMITS.DEFAULT_ITERATIONS
): Promise<{ blobBytes: Uint8Array; header: SanadBackupHeader; durationMs: number }> {
  const pwErr = validateBackupPassword(password);
  if (pwErr) throw new Error(pwErr);

  if (
    iterations < BACKUP_LIMITS.MIN_ITERATIONS ||
    iterations > BACKUP_LIMITS.MAX_ITERATIONS
  ) {
    throw new Error('عدد تكرارات KDF خارج الحدود المسموحة (100,000 – 2,000,000).');
  }

  const start = performance.now();
  const rawBytes = new TextEncoder().encode(JSON.stringify(payloadObject));
  const { bytes: compressed, algorithm } = await compressPayload(rawBytes);

  const salt = crypto.getRandomValues(new Uint8Array(BACKUP_LIMITS.SALT_BYTES));
  const nonce = crypto.getRandomValues(new Uint8Array(BACKUP_LIMITS.NONCE_BYTES));

  const header: SanadBackupHeader = {
    format_version: 1,
    schema_version: schemaVersion,
    kdf_algorithm: 'PBKDF2WithHmacSHA256',
    kdf_iterations: iterations,
    salt: bytesToBase64(salt),
    cipher_algorithm: 'AES-256-GCM',
    nonce: bytesToBase64(nonce),
    tag_length: 128,
    compression_algorithm: algorithm,
  };

  const aad = canonicalHeaderBytes(header);
  if (aad.byteLength > BACKUP_LIMITS.MAX_HEADER_BYTES) {
    throw new Error('طول ترويسة النسخة تجاوز 4KB.');
  }

  const key = await deriveAesKey(password, salt, iterations);
  const cipherBuf = await crypto.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: nonce as BufferSource,
      additionalData: aad as BufferSource,
      tagLength: BACKUP_LIMITS.TAG_BITS,
    },
    key,
    compressed as BufferSource
  );
  const cipherBytes = new Uint8Array(cipherBuf);

  const magic = new TextEncoder().encode(BACKUP_LIMITS.MAGIC);
  const totalLen = magic.byteLength + 4 + aad.byteLength + cipherBytes.byteLength;
  if (totalLen > BACKUP_LIMITS.MAX_FILE_BYTES) {
    throw new Error('حجم ملف النسخة المشفّر تجاوز 64MB.');
  }

  const out = new Uint8Array(totalLen);
  const dv = new DataView(out.buffer);
  out.set(magic, 0);
  dv.setUint32(magic.byteLength, aad.byteLength, false);
  out.set(aad, magic.byteLength + 4);
  out.set(cipherBytes, magic.byteLength + 4 + aad.byteLength);

  return {
    blobBytes: out,
    header,
    durationMs: Math.round(performance.now() - start),
  };
}

/**
 * Restores and strictly verifies a .sanadbackup binary envelope.
 */
export async function importEncryptedBackup<T = unknown>(
  fileBytes: Uint8Array,
  password: string,
  maxDecompressedBytesOverride?: number
): Promise<{ data: T; header: SanadBackupHeader; durationMs: number }> {
  const start = performance.now();
  if (fileBytes.byteLength > BACKUP_LIMITS.MAX_FILE_BYTES) {
    throw new Error('حجم الملف تجاوز الحد الأقصى المسموح (64MB).');
  }
  if (fileBytes.byteLength < 10) {
    throw new Error('ملف النسخة الاحتياطية غير صالح أو مبتور.');
  }

  const magic = new TextDecoder().decode(fileBytes.subarray(0, 6));
  if (magic !== BACKUP_LIMITS.MAGIC) {
    throw new Error('صيغة الملف غير متوافقة مع .sanadbackup.');
  }

  const dv = new DataView(fileBytes.buffer, fileBytes.byteOffset, fileBytes.byteLength);
  const headerLen = dv.getUint32(6, false);
  if (headerLen === 0 || headerLen > BACKUP_LIMITS.MAX_HEADER_BYTES || 10 + headerLen > fileBytes.byteLength) {
    throw new Error('ترويسة الملف تالفة أو تجاوزت الحد المسموح (4KB).');
  }

  const rawHeaderBytes = fileBytes.subarray(10, 10 + headerLen);
  let header: SanadBackupHeader;
  try {
    header = JSON.parse(new TextDecoder().decode(rawHeaderBytes)) as SanadBackupHeader;
  } catch {
    throw new Error('تعذر قراءة ترويسة النسخة.');
  }

  if (
    header.format_version !== 1 ||
    typeof header.schema_version !== 'number' ||
    !Number.isInteger(header.schema_version) ||
    header.schema_version < 1 ||
    header.kdf_algorithm !== 'PBKDF2WithHmacSHA256' ||
    header.cipher_algorithm !== 'AES-256-GCM' ||
    (header.compression_algorithm !== 'gzip' && header.compression_algorithm !== 'none') ||
    header.tag_length !== 128 ||
    header.kdf_iterations < BACKUP_LIMITS.MIN_ITERATIONS ||
    header.kdf_iterations > BACKUP_LIMITS.MAX_ITERATIONS
  ) {
    throw new Error('معاملات التشفير أو KDF في الترويسة خارج النطاق المعتمد.');
  }

  const salt = base64ToBytes(header.salt);
  const nonce = base64ToBytes(header.nonce);
  if (salt.byteLength < BACKUP_LIMITS.SALT_BYTES || nonce.byteLength !== BACKUP_LIMITS.NONCE_BYTES) {
    throw new Error('أبعاد Salt أو Nonce غير صالحة.');
  }

  const ciphertext = fileBytes.subarray(10 + headerLen);
  const key = await deriveAesKey(password, salt, header.kdf_iterations);

  let decryptedBuf: ArrayBuffer;
  try {
    decryptedBuf = await crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: nonce as BufferSource,
        additionalData: rawHeaderBytes as BufferSource,
        tagLength: BACKUP_LIMITS.TAG_BITS,
      },
      key,
      ciphertext as BufferSource
    );
  } catch {
    throw new Error('فشل التحقق: كلمة المرور غير صحيحة أو تم العبث بالترويسة/البيانات.');
  }

  const decompressed = await decompressPayload(
    new Uint8Array(decryptedBuf),
    header.compression_algorithm,
    maxDecompressedBytesOverride ?? BACKUP_LIMITS.MAX_DECOMPRESSED_BYTES
  );

  const parsed = JSON.parse(new TextDecoder().decode(decompressed)) as T;
  return {
    data: parsed,
    header,
    durationMs: Math.round(performance.now() - start),
  };
}
