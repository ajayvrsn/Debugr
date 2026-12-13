import { fromBufferPromise, type Entry, type ZipFile } from 'yauzl';
import { limits, type SourceFile } from '../../../shared/review.ts';
import { AppError } from '../../utils/errors.ts';
import { collectFiles, decodeText, excluded, safePath } from './files.ts';

const invalidArchive = () =>
  new AppError(400, 'INVALID_ARCHIVE', 'The ZIP archive is invalid or exceeds the extraction limits.');

async function readEntry(zip: ZipFile, entry: Entry, signal: AbortSignal) {
  const stream = await zip.openReadStreamPromise(entry);
  const chunks: Buffer[] = [];
  let length = 0;
  for await (const chunk of stream) {
    signal.throwIfAborted();
    const bytes = Buffer.from(chunk);
    length += bytes.length;
    if (length > limits.fileBytes || length > entry.uncompressedSize) throw invalidArchive();
    chunks.push(bytes);
  }
  return decodeText(Buffer.concat(chunks));
}

export async function importZip(buffer: Buffer, signal: AbortSignal) {
  if (!buffer.length || buffer.length > limits.archiveBytes) throw invalidArchive();
  let zip: ZipFile | undefined;
  try {
    zip = await fromBufferPromise(buffer, { strictFileNames: true, validateEntrySizes: true });
    if (zip.entryCount > limits.archiveEntries) throw invalidArchive();
    const entries: Entry[] = [];
    let expanded = 0;
    let skipped = 0;
    const paths = new Set<string>();
    for await (const entry of zip.eachEntry()) {
      signal.throwIfAborted();
      const directory = entry.fileName.endsWith('/');
      const path = safePath(directory ? entry.fileName.slice(0, -1) : entry.fileName);
      const kind = (entry.externalFileAttributes >>> 16) & 0o170000;
      if (
        entry.isEncrypted() ||
        (kind !== 0 && kind !== 0o100000 && kind !== 0o040000) ||
        (entry.externalFileAttributes & 0x400) !== 0 ||
        (kind === 0o040000 && !directory)
      )
        throw invalidArchive();
      if (directory) continue;
      const key = path.toLowerCase();
      if (paths.has(key)) throw invalidArchive();
      paths.add(key);
      expanded += entry.uncompressedSize;
      if (
        expanded > limits.archiveExpandedBytes ||
        entry.uncompressedSize > Math.max(8192, 200 * entry.compressedSize)
      )
        throw invalidArchive();
      if (!excluded(path) && entry.uncompressedSize <= limits.fileBytes) entries.push(entry);
      else skipped++;
    }
    const roots = new Set([...paths].map((path) => path.split('/')[0]));
    const root =
      roots.size === 1 && [...paths].every((path) => path.includes('/'))
        ? [...paths][0].split('/')[0]
        : undefined;
    const candidates: SourceFile[] = [];
    for (const entry of entries) {
      signal.throwIfAborted();
      const content = await readEntry(zip, entry, signal);
      if (content === undefined) skipped++;
      else candidates.push({ path: root ? entry.fileName.slice(root.length + 1) : entry.fileName, content });
    }
    return collectFiles(candidates, { name: root ?? 'ZIP repository' }, skipped);
  } catch (error) {
    if (error instanceof AppError || signal.aborted) throw error;
    throw invalidArchive();
  } finally {
    zip?.close();
  }
}
