// Extended .z80 v2, hardware mode 0 (48K). The ROM is external.
const PAGE_SIZE = 0x4000;
const pageBases = new Map([[8, 0x4000], [4, 0x8000], [5, 0xc000]]);

function unpackPage(source) {
  const page = new Uint8Array(PAGE_SIZE);
  let written = 0;
  for (let i = 0; i < source.length;) {
    const byte = source[i++];
    if (byte === 0xed && source[i] === 0xed) {
      if (i + 2 >= source.length) throw new Error('Zkrácená sekvence RLE.');
      const count = source[i + 1];
      if (!count || written + count > PAGE_SIZE) throw new Error('Neplatná délka RLE.');
      page.fill(source[i + 2], written, written + count);
      i += 3;
      written += count;
    } else {
      if (written === PAGE_SIZE) throw new Error('Přebytečná data ve stránce.');
      page[written++] = byte;
    }
  }
  if (written !== PAGE_SIZE) throw new Error('Neúplná stránka RAM.');
  return page;
}

export function readSnapshot(bytes) {
  const word = i => bytes[i] | (bytes[i + 1] << 8);
  if (bytes.length < 55 || word(6) !== 0 || word(30) !== 23 || bytes[34] !== 0) {
    throw new Error('Očekávám .z80 verze 2 pro ZX Spectrum 48K.');
  }
  const ram = new Uint8Array(3 * PAGE_SIZE);
  const pages = new Set();
  for (let p = 55; p < bytes.length;) {
    if (p + 3 > bytes.length) throw new Error('Neúplná hlavička stránky.');
    const length = word(p);
    const id = bytes[p + 2];
    if (!pageBases.has(id) || pages.has(id)) throw new Error('Neplatné číslo stránky.');
    pages.add(id);
    p += 3;
    const end = p + (length === 0xffff ? PAGE_SIZE : length);
    if (end > bytes.length) throw new Error('Zkrácená stránka ve snapshotu.');
    const data = bytes.subarray(p, end);
    ram.set(length === 0xffff ? data : unpackPage(data), pageBases.get(id) - PAGE_SIZE);
    p = end;
  }
  if (pages.size !== 3) throw new Error('Chybí stránka RAM.');
  return { pc: word(32), sp: word(8), ram };
}
