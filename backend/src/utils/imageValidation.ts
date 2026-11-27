import crypto from 'crypto';
import path from 'path';
import { AppError } from './appError';

export const MAX_MEDIA_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MiB
export const MAX_IMAGE_DIMENSION = 4096;
export const MAX_IMAGE_PIXELS = 16_777_216; // 4096 x 4096 decompression-bomb cap

export type SupportedImageFormat = 'jpg' | 'png' | 'webp';
export type SupportedImageMimeType = 'image/jpeg' | 'image/png' | 'image/webp';

export interface ValidatedPublicImageUpload {
  buffer: Buffer;
  originalFilename: string;
  mimeType: SupportedImageMimeType;
  format: SupportedImageFormat;
  bytes: number;
  width: number;
  height: number;
  checksumSha256: string;
}

const MIME_TO_FORMAT: Record<string, SupportedImageFormat> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/pjpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

const EXT_TO_FORMAT: Record<string, SupportedImageFormat> = {
  '.jpg': 'jpg',
  '.jpeg': 'jpg',
  '.png': 'png',
  '.webp': 'webp',
};

const FORMAT_TO_MIME: Record<SupportedImageFormat, SupportedImageMimeType> = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

/**
 * Sanitizes client-supplied filenames against path traversal, NUL bytes, and control characters.
 * Normalizes the extension to the detected format (`.jpg`, `.png`, `.webp`).
 */
export function sanitizeImageFilename(
  rawName: string | undefined,
  canonicalFormat: SupportedImageFormat = 'jpg'
): string {
  const baseName = path.posix.basename((rawName || `asset.${canonicalFormat}`).replace(/\\/g, '/'));
  const stripped = baseName
    .replace(/[\r\n\0"']/g, '')
    .replace(/[^a-zA-Z0-9._ -]/g, '_')
    .replace(/\.{2,}/g, '.')
    .replace(/^\.+/, '')
    .trim();

  const rawStem = stripped.replace(/\.[^.]+$/, '').replace(/[._-]+$/, '');
  const stem = (rawStem || 'media-asset').slice(0, 110);
  const ext = canonicalFormat === 'jpg' ? '.jpg' : `.${canonicalFormat}`;
  return `${stem}${ext}`;
}

function rejectDangerousPrefixOrPolyglot(buffer: Buffer): void {
  const head4 = buffer.subarray(0, 4);
  if (
    (head4[0] === 0x4d && head4[1] === 0x5a) || // MZ (PE/EXE)
    (head4[0] === 0x50 && head4[1] === 0x4b && head4[2] === 0x03 && head4[3] === 0x04) || // PK (ZIP/JAR/DOCX)
    (head4[0] === 0x7f && head4[1] === 0x45 && head4[2] === 0x4c && head4[3] === 0x46) || // ELF
    (head4[0] === 0x25 && head4[1] === 0x50 && head4[2] === 0x44 && head4[3] === 0x46) || // %PDF
    (head4[0] === 0x47 && head4[1] === 0x49 && head4[2] === 0x46 && head4[3] === 0x38) // GIF8
  ) {
    throw new AppError(
      'Uploaded file signature is not an accepted JPEG, PNG, or WebP image.',
      422,
      'INVALID_IMAGE_SIGNATURE'
    );
  }

  const headAscii = buffer.subarray(0, 512).toString('utf8').toLowerCase();
  if (
    /<svg[\s>]/i.test(headAscii) ||
    /<!doctype\s+html/i.test(headAscii) ||
    /<html[\s>]/i.test(headAscii) ||
    /<script[\s>]/i.test(headAscii) ||
    /<\?xml/i.test(headAscii) ||
    /<\?php/i.test(headAscii)
  ) {
    throw new AppError(
      'SVG, HTML, XML, and script-bearing image payloads are strictly rejected.',
      422,
      'UNSUPPORTED_IMAGE_FORMAT'
    );
  }
}

function parsePngDimensions(buffer: Buffer): { width: number; height: number } {
  const pngMagic = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (buffer.length < 45) {
    throw new AppError('Corrupt or truncated PNG image.', 422, 'INVALID_IMAGE_SIGNATURE');
  }
  for (let i = 0; i < pngMagic.length; i += 1) {
    if (buffer[i] !== pngMagic[i]) {
      throw new AppError('File signature does not match a valid PNG image.', 422, 'INVALID_IMAGE_SIGNATURE');
    }
  }

  const ihdrLen = buffer.readUInt32BE(8);
  const ihdrType = buffer.subarray(12, 16).toString('ascii');
  if (ihdrType !== 'IHDR' || ihdrLen !== 13) {
    throw new AppError('PNG file is missing a valid IHDR header.', 422, 'INVALID_IMAGE_SIGNATURE');
  }

  const width = buffer.readUInt32BE(16);
  const height = buffer.readUInt32BE(20);
  const bitDepth = buffer[24];
  const colorType = buffer[25];
  const validBitDepths = new Set([1, 2, 4, 8, 16]);
  const validColorTypes = new Set([0, 2, 3, 4, 6]);
  if (!validBitDepths.has(bitDepth) || !validColorTypes.has(colorType)) {
    throw new AppError('PNG header contains unsupported color parameters.', 422, 'INVALID_IMAGE_SIGNATURE');
  }

  // Walk PNG chunks safely to reject animated APNG (`acTL`) and require `IDAT` + `IEND`
  let offset = 8;
  let seenIdat = false;
  let seenIend = false;
  let chunkCount = 0;

  while (offset + 12 <= buffer.length && chunkCount < 10000) {
    chunkCount += 1;
    const length = buffer.readUInt32BE(offset);
    const type = buffer.subarray(offset + 4, offset + 8).toString('ascii');
    const nextOffset = offset + 12 + length;

    if (nextOffset > buffer.length) {
      throw new AppError('PNG chunk structure is truncated or malformed.', 422, 'INVALID_IMAGE_SIGNATURE');
    }

    if (type === 'acTL') {
      throw new AppError(
        'Animated PNG (APNG) files are not permitted. Upload a static PNG image.',
        422,
        'ANIMATED_IMAGE_REJECTED'
      );
    }
    if (type === 'IDAT' && length > 0) {
      seenIdat = true;
    }
    if (type === 'IEND') {
      if (length !== 0) {
        throw new AppError('PNG IEND trailer is malformed.', 422, 'INVALID_IMAGE_SIGNATURE');
      }
      const trailingBytes = buffer.length - (offset + 12);
      if (trailingBytes > 16) {
        throw new AppError('PNG contains unexpected trailing payload data after IEND.', 422, 'INVALID_IMAGE_SIGNATURE');
      }
      seenIend = true;
      break;
    }

    offset = nextOffset;
  }

  if (!seenIdat || !seenIend) {
    throw new AppError('PNG image is incomplete or missing required image chunks.', 422, 'INVALID_IMAGE_SIGNATURE');
  }

  return { width, height };
}

function parseJpegDimensions(buffer: Buffer): { width: number; height: number } {
  if (buffer.length < 16 || buffer[0] !== 0xff || buffer[1] !== 0xd8) {
    throw new AppError('File signature does not match a valid JPEG image.', 422, 'INVALID_IMAGE_SIGNATURE');
  }

  // Require EOI marker (`FF D9`) in tail bytes (allow trailing padding check conservatively)
  let foundEoi = false;
  for (let i = buffer.length - 2; i >= Math.max(2, buffer.length - 128); i -= 1) {
    if (buffer[i] === 0xff && buffer[i + 1] === 0xd9) {
      foundEoi = true;
      break;
    }
  }
  if (!foundEoi) {
    throw new AppError('JPEG file is truncated or missing its EOI end marker.', 422, 'INVALID_IMAGE_SIGNATURE');
  }

  let offset = 2;
  let markerSteps = 0;

  while (offset + 4 <= buffer.length && markerSteps < 10000) {
    markerSteps += 1;
    // Scan past fill bytes `FF`
    while (offset < buffer.length && buffer[offset] === 0xff) {
      offset += 1;
    }
    if (offset >= buffer.length) break;

    const marker = buffer[offset];
    offset += 1;

    // Standalone markers without length field (RSTn, TEM, SOI, EOI)
    if (marker === 0x00 || marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      continue;
    }
    if (marker === 0xd9) {
      break;
    }

    if (offset + 2 > buffer.length) {
      throw new AppError('Corrupt JPEG marker length.', 422, 'INVALID_IMAGE_SIGNATURE');
    }

    const segmentLength = buffer.readUInt16BE(offset);
    if (segmentLength < 2 || offset + segmentLength > buffer.length) {
      throw new AppError('JPEG segment extends past end of file.', 422, 'INVALID_IMAGE_SIGNATURE');
    }

    // SOF0..SOF3, SOF5..SOF7, SOF9..SOF11, SOF13..SOF15 contain dimensions
    const isSof =
      marker >= 0xc0 &&
      marker <= 0xcf &&
      marker !== 0xc4 &&
      marker !== 0xc8 &&
      marker !== 0xcc;

    if (isSof) {
      if (segmentLength < 8 || offset + 7 >= buffer.length) {
        throw new AppError('Malformed JPEG SOF frame header.', 422, 'INVALID_IMAGE_SIGNATURE');
      }
      const precision = buffer[offset + 2];
      const height = buffer.readUInt16BE(offset + 3);
      const width = buffer.readUInt16BE(offset + 5);
      const components = buffer[offset + 7];
      if (![8, 12, 16].includes(precision) || ![1, 3, 4].includes(components)) {
        throw new AppError('JPEG header contains invalid image channel configuration.', 422, 'INVALID_IMAGE_SIGNATURE');
      }
      return { width, height };
    }

    // SOS (`0xDA`) starts entropy-coded scan data; SOF always precedes SOS in valid JPEG
    if (marker === 0xda) {
      break;
    }

    offset += segmentLength;
  }

  throw new AppError('JPEG file is missing a valid frame dimension header.', 422, 'INVALID_IMAGE_SIGNATURE');
}

function parseWebpDimensions(buffer: Buffer): { width: number; height: number } {
  if (
    buffer.length < 28 ||
    buffer.subarray(0, 4).toString('ascii') !== 'RIFF' ||
    buffer.subarray(8, 12).toString('ascii') !== 'WEBP'
  ) {
    throw new AppError('File signature does not match a valid WebP image.', 422, 'INVALID_IMAGE_SIGNATURE');
  }

  const declaredRiffSize = buffer.readUInt32LE(4);
  if (declaredRiffSize < 12 || declaredRiffSize + 8 > buffer.length + 1) {
    throw new AppError('WebP container size is corrupt or truncated.', 422, 'INVALID_IMAGE_SIGNATURE');
  }

  let offset = 12;
  let parsedDimensions: { width: number; height: number } | null = null;
  let chunkCount = 0;

  while (offset + 8 <= buffer.length && chunkCount < 1000) {
    chunkCount += 1;
    const chunkId = buffer.subarray(offset, offset + 4).toString('ascii');
    const chunkSize = buffer.readUInt32LE(offset + 4);
    const dataOffset = offset + 8;
    const paddedSize = chunkSize + (chunkSize % 2);
    const nextOffset = dataOffset + paddedSize;

    if (dataOffset + chunkSize > buffer.length) {
      throw new AppError('WebP chunk is truncated.', 422, 'INVALID_IMAGE_SIGNATURE');
    }

    if (chunkId === 'ANIM' || chunkId === 'ANMF') {
      throw new AppError(
        'Animated WebP images are not permitted. Upload a static WebP image.',
        422,
        'ANIMATED_IMAGE_REJECTED'
      );
    }

    if (chunkId === 'VP8X') {
      if (chunkSize < 10) {
        throw new AppError('Malformed WebP VP8X header.', 422, 'INVALID_IMAGE_SIGNATURE');
      }
      const flags = buffer[dataOffset];
      // Bit 1 (0x02) indicates animated WebP
      if ((flags & 0x02) !== 0) {
        throw new AppError(
          'Animated WebP images are not permitted. Upload a static WebP image.',
          422,
          'ANIMATED_IMAGE_REJECTED'
        );
      }
      const width = 1 + (buffer[dataOffset + 4] | (buffer[dataOffset + 5] << 8) | (buffer[dataOffset + 6] << 16));
      const height = 1 + (buffer[dataOffset + 7] | (buffer[dataOffset + 8] << 8) | (buffer[dataOffset + 9] << 16));
      parsedDimensions = { width, height };
    } else if (chunkId === 'VP8 ' && !parsedDimensions) {
      if (chunkSize < 10) {
        throw new AppError('Malformed WebP VP8 frame.', 422, 'INVALID_IMAGE_SIGNATURE');
      }
      // Key frame start code 9D 01 2A at dataOffset + 3..5
      if (buffer[dataOffset + 3] !== 0x9d || buffer[dataOffset + 4] !== 0x01 || buffer[dataOffset + 5] !== 0x2a) {
        throw new AppError('Invalid WebP VP8 keyframe signature.', 422, 'INVALID_IMAGE_SIGNATURE');
      }
      const width = buffer.readUInt16LE(dataOffset + 6) & 0x3fff;
      const height = buffer.readUInt16LE(dataOffset + 8) & 0x3fff;
      parsedDimensions = { width, height };
    } else if (chunkId === 'VP8L' && !parsedDimensions) {
      if (chunkSize < 5 || buffer[dataOffset] !== 0x2f) {
        throw new AppError('Malformed WebP VP8L header.', 422, 'INVALID_IMAGE_SIGNATURE');
      }
      const bits = buffer.readUInt32LE(dataOffset + 1);
      const width = (bits & 0x3fff) + 1;
      const height = ((bits >> 14) & 0x3fff) + 1;
      parsedDimensions = { width, height };
    }

    if (nextOffset <= offset) break;
    offset = nextOffset;
  }

  if (!parsedDimensions) {
    throw new AppError('WebP file is missing readable image dimension headers.', 422, 'INVALID_IMAGE_SIGNATURE');
  }

  return parsedDimensions;
}

function detectActualImageFormat(buffer: Buffer): SupportedImageFormat | null {
  if (buffer.length >= 8) {
    if (
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47 &&
      buffer[4] === 0x0d &&
      buffer[5] === 0x0a &&
      buffer[6] === 0x1a &&
      buffer[7] === 0x0a
    ) {
      return 'png';
    }
  }

  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'jpg';
  }

  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'webp';
  }

  return null;
}

/**
 * Validates an uploaded public website image strictly by file bounds, filename/MIME match,
 * polyglot/SVG/HTML rejection, magic byte container verification, static (non-animated)
 * verification, and safe decompression-bomb pixel/dimension bounds.
 */
export function validateUploadedPublicImage(input: {
  originalname?: string;
  mimetype?: string;
  buffer?: Buffer;
  size?: number;
}): ValidatedPublicImageUpload {
  if (!input.buffer || input.buffer.length === 0) {
    throw new AppError('An image file is required for upload.', 422, 'IMAGE_REQUIRED');
  }

  const bytes = input.size ?? input.buffer.length;
  if (bytes <= 0 || input.buffer.length <= 0) {
    throw new AppError('Uploaded image file is empty.', 422, 'INVALID_IMAGE_FILE');
  }

  if (bytes > MAX_MEDIA_IMAGE_BYTES || input.buffer.length > MAX_MEDIA_IMAGE_BYTES) {
    throw new AppError(
      'Uploaded image exceeds the maximum allowed size of 5 MiB.',
      413,
      'IMAGE_TOO_LARGE'
    );
  }

  const rawName = (input.originalname || '').trim();
  if (!rawName || /[\0\r\n]/.test(rawName)) {
    throw new AppError('Uploaded image filename is missing or contains invalid control characters.', 422, 'INVALID_FILENAME');
  }

  const ext = path.posix.extname(rawName.replace(/\\/g, '/')).toLowerCase();
  const extFormat = EXT_TO_FORMAT[ext];
  if (!extFormat) {
    throw new AppError(
      'Unsupported image extension. Only JPEG (.jpg, .jpeg), PNG (.png), and WebP (.webp) files are accepted.',
      422,
      'UNSUPPORTED_IMAGE_FORMAT'
    );
  }

  const normalizedMime = (input.mimetype || '').toLowerCase().trim();
  const mimeFormat = MIME_TO_FORMAT[normalizedMime];
  if (!mimeFormat) {
    throw new AppError(
      'Unsupported image MIME type. Only image/jpeg, image/png, and image/webp are accepted.',
      422,
      'UNSUPPORTED_IMAGE_FORMAT'
    );
  }

  rejectDangerousPrefixOrPolyglot(input.buffer);

  const detectedFormat = detectActualImageFormat(input.buffer);
  if (!detectedFormat) {
    throw new AppError(
      'Uploaded binary content does not match a valid JPEG, PNG, or WebP image.',
      422,
      'INVALID_IMAGE_SIGNATURE'
    );
  }

  if (detectedFormat !== extFormat || detectedFormat !== mimeFormat) {
    throw new AppError(
      'Image extension, MIME type, and actual binary header do not match.',
      422,
      'IMAGE_TYPE_MISMATCH'
    );
  }

  let dimensions: { width: number; height: number };
  if (detectedFormat === 'png') {
    dimensions = parsePngDimensions(input.buffer);
  } else if (detectedFormat === 'jpg') {
    dimensions = parseJpegDimensions(input.buffer);
  } else {
    dimensions = parseWebpDimensions(input.buffer);
  }

  const { width, height } = dimensions;
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0 ||
    width > MAX_IMAGE_DIMENSION ||
    height > MAX_IMAGE_DIMENSION ||
    width * height > MAX_IMAGE_PIXELS
  ) {
    throw new AppError(
      `Image dimensions (${width}x${height}) exceed safe public media limits (max ${MAX_IMAGE_DIMENSION}px per side and ${MAX_IMAGE_PIXELS.toLocaleString()} total pixels).`,
      422,
      'IMAGE_DIMENSIONS_EXCEEDED'
    );
  }

  const checksumSha256 = crypto.createHash('sha256').update(input.buffer).digest('hex');
  const sanitizedFilename = sanitizeImageFilename(rawName, detectedFormat);

  return {
    buffer: input.buffer,
    originalFilename: sanitizedFilename,
    mimeType: FORMAT_TO_MIME[detectedFormat],
    format: detectedFormat,
    bytes: input.buffer.length,
    width,
    height,
    checksumSha256,
  };
}
