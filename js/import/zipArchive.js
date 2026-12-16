/**
 * Pembaca ZIP minimal untuk impor massal: direktori pusat + ekstraksi per entri.
 * Mendukung STORE (tanpa kompresi, seperti backup SONORA) dan DEFLATE
 * (zip buatan aplikasi zip pada umumnya) lewat DecompressionStream browser.
 */

const textDecoder = new TextDecoder('utf-8');
const ZIP64_LIMIT = 0xffffffff;

export async function parseZipCentralDirectory(file) {
  const tailSize = Math.min(file.size, 1024 * 1024);
  const tailStart = file.size - tailSize;
  const tail = new Uint8Array(await file.slice(tailStart, file.size).arrayBuffer());
  const tailView = new DataView(tail.buffer, tail.byteOffset, tail.byteLength);

  let eocdIndex = -1;
  for (let i = tail.length - 22; i >= 0; i -= 1) {
    if (tailView.getUint32(i, true) === 0x06054b50) {
      const commentLength = tailView.getUint16(i + 20, true);
      if (i + 22 + commentLength === tail.length) { eocdIndex = i; break; }
    }
  }
  if (eocdIndex < 0) throw new Error('File ZIP rusak: direktori akhir tidak ditemukan.');

  let entryCount = tailView.getUint16(eocdIndex + 10, true);
  let centralSize = tailView.getUint32(eocdIndex + 12, true);
  let centralOffset = tailView.getUint32(eocdIndex + 16, true);

  const locatorIndex = eocdIndex - 20;
  if (locatorIndex >= 0 && tailView.getUint32(locatorIndex, true) === 0x07064b50) {
    const zip64Offset = Number(tailView.getBigUint64(locatorIndex + 8, true));
    const zip64Buffer = await file.slice(zip64Offset, zip64Offset + 56).arrayBuffer();
    const zv = new DataView(zip64Buffer);
    if (zv.getUint32(0, true) !== 0x06064b50) throw new Error('File ZIP64 rusak.');
    entryCount = Number(zv.getBigUint64(32, true));
    centralSize = Number(zv.getBigUint64(40, true));
    centralOffset = Number(zv.getBigUint64(48, true));
  }

  const cdBuffer = await file.slice(centralOffset, centralOffset + centralSize).arrayBuffer();
  const cdView = new DataView(cdBuffer);
  const cdBytes = new Uint8Array(cdBuffer);
  const entries = [];
  let cursor = 0;

  for (let i = 0; i < entryCount; i += 1) {
    if (cdView.getUint32(cursor, true) !== 0x02014b50) throw new Error('Direktori ZIP rusak di entri ke-' + (i + 1) + '.');
    const method = cdView.getUint16(cursor + 10, true);
    let compressedSize = cdView.getUint32(cursor + 20, true);
    let uncompressedSize = cdView.getUint32(cursor + 24, true);
    const nameLength = cdView.getUint16(cursor + 28, true);
    const extraLength = cdView.getUint16(cursor + 30, true);
    const commentLength = cdView.getUint16(cursor + 32, true);
    let localOffset = cdView.getUint32(cursor + 42, true);

    const nameStart = cursor + 46;
    const path = textDecoder.decode(cdBytes.subarray(nameStart, nameStart + nameLength));

    if (uncompressedSize === ZIP64_LIMIT || compressedSize === ZIP64_LIMIT || localOffset === ZIP64_LIMIT) {
      let extraCursor = nameStart + nameLength;
      const extraEnd = extraCursor + extraLength;
      while (extraCursor + 4 <= extraEnd) {
        const tag = cdView.getUint16(extraCursor, true);
        const size = cdView.getUint16(extraCursor + 2, true);
        if (tag === 0x0001) {
          let p = extraCursor + 4;
          if (uncompressedSize === ZIP64_LIMIT) { uncompressedSize = Number(cdView.getBigUint64(p, true)); p += 8; }
          if (compressedSize === ZIP64_LIMIT) { compressedSize = Number(cdView.getBigUint64(p, true)); p += 8; }
          if (localOffset === ZIP64_LIMIT) { localOffset = Number(cdView.getBigUint64(p, true)); p += 8; }
        }
        extraCursor += 4 + size;
      }
    }

    entries.push({ path, method, compressedSize, uncompressedSize, localHeaderOffset: localOffset });
    cursor = nameStart + nameLength + extraLength + commentLength;
  }

  return entries;
}

async function compressedSlice(file, entry) {
  const headerBuffer = await file.slice(entry.localHeaderOffset, entry.localHeaderOffset + 30).arrayBuffer();
  const hv = new DataView(headerBuffer);
  if (hv.getUint32(0, true) !== 0x04034b50) throw new Error(`Header lokal ZIP rusak pada "${entry.path}".`);
  const nameLength = hv.getUint16(26, true);
  const extraLength = hv.getUint16(28, true);
  const dataStart = entry.localHeaderOffset + 30 + nameLength + extraLength;
  return file.slice(dataStart, dataStart + entry.compressedSize);
}

/** Ekstrak satu entri menjadi Blob (urutan per file, hemat memori). */
export async function extractZipEntry(file, entry) {
  const compressed = await compressedSlice(file, entry);
  if (entry.method === 0) return compressed;
  if (entry.method === 8) {
    if (typeof DecompressionStream === 'undefined') {
      throw new Error('Browser ini tidak mendukung isi ZIP terkompresi. Gunakan ZIP tanpa kompresi (STORE) atau pilih file audionya langsung.');
    }
    const stream = compressed.stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return await new Response(stream).blob();
  }
  throw new Error(`Entri ZIP "${entry.path}" memakai metode kompresi yang tidak didukung.`);
}
