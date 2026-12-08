import fs from 'fs';
import path from 'path';
import zlib from 'zlib';

const EXCLUDED_DIRS = new Set([
  'node_modules',
  'dist',
  'dist-server',
  'data',
  '.git',
  'build',
  '.gradle',
  '.idea',
]);

const EXCLUDED_FILE_NAMES = new Set([
  '.env',
  '.env.local',
  '.env.production',
  '.DS_Store',
]);

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function isSafeArchiveFile(relPath: string, fullPath: string): boolean {
  const base = path.basename(relPath);
  if (EXCLUDED_FILE_NAMES.has(base) || base.startsWith('.env.')) return false;
  if (base.endsWith('.db') || base.endsWith('.sqlite') || base.endsWith('.sqlite3')) return false;
  const stat = fs.lstatSync(fullPath);
  if (stat.isSymbolicLink() || !stat.isFile()) return false;
  if (stat.size > 5 * 1024 * 1024) return false;
  return true;
}

function collectFiles(rootDir: string, targets: string[]): Array<{ archivePath: string; fullPath: string }> {
  const results: Array<{ archivePath: string; fullPath: string }> = [];

  const walk = (absPath: string) => {
    const rel = path.relative(rootDir, absPath).replace(/\\/g, '/');
    const base = path.basename(absPath);
    const stat = fs.lstatSync(absPath);
    if (stat.isSymbolicLink()) return;

    if (stat.isDirectory()) {
      if (EXCLUDED_DIRS.has(base) && (base !== 'data' || rel === 'data')) return;
      const entries = fs.readdirSync(absPath).sort();
      for (const entry of entries) {
        walk(path.join(absPath, entry));
      }
      return;
    }

    if (stat.isFile() && isSafeArchiveFile(rel, absPath)) {
      results.push({ archivePath: rel, fullPath: absPath });
    }
  };

  for (const target of targets) {
    const abs = path.resolve(rootDir, target);
    if (!abs.startsWith(rootDir + path.sep) && abs !== rootDir) continue;
    if (fs.existsSync(abs)) {
      walk(abs);
    }
  }

  return results;
}

const MAX_ZIP_FILES = 350;
const MAX_ZIP_TOTAL_BYTES = 40 * 1024 * 1024;

export function buildZipArchiveBuffer(rootDir: string, targets: string[]): { buffer: Buffer; fileCount: number } {
  const entries = collectFiles(rootDir, targets);
  if (entries.length > MAX_ZIP_FILES) {
    throw new Error(`Archive limit exceeded (${entries.length} > ${MAX_ZIP_FILES} files).`);
  }
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;
  let totalRawBytes = 0;

  for (const entry of entries) {
    const rawData = fs.readFileSync(entry.fullPath);
    totalRawBytes += rawData.length;
    if (totalRawBytes > MAX_ZIP_TOTAL_BYTES) {
      throw new Error('Archive total size limit exceeded.');
    }
    const compressed = zlib.deflateRawSync(rawData, { level: 6 });
    const checksum = crc32(rawData);
    const nameBuf = Buffer.from(entry.archivePath, 'utf8');

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4); // version needed
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
    localHeader.writeUInt16LE(8, 8); // DEFLATE
    localHeader.writeUInt16LE(0, 10); // mod time
    localHeader.writeUInt16LE(0x5421, 12); // mod date
    localHeader.writeUInt32LE(checksum, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(rawData.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localParts.push(localHeader, nameBuf, compressed);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4); // version made by
    centralHeader.writeUInt16LE(20, 6); // version needed
    centralHeader.writeUInt16LE(0x0800, 8); // UTF-8 filename flag
    centralHeader.writeUInt16LE(8, 10); // DEFLATE
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0x5421, 14);
    centralHeader.writeUInt32LE(checksum, 16);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(rawData.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + compressed.length;
  }

  const centralDirBuf = Buffer.concat(centralParts);
  const endRecord = Buffer.alloc(22);
  endRecord.writeUInt32LE(0x06054b50, 0);
  endRecord.writeUInt16LE(0, 4);
  endRecord.writeUInt16LE(0, 6);
  endRecord.writeUInt16LE(entries.length, 8);
  endRecord.writeUInt16LE(entries.length, 10);
  endRecord.writeUInt32LE(centralDirBuf.length, 12);
  endRecord.writeUInt32LE(offset, 16);
  endRecord.writeUInt16LE(0, 20);

  return {
    buffer: Buffer.concat([...localParts, centralDirBuf, endRecord]),
    fileCount: entries.length,
  };
}
