// Native ULA geometry. Positions point to the left cell of the bottom sprite row.
function hillRow(address, rows) {
  const y = ((address >> 8) & 24) + ((address >> 5) & 7) + rows;
  return 0x4000 + ((y & 24) << 8) + ((y & 7) << 5) + (address & 31);
}
function hillAttr(address) {
  return 0x5800 + ((address & 0x1800) >> 3) + (address & 255);
}

class HillWorld {
  constructor(assets, seeds) {
    this.mem = new Uint8Array(65536);
    for (const [base, encoded] of assets.blocks) this.mem.set(this.bytes(encoded), base);
    this.font = this.bytes(assets.font);
    this.seeds = seeds;
    this.seedIndex = 0;
  }
  bytes(encoded) { return Uint8Array.from(atob(encoded), c => c.charCodeAt(0)); }
  get screen() { return this.mem.subarray(0x4000, 0x5b00); }
  word(p) { return this.mem[p] | (this.mem[p + 1] << 8); }
  setWord(p, value) { this.mem[p] = value; this.mem[p + 1] = value >> 8; }

  // $6D3A–6D77. A repeatable source replaces the refresh register at table wrap.
  randomPair() {
    let index = ++this.mem[0x5ed7];
    if (index >= 64) {
      index = this.seeds[this.seedIndex++ % this.seeds.length];
      this.mem[0x5ed7] = index;
    }
    return this.mem[0x5b78 + index];
  }
  random(pairs) {
    let value = this.randomPair();
    for (let i = 1; i < pairs; i++) {
      const pair = this.randomPair();
      value = ((value << 2) | ((pair & 1) << 1) | ((pair >> 1) & 1)) & 255;
    }
    return value;
  }

  // $6B1C, $6C8C, $6CE3. Blits overwrite the paper bits too.
  tiles(target, source, w, h, attr, save = false) {
    const m = this.mem;
    let colors = source + w * h * 8;
    for (let row = 0; row < h; row++) {
      const line = hillRow(target, -row);
      for (let x = 0; x < w; x++) {
        for (let y = 0; y < 8; y++, source++) {
          const pixel = line + x + (y << 8);
          if (save) m[source] = m[pixel];
          else m[pixel] = m[source];
        }
        const cell = hillAttr(line) + x;
        if (save) m[colors] = m[cell];
        else m[cell] = attr ?? m[colors];
        colors++;
      }
    }
  }

  // $632A. Carry the last column's surface height into the next tile.
  ground(address) {
    const m = this.mem;
    m.fill(0, 0x5fb2, 0x5fba);
    for (let mask = 128; mask; mask >>= 1) {
      let sample;
      do { sample = this.randomPair() & 3; } while (!sample);
      const h = m[0x5ff9] + sample - 2;
      if (h >= 5 && h <= 7) m[0x5ff9] = h;
      m[0x5fb2 + 7 - m[0x5ff9]] |= mask;
    }
    for (let i = 0; i < 8; i++) m[address + i * 256] = m[0x5fb2 + i];
  }

  // $6129/$62CA. Bresenham segments run to the last pixel of the skyline.
  skyline() {
    let x = this.mem[0x5feb], y = this.mem[0x5fec];
    while (x < 255) {
      let sample, dx;
      do { sample = this.random(3); } while (sample >= 48);
      const dy = sample + 112 - y;
      do { dx = this.random(3) & 31; } while (dx < 2);
      dx = Math.min(dx, 255 - x);
      const rise = Math.abs(dy);
      const major = Math.max(dx, rise), minor = Math.min(dx, rise);
      let error = major >> 1;
      for (let i = 0; i < major; i++) {
        error += minor;
        const both = error >= major;
        if (both) error -= major;
        if (both || dx >= rise) x++;
        if (both || dx < rise) y += Math.sign(dy);
        const row = 175 - y;
        const address = hillRow(0x4000 + (x >> 3), row >> 3) + (row & 7) * 256;
        this.mem[address] |= 128 >> (x & 7);
      }
    }
    this.setWord(0x5feb, y * 256 + x);
  }

  scrollSky() {
    const m = this.mem;
    if (--m[0x5ff7] !== 0) return;
    if (m[0x68f8]) { m[0x5ff7] = 1; return; }
    m[0x5ff7] = 4;
    if (--m[0x5ff8] === 0) {
      m[0x5ff8] = 8;
      this.setWord(0x5feb, this.word(0x5fed) - 8);
      for (let y = 0; y < 48; y++) m[0x405f + (y >> 3) * 32 + (y & 7) * 256] = 0;
      this.skyline();
      this.setWord(0x5fed, this.word(0x5feb));
    }
    let carry = 0;
    for (let y = 0; y < 48; y++) {
      const right = 0x405f + (y >> 3) * 32 + (y & 7) * 256;
      for (let x = 0; x < 32; x++) {
        const bits = m[right - x];
        m[right - x] = (bits << 1) | carry;
        carry = bits >> 7;
      }
    }
  }

  shiftStrip(address) {
    const m = this.mem;
    for (let y = 0; y < 8; y++, address += 256) {
      const last = address | 31;
      m.copyWithin(address, address + 1, last + 1);
      m[last] = 0;
    }
  }
  terrain() {
    const m = this.mem;
    this.shiftStrip(this.word(0x5fe9));
    for (let edge = 0x68d1; edge < 0x68e0; edge += 3) {
      if (!m[edge]) continue;
      let pos = this.word(edge + 1);
      this.tiles(pos, 0x669e, 1, 2, 0x28);
      if ((pos & 31) === 0) {
        m[edge] = 0;
        this.setWord(0x5fe9, hillRow(pos, -1));
      } else {
        this.setWord(edge + 1, --pos);
      }
      this.shiftStrip(hillRow(pos, -1));
      if (m[edge]) this.tiles(pos, 0x5b40, 1, 2, 5);
    }
    if (--m[0x5ff5] === 0) {
      m[0x5ff5] = (this.random(2) + 15) & 31;
      m[0x5ed8] += 4;
      if (m[0x5ff4] === m[0x5ed9]) m[0x68e7] = 1;
      else {
        const edge = 0x68d1 + 3 * m[0x5ff4]++;
        m[edge] = 1;
        const pos = this.word(edge + 1);
        this.setWord(0x5fef, hillRow(this.word(0x5fef), -2));
        m[pos + 31] |= 1;
        m[pos + 287] |= 1;
        this.tiles(pos, 0x5b40, 1, 2, 5);
        m[0x5eca]++;
        return;
      }
    }
    this.ground(this.word(0x5fef) | 31);
  }

  // $7039–71FD. Two substeps per spider, with patrol limits from the scrolling ledges.
  spiders() {
    const m = this.mem;
    if (!m[0x68ea]) return;
    const slots = [0x690f, 0x691b, 0x6927, 0x6933, 0x693f, 0x694b];
    const active = slots.filter(p => m[p]);
    if (active.length < Math.min(6, m[0x68ea]) && (!m[0x5ed8] || --m[0x5ed8] === 0)) {
      const p = slots.find(p => !m[p]);
      m[0x5ed8] = this.random(2) + 15 + m[0x5ff5];
      m.copyWithin(p, 0x68c5, 0x68d1);
      m[p + 3] = 3;
      let pos = this.word(0x5fef) - 2;
      if (pos & 256) pos -= 0x700;
      this.setWord(p + 4, pos);
      m[0x5eca]++;
      const bg = 0x5eda + slots.indexOf(p) * 36;
      m.fill(0, bg, bg + 32);
      m.fill(0x28, bg + 32, bg + 36);
    }
    m.fill(0, 0x68e1, 0x68e6);
    for (let i = 0; i < 5; i++) {
      const edge = 0x68d1 + i * 3;
      if (m[edge]) m.fill(m[edge + 1] & 31, 0x68e1 + i, 0x68e6);
    }
    for (const [i, p] of slots.entries()) {
      if (!m[p]) continue;
      const old = this.word(p + 4), bg = 0x5eda + 36 * i;
      let pos = old;
      let limit = 0x68e1;
      while (limit < 0x68e7 && (old & 31) >= m[limit]) limit++;
      m[p + 1] = m[limit - 1];
      m[p + 2] = m[limit] - 2;
      const right = m[p + 2];
      if ((old & 31) === 0) {
        m[p] = 0;
        m[0x68ea]--;
        this.tiles(old, bg, 2, 2);
        continue;
      }
      for (let step = 0; step < 2; step++) {
        let dir = m[p + 3];
        if ((pos & 31) === right) dir = 3;
        let next = pos + (dir === 1 ? 1 : -1);
        const attr = hillAttr(next) + (dir === 1 ? 1 : 0);
        if ((next & 31) === 31 || (m[attr] & 7) === 2 || (m[attr - 32] & 7) === 2) {
          dir = dir === 1 ? 3 : 1;
          next = pos;
        }
        if (dir === 1 && (next & 31) === right) { dir = 3; next = pos; }
        else if (dir === 3 && (next & 31) < m[p + 1]) {
          dir = (this.word(0x6908) & 31) < (next & 31) ? 1 : 3;
          next = pos;
        }
        m[p + 3] = dir;
        pos = next;
      }
      m[p + 2] = 1;
      this.setWord(p + 4, pos);
      if (pos !== old) this.tiles(old, bg, 2, 2);
      m[p + 6] ^= 1;
      this.tiles(pos, m[p + 6] ? 0x65a6 : 0x65c6, 2, 2, 0x2a);
    }
  }
}
