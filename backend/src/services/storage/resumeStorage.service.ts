import crypto from 'crypto';
import path from 'path';
import { env } from '../../config/env';
import { AppError } from '../../utils/appError';
import { logger } from '../../utils/logger';
import {
  DownloadedResumeObject,
  ResumeStorageProvider,
  ResumeStorageProviderName,
  StoredResumeObject,
  ValidatedPdfUpload,
} from './resumeStorage.types';

export const MAX_RESUME_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_RESUME_DOWNLOAD_BYTES = MAX_RESUME_SIZE_BYTES * 2; // Safety cap on object fetch
const STORAGE_REQUEST_TIMEOUT_MS = 15000;
const ALLOWED_PDF_MIMES = new Set(['application/pdf', 'application/x-pdf']);

/**
 * Sanitizes candidate-supplied filenames against path traversal, NUL bytes, and header injection.
 * Always preserves a .pdf suffix even when truncating long filenames.
 */
export function sanitizePdfFilename(rawName: string | undefined): string {
  const baseName = path.posix.basename((rawName || 'resume.pdf').replace(/\\/g, '/'));
  const stripped = baseName
    .replace(/[\r\n\0"']/g, '')
    .replace(/[^a-zA-Z0-9._ -]/g, '_')
    .replace(/\.{2,}/g, '.')
    .replace(/^\.+/, '')
    .trim();

  if (!stripped || !stripped.toLowerCase().endsWith('.pdf')) {
    const stem = stripped.replace(/\.[^.]+$/, '').slice(0, 116) || 'resume';
    return `${stem}.pdf`;
  }

  if (stripped.length <= 120) {
    return stripped;
  }

  const stem = stripped.slice(0, -4).replace(/\.+$/, '').slice(0, 116) || 'resume';
  return `${stem}.pdf`;
}

/**
 * Validates PDF extension, MIME type, byte size, and magic header/footer signatures.
 * Note: Signature validation checks structural PDF markers only and is NOT malware scanning.
 */
export function validateUploadedPdf(input: {
  originalname?: string;
  mimetype?: string;
  buffer?: Buffer;
  size?: number;
}): ValidatedPdfUpload {
  if (!input.buffer || input.buffer.length === 0) {
    throw new AppError('Resume PDF file is required.', 422, 'RESUME_REQUIRED');
  }

  const sizeBytes = input.size ?? input.buffer.length;
  if (sizeBytes <= 0 || input.buffer.length <= 0) {
    throw new AppError('Uploaded resume file is empty.', 422, 'INVALID_RESUME_FILE');
  }

  if (sizeBytes > MAX_RESUME_SIZE_BYTES || input.buffer.length > MAX_RESUME_SIZE_BYTES) {
    throw new AppError(
      'Resume PDF exceeds the maximum allowed size of 5 MB.',
      413,
      'RESUME_TOO_LARGE'
    );
  }

  const rawName = (input.originalname || '').trim();
  if (!rawName || !rawName.toLowerCase().endsWith('.pdf')) {
    throw new AppError('Only .pdf resume files are accepted.', 422, 'UNSUPPORTED_FILE_TYPE');
  }

  const normalizedMime = (input.mimetype || '').toLowerCase().trim();
  if (!ALLOWED_PDF_MIMES.has(normalizedMime)) {
    throw new AppError(
      'Invalid file MIME type. Only PDF documents (application/pdf) are accepted.',
      422,
      'UNSUPPORTED_FILE_TYPE'
    );
  }

  // Reject executable / archive polyglot signatures immediately
  const head4 = input.buffer.subarray(0, 4);
  if (
    (head4[0] === 0x4d && head4[1] === 0x5a) || // MZ (PE/EXE)
    (head4[0] === 0x50 && head4[1] === 0x4b && head4[2] === 0x03 && head4[3] === 0x04) || // PK\x03\x04 (ZIP/DOCX/JAR)
    (head4[0] === 0x7f && head4[1] === 0x45 && head4[2] === 0x4c && head4[3] === 0x46) // ELF
  ) {
    throw new AppError(
      'File signature does not match a valid PDF document.',
      422,
      'INVALID_FILE_SIGNATURE'
    );
  }

  // Verify %PDF-1.x / %PDF-2.x header with no non-whitespace prefix (blocks HTML/script polyglots)
  const headerSlice = input.buffer.subarray(0, Math.min(input.buffer.length, 1024)).toString('latin1');
  const pdfHeaderMatch = headerSlice.match(/%PDF-[12]\.\d/);
  if (!pdfHeaderMatch || pdfHeaderMatch.index === undefined) {
    throw new AppError(
      'File signature verification failed: uploaded file is not a valid PDF document.',
      422,
      'INVALID_FILE_SIGNATURE'
    );
  }
  const leadingBytes = headerSlice.slice(0, pdfHeaderMatch.index).replace(/^\xEF\xBB\xBF/, '');
  if (!/^\s*$/.test(leadingBytes)) {
    throw new AppError(
      'File signature verification failed: unexpected header prefix before PDF signature.',
      422,
      'INVALID_FILE_SIGNATURE'
    );
  }

  // Verify %%EOF marker appears near document tail
  const tailStart = Math.max(0, input.buffer.length - 4096);
  const tailSlice = input.buffer.subarray(tailStart).toString('latin1');
  if (!tailSlice.includes('%%EOF')) {
    throw new AppError(
      'Uploaded PDF appears corrupted or incomplete (missing EOF marker).',
      422,
      'INVALID_FILE_SIGNATURE'
    );
  }

  const sha256 = crypto.createHash('sha256').update(input.buffer).digest('hex');

  return {
    buffer: input.buffer,
    originalFilename: sanitizePdfFilename(rawName),
    mimeType: 'application/pdf',
    sizeBytes: input.buffer.length,
    sha256,
  };
}

export function generatePrivateObjectKey(careerId: string): string {
  const now = new Date();
  const year = String(now.getUTCFullYear());
  const month = String(now.getUTCMonth() + 1).padStart(2, '0');
  const safeCareerSegment = careerId.replace(/[^a-zA-Z0-9_-]/g, '') || 'unknown';
  return `resumes/${year}/${month}/${safeCareerSegment}/${crypto.randomUUID()}.pdf`;
}

class DisabledResumeStorageProvider implements ResumeStorageProvider {
  readonly name: ResumeStorageProviderName = 'disabled';

  isAvailable(): boolean {
    return false;
  }

  async putObject(): Promise<StoredResumeObject> {
    throw new AppError(
      'Career applications are temporarily unavailable because private resume storage is not configured.',
      503,
      'RESUME_STORAGE_UNAVAILABLE'
    );
  }

  async getObject(): Promise<DownloadedResumeObject> {
    throw new AppError(
      'Resume download is unavailable because private resume storage is not configured.',
      503,
      'RESUME_STORAGE_UNAVAILABLE'
    );
  }

  async deleteObject(): Promise<void> {
    return;
  }
}

export class MemoryTestResumeStorageProvider implements ResumeStorageProvider {
  readonly name: ResumeStorageProviderName = 'memory-test';
  private readonly store = new Map<string, Buffer>();

  isAvailable(): boolean {
    return env.NODE_ENV === 'test';
  }

  private assertTestOnly(): void {
    if (env.NODE_ENV !== 'test') {
      throw new AppError(
        'Test storage provider cannot be used outside test environments.',
        503,
        'RESUME_STORAGE_UNAVAILABLE'
      );
    }
  }

  async putObject(params: { careerId: string; file: ValidatedPdfUpload }): Promise<StoredResumeObject> {
    this.assertTestOnly();
    const objectKey = generatePrivateObjectKey(params.careerId);
    this.store.set(objectKey, Buffer.from(params.file.buffer));

    return {
      provider: 'memory-test',
      objectKey,
      originalFilename: params.file.originalFilename,
      mimeType: params.file.mimeType,
      sizeBytes: params.file.sizeBytes,
      sha256: params.file.sha256,
      uploadedAt: new Date(),
    };
  }

  async getObject(objectKey: string): Promise<DownloadedResumeObject> {
    this.assertTestOnly();
    const data = this.store.get(objectKey);
    if (!data) {
      throw AppError.notFound('Resume object could not be located in private storage');
    }
    return {
      buffer: Buffer.from(data),
      contentType: 'application/pdf',
      sizeBytes: data.length,
    };
  }

  async deleteObject(objectKey: string): Promise<void> {
    this.assertTestOnly();
    this.store.delete(objectKey);
  }

  clear(): void {
    this.store.clear();
  }

  hasObject(objectKey: string): boolean {
    return this.store.has(objectKey);
  }
}

function sha256Hex(data: Buffer | string): string {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return crypto.createHmac('sha256', key).update(data).digest();
}

function encodeRfc3986Path(rawPath: string): string {
  return rawPath
    .split('/')
    .map((segment) => encodeURIComponent(segment).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`))
    .join('/');
}

export interface R2StorageConfig {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucketName: string;
}

/**
 * Private Cloudflare R2 object-storage client using S3-compatible AWS Signature Version 4.
 * All requests run strictly server-side; zero public CDN URLs are created or returned.
 */
const STREAM_CANCEL_BOUND_MS = 50;

async function cancelStreamSafely(cancelFn: (() => Promise<unknown>) | undefined): Promise<void> {
  if (!cancelFn) return;
  try {
    await Promise.race([
      cancelFn().catch(() => undefined),
      new Promise<void>((resolve) => setTimeout(resolve, STREAM_CANCEL_BOUND_MS)),
    ]);
  } catch {
    // Cleanup failures must never mask original storage errors
  }
}

export class R2S3ResumeStorageProvider implements ResumeStorageProvider {
  readonly name: ResumeStorageProviderName = 'r2';
  private readonly configOverride?: R2StorageConfig;

  constructor(configOverride?: R2StorageConfig) {
    this.configOverride = configOverride;
  }

  private getConfig(): R2StorageConfig {
    if (this.configOverride) return this.configOverride;
    return {
      accountId: env.R2_ACCOUNT_ID,
      accessKeyId: env.R2_ACCESS_KEY_ID,
      secretAccessKey: env.R2_SECRET_ACCESS_KEY,
      bucketName: env.R2_BUCKET_NAME,
    };
  }

  isAvailable(): boolean {
    const cfg = this.getConfig();
    return Boolean(cfg.accountId && cfg.accessKeyId && cfg.secretAccessKey && cfg.bucketName);
  }

  private buildSignedHeaders(params: {
    method: 'PUT' | 'GET' | 'DELETE';
    objectKey: string;
    payload: Buffer;
    contentType?: string;
    contentDisposition?: string;
  }): { url: string; headers: Record<string, string> } {
    const cfg = this.getConfig();
    const host = `${cfg.accountId}.r2.cloudflarestorage.com`;
    const canonicalUri = encodeRfc3986Path(`/${cfg.bucketName}/${params.objectKey}`);
    const url = `https://${host}${canonicalUri}`;

    const now = new Date();
    const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
    const dateStamp = amzDate.slice(0, 8);
    const region = 'auto';
    const service = 's3';

    const payloadHash = sha256Hex(params.payload);
    const headersToSign: Record<string, string> = {
      host,
      'x-amz-content-sha256': payloadHash,
      'x-amz-date': amzDate,
    };

    if (params.contentType) {
      headersToSign['content-type'] = params.contentType;
    }
    if (params.contentDisposition) {
      headersToSign['content-disposition'] = params.contentDisposition;
    }

    const sortedHeaderNames = Object.keys(headersToSign).sort();
    const canonicalHeaders = sortedHeaderNames.map((k) => `${k}:${headersToSign[k]}\n`).join('');
    const signedHeaders = sortedHeaderNames.join(';');

    const canonicalRequest = [
      params.method,
      canonicalUri,
      '',
      canonicalHeaders,
      signedHeaders,
      payloadHash,
    ].join('\n');

    const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;
    const stringToSign = [
      'AWS4-HMAC-SHA256',
      amzDate,
      credentialScope,
      sha256Hex(canonicalRequest),
    ].join('\n');

    const kDate = hmacSha256(`AWS4${cfg.secretAccessKey}`, dateStamp);
    const kRegion = hmacSha256(kDate, region);
    const kService = hmacSha256(kRegion, service);
    const kSigning = hmacSha256(kService, 'aws4_request');
    const signature = crypto.createHmac('sha256', kSigning).update(stringToSign).digest('hex');

    const authorization = `AWS4-HMAC-SHA256 Credential=${cfg.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

    const headers: Record<string, string> = {
      ...headersToSign,
      Authorization: authorization,
    };

    return { url, headers };
  }

  async putObject(params: { careerId: string; file: ValidatedPdfUpload }): Promise<StoredResumeObject> {
    if (!this.isAvailable()) {
      throw new AppError(
        'Private resume storage credentials are incomplete.',
        503,
        'RESUME_STORAGE_UNAVAILABLE'
      );
    }

    const objectKey = generatePrivateObjectKey(params.careerId);
    const { url, headers } = this.buildSignedHeaders({
      method: 'PUT',
      objectKey,
      payload: params.file.buffer,
      contentType: 'application/pdf',
      contentDisposition: `attachment; filename="${params.file.originalFilename}"`,
    });

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), STORAGE_REQUEST_TIMEOUT_MS);

    try {
      const response = await fetch(url, {
        method: 'PUT',
        headers: {
          ...headers,
          'Content-Length': String(params.file.sizeBytes),
        },
        body: new Uint8Array(params.file.buffer),
        signal: controller.signal,
      });

      if (!response.ok) {
        logger.error(`[RESUME STORAGE]: PutObject failed with HTTP ${response.status} for key=${objectKey}`);
        throw new AppError(
          'Failed to store resume securely. Please try again later.',
          503,
          'RESUME_STORAGE_FAILED'
        );
      }

      return {
        provider: 'r2',
        objectKey,
        originalFilename: params.file.originalFilename,
        mimeType: params.file.mimeType,
        sizeBytes: params.file.sizeBytes,
        sha256: params.file.sha256,
        uploadedAt: new Date(),
      };
    } catch (err) {
      if (err instanceof AppError) throw err;
      logger.error(`[RESUME STORAGE]: PutObject transport error for key=${objectKey}`, err);
      throw new AppError(
        'Private resume storage is temporarily unreachable. Please try again shortly.',
        503,
        'RESUME_STORAGE_UNAVAILABLE'
      );
    } finally {
      clearTimeout(timeout);
    }
  }

  async getObject(
    objectKey: string,
    options?: { signal?: AbortSignal }
  ): Promise<DownloadedResumeObject> {
    if (!this.isAvailable()) {
      throw new AppError(
        'Private resume storage credentials are incomplete.',
        503,
        'RESUME_STORAGE_UNAVAILABLE'
      );
    }

    if (options?.signal?.aborted) {
      throw new AppError(
        'Resume download aborted by caller.',
        499,
        'RESUME_DOWNLOAD_ABORTED'
      );
    }

    const { url, headers } = this.buildSignedHeaders({
      method: 'GET',
      objectKey,
      payload: Buffer.alloc(0),
    });

    const controller = new AbortController();
    const onExternalAbort = () => controller.abort();
    options?.signal?.addEventListener('abort', onExternalAbort, { once: true });
    const timeout = setTimeout(() => controller.abort(), STORAGE_REQUEST_TIMEOUT_MS);

    try {
      const response = await fetch(url, {
        method: 'GET',
        headers,
        signal: controller.signal,
      });

      if (response.status === 404) {
        await cancelStreamSafely(() => response.body?.cancel?.() as Promise<unknown>);
        throw AppError.notFound('Resume object could not be found in private storage');
      }

      if (!response.ok) {
        logger.error(`[RESUME STORAGE]: GetObject failed with HTTP ${response.status} for key=${objectKey}`);
        await cancelStreamSafely(() => response.body?.cancel?.() as Promise<unknown>);
        throw new AppError(
          'Unable to retrieve resume document at this time.',
          503,
          'RESUME_STORAGE_FAILED'
        );
      }

      const contentLengthHeader = response.headers?.get?.('content-length');
      if (contentLengthHeader !== null && contentLengthHeader !== undefined) {
        const trimmedLength = contentLengthHeader.trim();
        if (!/^\d+$/.test(trimmedLength)) {
          await cancelStreamSafely(() => response.body?.cancel?.() as Promise<unknown>);
          throw new AppError(
            'Stored resume object returned malformed Content-Length metadata.',
            502,
            'RESUME_STORAGE_FAILED'
          );
        }
        const declaredSize = Number(trimmedLength);
        if (!Number.isSafeInteger(declaredSize) || declaredSize <= 0 || declaredSize > MAX_RESUME_DOWNLOAD_BYTES) {
          logger.error(`[RESUME STORAGE]: GetObject aborted because declared size ${declaredSize} is out of bounds`);
          await cancelStreamSafely(() => response.body?.cancel?.() as Promise<unknown>);
          throw new AppError(
            'Stored resume object exceeds safe download size bounds.',
            502,
            'RESUME_STORAGE_FAILED'
          );
        }
      }

      if (!response.body || typeof response.body.getReader !== 'function') {
        throw new AppError(
          'Retrieved resume object is empty or unstreamable.',
          502,
          'RESUME_STORAGE_FAILED'
        );
      }

      const reader = response.body.getReader();
      const chunks: Uint8Array[] = [];
      let totalBytes = 0;
      let streamCompleted = false;

      type StreamChunkResult = Awaited<ReturnType<typeof reader.read>>;
      const readChunkWithAbort = async (): Promise<StreamChunkResult> => {
        if (controller.signal.aborted) {
          throw new Error('Resume stream aborted by deadline or caller');
        }
        return new Promise<StreamChunkResult>((resolve, reject) => {
          const onAbort = () => {
            reject(new Error('Resume stream aborted by deadline or caller'));
          };
          controller.signal.addEventListener('abort', onAbort, { once: true });
          reader.read().then(
            (resChunk) => {
              controller.signal.removeEventListener('abort', onAbort);
              resolve(resChunk);
            },
            (err) => {
              controller.signal.removeEventListener('abort', onAbort);
              reject(err);
            }
          );
        });
      };

      try {
        for (
          let readResult = await readChunkWithAbort();
          !readResult.done;
          readResult = await readChunkWithAbort()
        ) {
          const value = readResult.value;
          if (!value || value.byteLength === 0) continue;

          totalBytes += value.byteLength;
          if (totalBytes > MAX_RESUME_DOWNLOAD_BYTES) {
            await cancelStreamSafely(() => reader.cancel());
            controller.abort();
            throw new AppError(
              'Retrieved resume object exceeds safe download bounds.',
              502,
              'RESUME_STORAGE_FAILED'
            );
          }
          chunks.push(value);
        }
        streamCompleted = true;
      } finally {
        if (!streamCompleted) {
          await cancelStreamSafely(() => reader.cancel());
        }
        try {
          reader.releaseLock();
        } catch {
          // ignore already-released reader lock
        }
      }

      const buffer = Buffer.concat(chunks, totalBytes);
      if (buffer.length === 0 || buffer.length > MAX_RESUME_DOWNLOAD_BYTES) {
        throw new AppError(
          'Retrieved resume object is empty or exceeds safe download bounds.',
          502,
          'RESUME_STORAGE_FAILED'
        );
      }
      return {
        buffer,
        contentType: 'application/pdf',
        sizeBytes: buffer.length,
      };
    } catch (err) {
      if (err instanceof AppError) throw err;
      logger.error(`[RESUME STORAGE]: GetObject transport error for key=${objectKey}`, err);
      throw new AppError(
        'Private resume storage is temporarily unreachable.',
        503,
        'RESUME_STORAGE_UNAVAILABLE'
      );
    } finally {
      clearTimeout(timeout);
      options?.signal?.removeEventListener('abort', onExternalAbort);
    }
  }

  async deleteObject(objectKey: string): Promise<void> {
    if (!this.isAvailable()) {
      throw new AppError(
        'Private resume storage credentials are incomplete.',
        503,
        'RESUME_STORAGE_UNAVAILABLE'
      );
    }

    const { url, headers } = this.buildSignedHeaders({
      method: 'DELETE',
      objectKey,
      payload: Buffer.alloc(0),
    });

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), STORAGE_REQUEST_TIMEOUT_MS);

    try {
      const response = await fetch(url, {
        method: 'DELETE',
        headers,
        signal: controller.signal,
      });

      if (!response.ok && response.status !== 404) {
        logger.warn(`[RESUME STORAGE]: DeleteObject failed with HTTP ${response.status} for key=${objectKey}`);
        throw new AppError('Failed to remove private resume object', 503, 'RESUME_STORAGE_DELETE_FAILED');
      }
    } catch (err) {
      if (err instanceof AppError) throw err;
      logger.error(`[RESUME STORAGE]: DeleteObject transport error for key=${objectKey}`, err);
      throw new AppError(
        'Private resume storage is temporarily unreachable during deletion.',
        503,
        'RESUME_STORAGE_UNAVAILABLE'
      );
    } finally {
      clearTimeout(timeout);
    }
  }
}

class ResumeStorageService {
  private readonly disabledProvider = new DisabledResumeStorageProvider();
  private readonly memoryProvider = new MemoryTestResumeStorageProvider();
  private readonly r2Provider = new R2S3ResumeStorageProvider();
  private overrideProvider: ResumeStorageProvider | null = null;

  setProviderOverrideForTest(provider: ResumeStorageProvider | null): void {
    if (env.NODE_ENV !== 'test') {
      throw new Error('Storage provider override is strictly permitted only in test mode');
    }
    this.overrideProvider = provider;
  }

  getActiveProvider(): ResumeStorageProvider {
    if (this.overrideProvider && env.NODE_ENV === 'test') {
      return this.overrideProvider;
    }

    if (env.RESUME_STORAGE_PROVIDER === 'r2') {
      return this.r2Provider;
    }

    if (env.RESUME_STORAGE_PROVIDER === 'memory-test' && env.NODE_ENV === 'test') {
      return this.memoryProvider;
    }

    return this.disabledProvider;
  }

  getTestMemoryProvider(): MemoryTestResumeStorageProvider {
    return this.memoryProvider;
  }
}

export const resumeStorageService = new ResumeStorageService();
