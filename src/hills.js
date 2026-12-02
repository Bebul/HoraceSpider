class MountainGame extends HillWorld {
  constructor(assets, seeds = assets.seeds, high = 0) {
    super(assets, seeds);
    this.assets = assets;
    this.phase = 'hills';
    this.high = high;
    this.score = 0;
    this.text(0, 27, String(high).padStart(5), 0x28);
  }
  text(row, column, value, attr, over = false) {
    for (const char of value) {
      const tile = hillRow(0x4000 + column++, row);
      const glyph = (char.charCodeAt(0) - 32) * 8;
      for (let i = 0; i < 8; i++) {
        const p = tile + 256 * i;
        this.mem[p] = this.font[glyph + i] ^ (over ? this.mem[p] : 0);
      }
      this.mem[hillAttr(tile)] = attr;
    }
  }
  hud(attr) {
    this.text(0, 17, String(this.score % 100000).padStart(5), attr);
    this.text(0, 6, String(this.mem[0x6902]).padStart(2), attr);
  }

  // Presentation slices let a blocking Spectrum sound or message finish while the browser stays responsive.
  hold(ms, tone = null) {
    this.sequence.push({pixels: this.screen.slice(), ms, tone});
  }
  sound(name) {
    this.hold(this.assets.tones[name].cycles / 3500, name);
  }
  note(table, index) {
    const p = table + 3 * index;
    const hex = n => n.toString(16).padStart(4, '0');
    this.sound('rom-' + hex(this.mem[p]) + '-' + hex(this.word(p + 1)));
  }

  restartHill() {
    const m = this.mem;
    m.copyWithin(0x5ff2, 0x5cd0, 0x5cdd);
    m[0x5ed8] = 1;
    m[0x6906] = m[0x6901] = m[0x68e7] = 0;
    m.fill(0, 0x690f, 0x6967);
    m[0x68ea] = m[0x5ffa];
    m.fill(0, 0x4000, 0x5800);
    m.fill(0x28, 0x5800, 0x5b00);
    this.text(0, 0, 'SERUM      SCORE        HI      ', 0x28);
    this.text(0, 27, String(this.high).padStart(5), 0x28);
    this.tiles(0x403a, 0x5b50, 1, 1, 0x2e);
    for (let p = 0x68d1; p < 0x68e0; p += 3) {
      m[p] = 0;
      m[p + 1] |= 31;
    }
    for (let row = 0; row < 6; row++) m[0x585f + 32 * row] = 0x2d;
    this.setWord(0x5fe9, 0x50a0);
    this.setWord(0x5fef, 0x50a0);
    for (let i = 0; i < 32; i++) this.ground(0x50a0 + i);
    this.setWord(0x5feb, 0x7000);
    this.skyline();
    this.setWord(0x5fed, this.word(0x5feb));
    this.hold(145); // Drawing a fresh landscape after the serum message.
  }

  initPlayer(pos = 0x5087, paper = 0x28) {
    const m = this.mem;
    m.copyWithin(0x6906, 0x5bc4, 0x5bcd);
    this.setWord(0x6908, pos);
    this.setWord(0x690a, 0x5d5e);
    m.fill(0, 0x6972, 0x6992);
    m.fill(paper, 0x6992, 0x6996);
    m[0x68f8] = 0;
    m[0x68ed] = 1;
    m[0x6904] = 2;
  }
  contact(pos) {
    const m = this.mem, attr = hillAttr(pos);
    for (const offset of [0, 1, -32, -31]) {
      const ink = m[attr + offset] & 7;
      if (ink === 2 || ink === 5) { m[0x6901] = 1; return true; }
    }
    return false;
  }

  // $7A9C–7B2B: an 8-pixel step per phase; the forward jump skips one vertical phase at its apex.
  jump(pos) {
    const m = this.mem;
    let phase = m[0x68f8] + 1;
    const stage = phase & 7;
    if (phase & 128) pos++;
    if ((phase & 128) && stage === 4) phase++;
    else {
      pos = hillRow(pos, stage < 5 ? -1 : 1);
      if (stage === 7) phase = 0;
    }
    if ((phase & 7) >= 3) {
      for (let edge = 0x68d1; edge < 0x68e0; edge += 3) {
        const gap = (m[edge + 1] & 31) - (pos & 31);
        if (m[edge] && (gap === 0 || gap === 1)) {
          phase = (phase & 7) === 4 ? 6 : 0;
          break;
        }
      }
    }
    m[0x68f8] = phase;
    if (m[0x5fc8] >= 1 && m[0x5fc8] <= 3) this.note(0x5cdd, m[0x5fc8]++ - 1);
    return pos;
  }
  player(keys) {
    const m = this.mem;
    m[0x68ed] = 1;
    if (!m[0x6906]) this.initPlayer();
    const old = this.word(0x6908);
    let pos = old;
    if (!this.contact(pos)) {
      if (!m[0x68f8] && (keys & 9) === 1) {
        const forward = !!(keys & 4);
        m[0x5fc8] = 0;
        if (!forward || (pos & 31) < 24) {
          m[0x68f8] = forward ? 129 : 1;
          m[0x5fc8] = 1;
        }
      }
      if (m[0x68f8]) pos = this.jump(pos);
      else if (keys & 12) {
        const next = pos + (keys & 8 ? -1 : 1);
        if ((next & 31) < 30) pos = next;
      }
      if (--m[0x6904] === 0) {
        m[0x6904] = 2;
        this.sound('step');
      }
      if (pos !== old) {
        this.setWord(0x6908, pos);
        this.tiles(old, 0x6972, 2, 2);
        this.tiles(pos, 0x6972, 2, 2, null, true);
        this.contact(pos);
      }
      this.tiles(pos, this.word(0x690a), 2, 2, 0x29);
    }
    this.advancePose();
  }
  advancePose() {
    const m = this.mem;
    m[0x68ed] = 2;
    m[0x68ec] ^= 1;
    this.setWord(0x690a, this.word((m[0x68ec] ? 0x5d36 : 0x5dbe) + 2 * m[0x6907]));
  }
  die() {
    const m = this.mem;
    this.sound('impact');
    --m[0x6902];
    for (let phase = m[0x6901] + 1; phase <= 8; phase++) {
      const sprite = phase === 8 ? 0x5ea6 : (phase & 1 ? 0x5e86 : 0x5d5e);
      this.tiles(this.word(0x6908), sprite, 2, 2, 0x29);
      if (phase >= 6) this.note(0x5bb7, phase - 6);
      this.hold((phase < 6 ? 4096 : 32768) * 26 / 3500);
    }
    m[0x6901] = 8;
  }
  serumMessage() {
    const last = this.mem[0x6902] === 0;
    this.text(1, last ? 2 : 4, last ? 'NO SERUM: DANGEROUS TO GO ON!' : 'ONE SERUM LESS: WATCH OUT!', 0x2b, true);
    this.hold(30 * 0x3000 * 26 / 3500 + 30);
    this.text(1, 0, ' '.repeat(32), 0x28);
    this.hold(0x3000 * 26 / 3500); // $6078, after the message has cleared
  }

  // $6375–64A1: build the receiving scene with the same RNG and live HUD.
  enterChasm() {
    const m = this.mem;
    m.fill(0, 0x4000, 0x5800);
    m.fill(0x30, 0x5800, 0x5b00);
    m.fill(0, 0x690f, 0x6967);
    m.fill(0, 0x5fc9, 0x5fd2);
    m[0x5ff2] = 1;
    m[0x5ff9] = 5;
    m[0x68ea] = m[0x5ffa] = 4;
    m[0x5ffb] = 0x30;
    m[0x5ffc] = 0x32;
    m[0x5ffd] = 0x31;
    m[0x68e7] = 0;
    for (let x = 0; x < 32; x++) this.tiles(0x4060 + x, x & 1 ? 0x5bcd : 0x5be5, 1, 1, 0x30);
    const bank = this.word(0x5b76);
    this.setWord(0x5fba, bank);
    for (let x = 0; x < 8; x++) this.ground(bank + x);
    let slope = hillRow(bank + 8, 1);
    for (let i = 0; i < 4; i++) {
      this.tiles(slope, 0x5b60, 1, 2, 0x30);
      slope = hillRow(slope + 1, 2);
    }
    this.tiles(0x50fb, 0x5b40, 1, 2, 6);
    for (let x = 0; x < 4; x++) this.ground(0x50dc + x);

    // First ceiling spider moves one column left. Its old thread is erased before the new one is drawn.
    m[0x5ed8] = this.random(2) + 4;
    m.copyWithin(0x690f, 0x68c5, 0x68d1);
    m[0x6912] = 3;
    this.setWord(0x6913, 0x405d);
    m[0x6915] = 1;
    this.tiles(0x405e, 0x669e, 2, 2, 0x30);
    this.tiles(0x405d, 0x65a6, 2, 2, 0x32);
    m[0x5fc9] = 0x80 | 29;
    m[0x5fca] = m[0x5ed4];
    for (let y = 0; y < m[0x5fca]; y++) this.tiles(hillRow(0x409e, y), 0x669e, 2, 1, 0x30);
    for (let y = 0; y < m[0x5fca]; y++) {
      for (let i = 0; i < 8; i++) {
        const bit = this.randomPair() & 1;
        m[0x5fd1 + i] = bit;
        m[0x5fd9 + i] = bit ? 0 : 128;
      }
      this.tiles(hillRow(0x409d, y), 0x5fd1, 2, 1, 0x31);
    }
    this.text(0, 0, 'SERUM      SCORE        HI      ', 0x30);
    this.hud(0x30);
    this.text(0, 27, String(this.high).padStart(5), 0x30);
    this.hold(90); // Build the first chasm screen before Horace appears.
    const pos = hillRow(bank, -1);
    this.initPlayer(pos, 0x30);
    this.tiles(pos, this.word(0x690a), 2, 2, 0x31);
    m[0x6904]--;
    this.advancePose();
    this.phase = 'chasm';
  }

  advance(keys = 0) {
    this.sequence = [];
    const m = this.mem;
    if (this.phase !== 'hills') return this.sequence;
    if (m[0x6901] === 8) {
      this.serumMessage();
      if (!m[0x6902]) {
        this.phase = 'over';
        this.high = Math.max(this.high, this.score);
        this.hold(0);
        return this.sequence;
      }
      this.restartHill();
    }
    if (m[0x68e7]) {
      // The next CALL in the dispatcher enters the chasm. Stop at its first drawn player frame.
      this.hold(0x3000 * 26 / 3500); // extra wait at $608D
      this.enterChasm();
      this.hold(0);
      return this.sequence;
    }
    if (m[0x6901]) this.die();
    else {
      this.terrain();
      const skyDue = m[0x5ff7] === 1 && !m[0x68f8];
      this.scrollSky();
      this.spiders();
      this.score += 100 * m[0x5eca];
      m[0x5eca] = 0;
      this.hud(0x28);
      this.player(keys);
      this.hold(skyDue ? 120 : 105);
    }
    return this.sequence;
  }
}
