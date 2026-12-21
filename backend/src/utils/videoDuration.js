import fs from 'node:fs/promises';

const MIN_DURATION_SECONDS = 1;
const MAX_DURATION_SECONDS = 3600;
const MAX_BOX_DEPTH = 4;

function clampDurationSeconds(rawSeconds) {
  if (!Number.isFinite(rawSeconds) || rawSeconds <= 0) {
    return null;
  }
  return Math.min(MAX_DURATION_SECONDS, Math.max(MIN_DURATION_SECONDS, Math.round(rawSeconds)));
}

async function readRange(fh, offset, length) {
  const buf = Buffer.alloc(length);
  const { bytesRead } = await fh.read(buf, 0, length, offset);
  return buf.subarray(0, bytesRead);
}

/**
 * Walks ISO BMFF (MP4 / MOV) boxes on disk via seek reads so large video files
 * (including `moov` placed after `mdat`) are never buffered into memory.
 */
async function parseMp4MovDuration(fh, fileSize, start = 0, end = fileSize, depth = 0) {
  if (depth > MAX_BOX_DEPTH) return null;
  let offset = start;

  while (offset + 8 <= end) {
    const header = await readRange(fh, offset, 16);
    if (header.length < 8) break;

    let boxSize = header.readUInt32BE(0);
    const boxType = header.toString('ascii', 4, 8);
    let headerSize = 8;

    if (boxSize === 1) {
      if (header.length < 16) break;
      const largeSize = header.readBigUInt64BE(8);
      if (largeSize > BigInt(Number.MAX_SAFE_INTEGER)) break;
      boxSize = Number(largeSize);
      headerSize = 16;
    } else if (boxSize === 0) {
      boxSize = end - offset;
    }

    if (boxSize < headerSize || offset + boxSize > end) {
      break;
    }

    const payloadStart = offset + headerSize;
    const payloadEnd = offset + boxSize;

    if (boxType === 'mvhd') {
      const payloadLen = Math.min(payloadEnd - payloadStart, 64);
      if (payloadLen < 24) return null;
      const mvhd = await readRange(fh, payloadStart, payloadLen);
      const version = mvhd.readUInt8(0);
      if (version === 0 && mvhd.length >= 20) {
        const timescale = mvhd.readUInt32BE(12);
        const duration = mvhd.readUInt32BE(16);
        if (timescale > 0 && duration > 0) {
          return duration / timescale;
        }
      } else if (version === 1 && mvhd.length >= 32) {
        const timescale = mvhd.readUInt32BE(20);
        const duration = mvhd.readBigUInt64BE(24);
        if (timescale > 0 && duration > 0n) {
          return Number(duration) / timescale;
        }
      }
      return null;
    }

    if (boxType === 'moov') {
      const found = await parseMp4MovDuration(fh, fileSize, payloadStart, payloadEnd, depth + 1);
      if (found !== null) return found;
    }

    offset = payloadEnd;
  }

  return null;
}

function readEbmlId(buf, pos) {
  if (pos >= buf.length) return null;
  const first = buf[pos];
  let len = 1;
  let mask = 0x80;
  while (len <= 4 && (first & mask) === 0) {
    mask >>= 1;
    len += 1;
  }
  if (len > 4 || pos + len > buf.length) return null;
  let id = 0;
  for (let i = 0; i < len; i += 1) {
    id = id * 256 + buf[pos + i];
  }
  return { id, len };
}

function readEbmlSize(buf, pos) {
  if (pos >= buf.length) return null;
  const first = buf[pos];
  let len = 1;
  let mask = 0x80;
  while (len <= 8 && (first & mask) === 0) {
    mask >>= 1;
    len += 1;
  }
  if (len > 8 || pos + len > buf.length) return null;
  let value = first & (mask - 1);
  let allOnes = value === mask - 1;
  for (let i = 1; i < len; i += 1) {
    value = value * 256 + buf[pos + i];
    if (buf[pos + i] !== 0xff) {
      allOnes = false;
    }
  }
  return { size: allOnes ? null : value, len };
}

function readEbmlUint(buf, pos, len) {
  let value = 0;
  for (let i = 0; i < len; i += 1) {
    value = value * 256 + buf[pos + i];
  }
  return value;
}

/**
 * Walks WebM/Matroska EBML top-level elements on disk via seek reads to read
 * Segment -> Info -> TimestampScale and Duration without buffering the file into RAM.
 */
async function parseWebmDuration(fh, fileSize) {
  let pos = 0;

  // Read EBML header (0x1A45DFA3)
  const ebmlProbe = await readRange(fh, pos, Math.min(fileSize, 32));
  const ebmlHeader = readEbmlId(ebmlProbe, 0);
  if (!ebmlHeader || ebmlHeader.id !== 0x1a45dfa3) return null;
  const ebmlSize = readEbmlSize(ebmlProbe, ebmlHeader.len);
  if (!ebmlSize || ebmlSize.size === null) return null;
  pos += ebmlHeader.len + ebmlSize.len + ebmlSize.size;

  // Enter Segment (0x18538067)
  const segProbe = await readRange(fh, pos, Math.min(Math.max(0, fileSize - pos), 32));
  const segId = readEbmlId(segProbe, 0);
  if (!segId || segId.id !== 0x18538067) return null;
  const segSize = readEbmlSize(segProbe, segId.len);
  if (!segSize) return null;
  pos += segId.len + segSize.len;

  const segEnd = segSize.size !== null ? Math.min(fileSize, pos + segSize.size) : fileSize;

  while (pos + 2 <= segEnd) {
    const elProbe = await readRange(fh, pos, Math.min(segEnd - pos, 32));
    const elId = readEbmlId(elProbe, 0);
    if (!elId) break;
    const elSize = readEbmlSize(elProbe, elId.len);
    if (!elSize || elSize.size === null) break;
    const dataStart = pos + elId.len + elSize.len;
    const dataEnd = dataStart + elSize.size;
    if (dataEnd > segEnd) break;

    if (elId.id === 0x1549a966 && elSize.size <= 1024 * 1024) {
      // Info element — read only this element
      const infoBuf = await readRange(fh, dataStart, elSize.size);
      let infoPos = 0;
      let timestampScale = 1_000_000; // default 1ms in nanoseconds
      let durationUnits = null;

      while (infoPos < infoBuf.length) {
        const subId = readEbmlId(infoBuf, infoPos);
        if (!subId) break;
        const subSize = readEbmlSize(infoBuf, infoPos + subId.len);
        if (!subSize || subSize.size === null) break;
        const subDataStart = infoPos + subId.len + subSize.len;
        const subDataEnd = subDataStart + subSize.size;
        if (subDataEnd > infoBuf.length) break;

        if (subId.id === 0x2ad7b1 && subSize.size > 0 && subSize.size <= 8) {
          timestampScale = readEbmlUint(infoBuf, subDataStart, subSize.size);
        } else if (subId.id === 0x4489) {
          if (subSize.size === 4) {
            durationUnits = infoBuf.readFloatBE(subDataStart);
          } else if (subSize.size === 8) {
            durationUnits = infoBuf.readDoubleBE(subDataStart);
          }
        }
        infoPos = subDataEnd;
      }

      if (timestampScale > 0 && Number.isFinite(durationUnits) && durationUnits > 0) {
        return (durationUnits * timestampScale) / 1_000_000_000;
      }
      return null;
    }

    pos = dataEnd;
  }

  return null;
}

/**
 * Extracts actual playback duration (seconds) from a video file on disk without
 * requiring external ffprobe binaries or buffering large media files in RAM.
 */
export async function extractVideoDurationFromFile(filePath, mimeType = '') {
  if (!filePath) {
    return { durationSeconds: null, durationExact: null, detected: false, format: 'unknown' };
  }

  let fh;
  try {
    fh = await fs.open(filePath, 'r');
    const stat = await fh.stat();
    if (!stat.isFile() || stat.size < 12) {
      return { durationSeconds: null, durationExact: null, detected: false, format: 'unknown' };
    }

    const probe = await readRange(fh, 0, 12);
    const isWebm =
      mimeType === 'video/webm' ||
      (probe.length >= 4 &&
        probe[0] === 0x1a &&
        probe[1] === 0x45 &&
        probe[2] === 0xdf &&
        probe[3] === 0xa3);

    const rawSeconds = isWebm
      ? await parseWebmDuration(fh, stat.size)
      : await parseMp4MovDuration(fh, stat.size);

    const rounded = clampDurationSeconds(rawSeconds);
    if (rounded === null) {
      return { durationSeconds: null, durationExact: null, detected: false, format: isWebm ? 'webm' : 'mp4_mov' };
    }

    return {
      durationSeconds: rounded,
      durationExact: Number(rawSeconds.toFixed(3)),
      detected: true,
      format: isWebm ? 'webm' : 'mp4_mov',
    };
  } catch {
    return { durationSeconds: null, durationExact: null, detected: false, format: 'unknown' };
  } finally {
    await fh?.close().catch(() => {});
  }
}
