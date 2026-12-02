// The same ULA decoder is used for the scene thumbnails and the full-size view.
function decodeScreen(bytes, flashPhase = false) {
  if (bytes.length !== 6912) throw new RangeError('Obraz Spectra musí mít 6912 bajtů.');
  const rgba = new Uint8ClampedArray(256 * 192 * 4);
  let p = 0;
  for (let y = 0; y < 192; y++) {
    const line = ((y & 192) << 5) | ((y & 7) << 8) | ((y & 56) << 2);
    for (let col = 0; col < 32; col++) {
      const attr = bytes[6144 + (y >> 3) * 32 + col];
      const intensity = attr & 64 ? 255 : 205;
      const bits = bytes[line + col] ^ (flashPhase && (attr & 128) ? 255 : 0);
      for (let mask = 128; mask !== 0; mask >>= 1) {
        const color = bits & mask ? attr & 7 : (attr >> 3) & 7;
        rgba[p++] = color & 2 ? intensity : 0;
        rgba[p++] = color & 4 ? intensity : 0;
        rgba[p++] = color & 1 ? intensity : 0;
        rgba[p++] = 255;
      }
    }
  }
  return rgba;
}
