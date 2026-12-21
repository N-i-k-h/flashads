const DANGEROUS_TEXT_SIGNATURES = [
  '<svg',
  '<html',
  '<!doctype',
  '<script',
  '<?xml',
  '<?php',
  'javascript:',
];

/**
 * Inspects magic bytes of an uploaded buffer to verify true file type
 * and reject executables, scripts, SVG, HTML, and malformed files.
 */
export function detectMediaSignature(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) {
    return { valid: false, reason: 'File is empty or too small to be a valid media asset.' };
  }

  // Reject Windows PE executables (MZ), ELF binaries, ZIP/JAR/DOCX (PK), and script shebangs (#!)
  if (buffer[0] === 0x4d && buffer[1] === 0x5a) {
    return { valid: false, reason: 'Executable files are not permitted.' };
  }
  if (buffer[0] === 0x7f && buffer[1] === 0x45 && buffer[2] === 0x4c && buffer[3] === 0x46) {
    return { valid: false, reason: 'Binary executable files are not permitted.' };
  }
  if (buffer[0] === 0x50 && buffer[1] === 0x4b && (buffer[2] === 0x03 || buffer[2] === 0x05)) {
    return { valid: false, reason: 'Archive files are not permitted.' };
  }
  if (buffer[0] === 0x23 && buffer[1] === 0x21) {
    return { valid: false, reason: 'Script files are not permitted.' };
  }

  // Inspect leading text bytes for disguised HTML/SVG/XML/XSS payloads
  const headText = buffer.subarray(0, Math.min(512, buffer.length)).toString('utf8').toLowerCase().trimStart();
  for (const sig of DANGEROUS_TEXT_SIGNATURES) {
    if (headText.includes(sig)) {
      return { valid: false, reason: 'SVG, HTML, XML, and script payloads are not permitted.' };
    }
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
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
    return { valid: true, fileType: 'image', detectedMime: 'image/png' };
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { valid: true, fileType: 'image', detectedMime: 'image/jpeg' };
  }

  // GIF: GIF87a / GIF89a
  const ascii6 = buffer.subarray(0, 6).toString('ascii');
  if (ascii6 === 'GIF87a' || ascii6 === 'GIF89a') {
    return { valid: true, fileType: 'image', detectedMime: 'image/gif' };
  }

  // WEBP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { valid: true, fileType: 'image', detectedMime: 'image/webp' };
  }

  // MP4 / QuickTime MOV: ....ftyp at bytes 4..8
  if (buffer.subarray(4, 8).toString('ascii') === 'ftyp') {
    const brand = buffer.subarray(8, 12).toString('ascii');
    const isMov = brand.trim() === 'qt';
    return {
      valid: true,
      fileType: 'video',
      detectedMime: isMov ? 'video/quicktime' : 'video/mp4',
    };
  }

  // WebM / EBML: 1A 45 DF A3
  if (buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3) {
    return { valid: true, fileType: 'video', detectedMime: 'video/webm' };
  }

  return { valid: false, reason: 'File signature does not match an allowed image or video format.' };
}
