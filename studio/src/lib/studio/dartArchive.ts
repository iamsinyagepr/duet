import type { DartCompilation } from "./dartCompiler";

/** ZIP STORE archive: preserves the lib/ hierarchy without a runtime dependency. */
export function dartLibArchive(compilation: DartCompilation): Uint8Array {
  if (!compilation.success)
    throw new Error(
      "Fix source issues before downloading the entire lib folder.",
    );
  if (
    compilation.files.some(
      (file) =>
        !/^lib\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+\.dart$/.test(file.path),
    )
  )
    throw new Error(
      "Generated library contains an invalid or duplicate file path.",
    );
  return zipArchive(compilation.files);
}

/**
 * ZIP STORE archive of text files at relative paths: plain segments only, no
 * `..`, no absolute paths and no duplicates.
 */
export function zipArchive(
  entries: readonly { path: string; source: string }[],
): Uint8Array {
  const encoder = new TextEncoder();
  const seen = new Set<string>();
  const files = entries.map((file) => {
    if (
      !/^(?:[a-zA-Z0-9_.-]+\/)*[a-zA-Z0-9_.-]+$/.test(file.path) ||
      file.path.split("/").some((part) => part === ".." || part === ".") ||
      seen.has(file.path)
    )
      throw new Error(
        "Generated library contains an invalid or duplicate file path.",
      );
    seen.add(file.path);
    const name = encoder.encode(file.path),
      data = encoder.encode(file.source);
    let crc = 0xffffffff;
    for (const byte of data) {
      crc ^= byte;
      for (let bit = 0; bit < 8; bit++)
        crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
    return { name, data, crc: (crc ^ 0xffffffff) >>> 0, offset: 0 };
  });
  if (!files.length || files.length > 65535)
    throw new Error("There are no generated files to download.");
  const localSize = files.reduce(
    (size, file) => size + 30 + file.name.length + file.data.length,
    0,
  );
  const centralSize = files.reduce(
    (size, file) => size + 46 + file.name.length,
    0,
  );
  const bytes = new Uint8Array(localSize + centralSize + 22),
    view = new DataView(bytes.buffer);
  let offset = 0;
  const u16 = (value: number) => {
    view.setUint16(offset, value, true);
    offset += 2;
  };
  const u32 = (value: number) => {
    view.setUint32(offset, value, true);
    offset += 4;
  };
  const put = (value: Uint8Array) => {
    bytes.set(value, offset);
    offset += value.length;
  };
  for (const file of files) {
    file.offset = offset;
    u32(0x04034b50);
    u16(20);
    u16(0x800);
    u16(0);
    u16(0);
    u16(33);
    u32(file.crc);
    u32(file.data.length);
    u32(file.data.length);
    u16(file.name.length);
    u16(0);
    put(file.name);
    put(file.data);
  }
  for (const file of files) {
    u32(0x02014b50);
    u16(20);
    u16(20);
    u16(0x800);
    u16(0);
    u16(0);
    u16(33);
    u32(file.crc);
    u32(file.data.length);
    u32(file.data.length);
    u16(file.name.length);
    u16(0);
    u16(0);
    u16(0);
    u16(0);
    u32(0);
    u32(file.offset);
    put(file.name);
  }
  u32(0x06054b50);
  u16(0);
  u16(0);
  u16(files.length);
  u16(files.length);
  u32(centralSize);
  u32(localSize);
  u16(0);
  return bytes;
}
