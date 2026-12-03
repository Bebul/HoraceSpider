// Browser devices for the statically translated 48K program. Times are Z80 T-states.
class HoraceGame {
  constructor(high = 0) {
    this.keys = 0;
    this.keyboardRows = new Uint8Array(8);
    this.scanKeys = 0;
    this.scanRows = new Uint8Array(8);
    this.directionScans = 0;
    this.stampScans = 0;
    this.playerTicks = 0;
    this.finishedPlayerTicks = 0;
    this.startKey = false;
    this.phase = 'title';
    this.round = 0;
    this.frames = 0;
    this.lastScore = null;
    this.speaker = 0;
    this.edges = [];
    this.cpu = new Z80({
      input: port => this.readKeyboard(port),
      output: (port, value, t) => {
        if (!(port & 1) && (value & 16) !== this.speaker) {
          this.speaker = value & 16;
          this.edges.push(t);
        }
      }
    });
    Object.assign(this.cpu, horaceImage.registers);
    this.mem = this.cpu.mem;
    for (const [address, encoded] of horaceImage.blocks) {
      this.mem.set(Uint8Array.from(atob(encoded), c => c.charCodeAt(0)), address);
    }
    this.screen = this.mem.subarray(0x4000, 0x5b00);
    if (high > this.high) {
      this.mem.set(Array.from(String(high % 100000).padStart(5, '0'), c => c.charCodeAt(0)), 0x68c0);
    }
  }

  get score() { return Number(String.fromCharCode(...this.mem.subarray(0x68bb, 0x68c0))) || 0; }
  get high() { return Number(String.fromCharCode(...this.mem.subarray(0x68c0, 0x68c5))) || 0; }
  get serum() { return this.mem[0x6902]; }
  get canAddSerum() { return this.phase !== 'title' && !this.mem[0x68eb] && this.serum > 0 && this.serum < 99; }

  addSerum() {
    if (!this.canAddSerum) return null;
    const doses = ++this.mem[0x6902];
    const digits = String(doses).padStart(2, ' ');
    const chars = this.cpu.read16(0x5c36);
    // $6AA8 prints the count at row 0, column 6. Use the same character
    // generator and leave the HUD attributes and CPU state in place.
    for (let column = 0; column < digits.length; column++) {
      const glyph = chars + 8 * digits.charCodeAt(column);
      for (let row = 0; row < 8; row++) {
        this.mem[0x4006 + column + 256 * row] = this.mem[glyph + row];
      }
    }
    return doses;
  }

  readKeyboard(port) {
    let value = 255;
    if (port & 1) return value;
    const row = port >>> 8;
    if (row === 0 && this.startKey && this.phase === 'title') {
      this.startKey = false;
      return 254;
    }
    const pc = this.cpu.pc;
    const inScan = (pc >= 0x6b77 && pc < 0x6bdd) || (pc >= 0x7e6c && pc < 0x7e7d);
    const keys = inScan ? this.scanKeys : this.keys;
    const rows = inScan ? this.scanRows : this.keyboardRows;
    // Q, Z, P, I, M, S, G and H for arrows, touch and scripted input.
    // Physical Spectrum keys retain their original row and column.
    for (let i = 0; i < 8; i++) {
      if (!(row & (1 << i))) value &= ~rows[i];
    }
    if (!(row & 4) && (keys & 1)) value &= ~1;
    if (!(row & 1)) {
      if (keys & 2) value &= ~2;
    }
    if (!(row & 32)) {
      if (keys & 4) value &= ~1;
      if (keys & 8) value &= ~4;
    }
    if (!(row & 2)) {
      if (keys & 32) value &= ~2;
      if (keys & 64) value &= ~16;
    }
    if (!(row & 64) && (keys & 128)) value &= ~16;
    if (!(row & 128) && (keys & 16)) value &= ~4;
    return value;
  }

  observe(pc) {
    switch (pc) {
      case 0x601d: this.phase = 'title'; break;
      case 0x6020: this.lastScore = null; this.round = 0; break;
      case 0x6023: this.round++; break;
      case 0x604f: if (!this.mem[0x68eb]) this.phase = 'hills'; break;
      case 0x6375: if (!this.mem[0x68eb]) this.phase = 'chasm'; break;
      case 0x64a2: if (!this.mem[0x68eb]) this.phase = 'lair'; break;
      case 0x604a: this.lastScore = this.score; break;
      case 0x77df: case 0x7c15: this.playerTicks++; break;
      case 0x6075: case 0x6398: case 0x64bf:
        this.frames++;
        this.finishedPlayerTicks = this.playerTicks;
        break;
      case 0x6b6e: case 0x7e6c:
        if (pc === 0x6b6e) this.directionScans++;
        else this.stampScans++;
        this.scanKeys = this.keys;
        this.scanRows.set(this.keyboardRows);
        break;
    }
  }

  run(cycles, stop) {
    const startTime = this.cpu.t;
    const reason = runBlocks(this.cpu, z => {
      if (stop && stop(z)) return true;
      // The budget or a breakpoint can end a call immediately before this instruction.
      if (z.t - startTime < cycles) this.observe(z.pc);
      return false;
    }, cycles);
    if (reason !== 'budget' && reason !== 'stop') {
      throw new Error('Běh skončil na $' + this.cpu.pc.toString(16) + ' (' + reason + ')');
    }
    return reason;
  }
}
