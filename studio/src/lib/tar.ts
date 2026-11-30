/**
 * Reads a .tar.gz (a compiled storefront, as upskale-backend packs it for its
 * builds) into its files, for a build on this computer. Plain ustar only:
 * regular files and directories, names up to 255 characters with their
 * prefix. Gunzipped by the browser itself (DecompressionStream).
 */
export interface TarFile {
  path: string;
  data: Uint8Array;
}

const text = (block: Uint8Array, start: number, length: number) => {
  const slice = block.subarray(start, start + length);
  const end = slice.indexOf(0);
  return new TextDecoder().decode(end < 0 ? slice : slice.subarray(0, end));
};

/** The files of a tar archive, in order; directories and links left out. */
export function untar(archive: Uint8Array): TarFile[] {
  const files: TarFile[] = [];
  let at = 0;
  while (at + 512 <= archive.length) {
    const header = archive.subarray(at, at + 512);
    if (header.every((byte) => byte === 0)) break;
    const name = text(header, 0, 100);
    const prefix = text(header, 345, 155);
    const size = parseInt(text(header, 124, 12).trim() || '0', 8);
    const type = String.fromCharCode(header[156] || 48);
    at += 512;
    if (!Number.isFinite(size) || size < 0 || at + size > archive.length) throw new Error('The project archive is damaged.');
    if (type === '0' || type === '\0') {
      files.push({ path: (prefix ? prefix + '/' : '') + name, data: archive.slice(at, at + size) });
    }
    at += Math.ceil(size / 512) * 512;
  }
  return files;
}

/** Gunzips then untars. */
export async function untarGz(gz: ArrayBuffer): Promise<TarFile[]> {
  const stream = new Blob([gz]).stream().pipeThrough(new DecompressionStream('gzip'));
  return untar(new Uint8Array(await new Response(stream).arrayBuffer()));
}

/** Bytes as base64, for handing binary files to the desktop. */
export function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let at = 0; at < bytes.length; at += 0x8000) binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return btoa(binary);
}
