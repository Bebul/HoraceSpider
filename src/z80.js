// Register state and instruction semantics shared by translated Z80 programs.
// The caller owns instruction dispatch, timings, interrupts and memory mapping.
const Z80 = (() => {
  const S = 0x80, Z = 0x40, Y = 0x20, H = 0x10;
  const X = 0x08, PV = 0x04, N = 0x02, C = 0x01;
  const XY = X | Y;

  function signZero(value) {
    return (value & (S | XY)) | (value === 0 ? Z : 0);
  }

  function parity(value) {
    const nibble = (value ^ (value >>> 4)) & 15;
    return ((0x9669 >>> nibble) & 1) * PV;
  }

  function blockXY(value) {
    return (value & X) | ((value & 2) << 4);
  }

  return class Z80 {
    constructor({memory = new Uint8Array(0x10000), input = () => 0xff, output = () => {}} = {}) {
      if (memory.length !== 0x10000) throw new RangeError('Z80 memory must contain 65536 bytes.');
      this.mem = memory;
      this.input = input;
      this.output = output;
      this.af = this.bc = this.de = this.hl = 0;
      this.af2 = this.bc2 = this.de2 = this.hl2 = 0;
      this.ix = this.iy = this.sp = this.pc = this.i = this.r = this.t = this.im = 0;
      this.iff1 = this.iff2 = this.halted = false;
    }

    get af() { return (this.a << 8) | this.f; }
    set af(value) { this.a = (value >>> 8) & 255; this.f = value & 255; }
    get bc() { return (this.b << 8) | this.c; }
    set bc(value) { this.b = (value >>> 8) & 255; this.c = value & 255; }
    get de() { return (this.d << 8) | this.e; }
    set de(value) { this.d = (value >>> 8) & 255; this.e = value & 255; }
    get hl() { return (this.h << 8) | this.l; }
    set hl(value) { this.h = (value >>> 8) & 255; this.l = value & 255; }
    get ixh() { return this.ix >>> 8; }
    set ixh(value) { this.ix = ((value & 255) << 8) | this.ixl; }
    get ixl() { return this.ix & 255; }
    set ixl(value) { this.ix = (this.ix & 0xff00) | (value & 255); }
    get iyh() { return this.iy >>> 8; }
    set iyh(value) { this.iy = ((value & 255) << 8) | this.iyl; }
    get iyl() { return this.iy & 255; }
    set iyl(value) { this.iy = (this.iy & 0xff00) | (value & 255); }

    read8(address) { return this.mem[address & 0xffff]; }
    write8(address, value) { this.mem[address & 0xffff] = value; }
    read16(address) { return this.read8(address) | (this.read8(address + 1) << 8); }
    write16(address, value) {
      this.write8(address, value & 255);
      this.write8(address + 1, (value >>> 8) & 255);
    }
    push(value) {
      this.write8(this.sp - 1, (value >>> 8) & 255);
      this.write8(this.sp - 2, value & 255);
      this.sp = (this.sp - 2) & 0xffff;
    }
    pop() {
      const value = this.read16(this.sp);
      this.sp = (this.sp + 2) & 0xffff;
      return value;
    }
    readPort(port) { return this.input(port & 0xffff, this.t) & 255; }
    writePort(port, value) { this.output(port & 0xffff, value & 255, this.t); }

    refresh(count = 1) {
      this.r = (this.r & 128) | ((this.r + count) & 127);
    }
    exAF() {
      const original = this.af;
      this.af = this.af2;
      this.af2 = original;
    }
    exx() {
      const bc = this.bc, de = this.de, hl = this.hl;
      this.bc = this.bc2;
      this.de = this.de2;
      this.hl = this.hl2;
      this.bc2 = bc;
      this.de2 = de;
      this.hl2 = hl;
    }

    add8(left, right, carry = 0) {
      const sum = left + right + carry;
      const result = sum & 255;
      const overflow = (~(left ^ right) & (left ^ result) & S) ? PV : 0;
      this.f = signZero(result) | ((left ^ right ^ result) & H) | overflow | (sum >>> 8);
      return result;
    }
    sub8(left, right, carry = 0) {
      const difference = left - right - carry;
      const result = difference & 255;
      const overflow = ((left ^ right) & (left ^ result) & S) ? PV : 0;
      this.f = signZero(result) | ((left ^ right ^ result) & H) | overflow | N | (difference < 0 ? C : 0);
      return result;
    }
    cp8(left, right) {
      this.sub8(left, right);
      this.f = (this.f & ~XY) | (right & XY);
    }
    neg() { return this.sub8(0, this.a); }
    and8(left, right) {
      const result = left & right;
      this.f = signZero(result) | parity(result) | H;
      return result;
    }
    or8(left, right) {
      const result = left | right;
      this.f = signZero(result) | parity(result);
      return result;
    }
    xor8(left, right) {
      const result = left ^ right;
      this.f = signZero(result) | parity(result);
      return result;
    }
    inc8(value) {
      const result = (value + 1) & 255;
      this.f = (this.f & C) | signZero(result) | ((value ^ result) & H) | (value === 0x7f ? PV : 0);
      return result;
    }
    dec8(value) {
      const result = (value - 1) & 255;
      this.f = (this.f & C) | signZero(result) | ((value ^ result) & H) | N | (value === 0x80 ? PV : 0);
      return result;
    }

    add16(left, right) {
      const sum = left + right;
      const result = sum & 0xffff;
      this.f = (this.f & (S | Z | PV)) | ((result >>> 8) & XY)
        | (((left ^ right ^ result) >>> 8) & H) | (sum >>> 16);
      return result;
    }
    adc16(left, right, carry = this.f & C) {
      const sum = left + right + carry;
      const result = sum & 0xffff;
      const overflow = (~(left ^ right) & (left ^ result) & 0x8000) ? PV : 0;
      this.f = ((result >>> 8) & (S | XY)) | (result === 0 ? Z : 0)
        | (((left ^ right ^ result) >>> 8) & H) | overflow | (sum >>> 16);
      return result;
    }
    sbc16(left, right, carry = this.f & C) {
      const difference = left - right - carry;
      const result = difference & 0xffff;
      const overflow = ((left ^ right) & (left ^ result) & 0x8000) ? PV : 0;
      this.f = ((result >>> 8) & (S | XY)) | (result === 0 ? Z : 0)
        | (((left ^ right ^ result) >>> 8) & H) | overflow | N | (difference < 0 ? C : 0);
      return result;
    }

    rotate(op, value) {
      let carry, result;
      switch (op) {
        case 'RLC':
        case 'RLCA':
          carry = value >>> 7;
          result = (value << 1) | carry;
          break;
        case 'RRC':
        case 'RRCA':
          carry = value & 1;
          result = (value >>> 1) | (carry << 7);
          break;
        case 'RL':
        case 'RLA':
          carry = value >>> 7;
          result = (value << 1) | (this.f & C);
          break;
        case 'RR':
        case 'RRA':
          carry = value & 1;
          result = (value >>> 1) | ((this.f & C) << 7);
          break;
        case 'SLA':
        case 'SLL':
          carry = value >>> 7;
          result = (value << 1) | Number(op === 'SLL');
          break;
        case 'SRA':
        case 'SRL':
          carry = value & 1;
          result = (value >>> 1) | (op === 'SRA' ? value & S : 0);
          break;
        default:
          throw new RangeError('Unknown Z80 rotate or shift ' + op);
      }
      result &= 255;
      this.f = carry | (op.startsWith('R') && op.endsWith('A')
        ? (this.f & (S | Z | PV)) | (result & XY)
        : signZero(result) | parity(result));
      return result;
    }
    bit(bit, value, address) {
      const tested = value & (1 << bit);
      const source = address === undefined ? value : address >>> 8;
      this.f = (this.f & C) | (source & XY) | H | (tested ? tested & S : Z | PV);
    }
    daa() {
      const before = this.a;
      const negative = this.f & N;
      const carry = (this.f & C) || before > 0x99;
      const low = (this.f & H) || (before & 15) > 9;
      const correction = (carry ? 0x60 : 0) + (low ? 6 : 0);
      this.a = (before + (negative ? -correction : correction)) & 255;
      this.f = signZero(this.a) | parity(this.a) | ((before ^ this.a) & H) | negative | (carry ? C : 0);
    }
    cpl() {
      this.a ^= 255;
      this.f = (this.f & (S | Z | PV | C)) | (this.a & XY) | H | N;
    }
    // A caller tracking the NMOS Q latch can supply it for bits 3 and 5.
    scf(q = this.f) {
      this.f = (this.f & (S | Z | PV)) | (((q ^ this.f) | this.a) & XY) | C;
    }
    ccf(q = this.f) {
      const carry = this.f & C;
      this.f = (this.f & (S | Z | PV)) | (((q ^ this.f) | this.a) & XY) | (carry ? H : C);
    }
    inFlags(value) {
      this.f = (this.f & C) | signZero(value) | parity(value);
      return value;
    }
    loadAR(value) {
      this.f = (this.f & C) | signZero(value) | (this.iff2 ? PV : 0);
      return value;
    }
    rld() {
      const byte = this.read8(this.hl);
      this.write8(this.hl, ((byte & 15) << 4) | (this.a & 15));
      this.a = (this.a & 0xf0) | (byte >>> 4);
      this.inFlags(this.a);
    }
    rrd() {
      const byte = this.read8(this.hl);
      this.write8(this.hl, ((this.a & 15) << 4) | (byte >>> 4));
      this.a = (this.a & 0xf0) | (byte & 15);
      this.inFlags(this.a);
    }

    // Execute one iteration. The caller rewinds PC and charges the extra five
    // T-states when this method reports that the operation must repeat.
    block(op, address = this.pc) {
      const repeat = op.endsWith('R');
      const direction = op.endsWith('D') || op.endsWith('DR') ? -1 : 1;
      let again;
      switch (op) {
        case 'LDI': case 'LDIR': case 'LDD': case 'LDDR': {
          const value = this.read8(this.hl);
          this.write8(this.de, value);
          this.hl += direction;
          this.de += direction;
          this.bc--;
          this.f = (this.f & (S | Z | C)) | blockXY(this.a + value) | (this.bc ? PV : 0);
          again = this.bc !== 0;
          break;
        }
        case 'CPI': case 'CPIR': case 'CPD': case 'CPDR': {
          const carry = this.f & C;
          const difference = this.sub8(this.a, this.read8(this.hl));
          this.hl += direction;
          this.bc--;
          const adjusted = difference - (this.f & H ? 1 : 0);
          this.f = (this.f & (S | Z | H | N)) | blockXY(adjusted) | (this.bc ? PV : 0) | carry;
          again = this.bc !== 0 && difference !== 0;
          break;
        }
        case 'INI': case 'INIR': case 'IND': case 'INDR':
        case 'OUTI': case 'OTIR': case 'OUTD': case 'OTDR':
          return this.blockIO(op.startsWith('IN'), direction, repeat, address);
        default:
          throw new RangeError('Unknown Z80 block operation ' + op);
      }
      if (repeat && again) {
        this.f = (this.f & ~XY) | ((address >>> 8) & XY);
        return true;
      }
      return false;
    }

    blockIO(input, direction, repeat, address) {
      const value = input ? this.readPort(this.bc) : this.read8(this.hl);
      if (input) this.write8(this.hl, value);
      this.hl += direction;
      this.b = (this.b - 1) & 255;
      if (!input) this.writePort(this.bc, value);

      const sum = value + (input ? (this.c + direction) & 255 : this.l);
      const carry = sum > 255;
      const negative = value & S ? N : 0;
      const parityInput = (sum & 7) ^ this.b;
      if (repeat && this.b) {
        // The extra repeat cycle can expose different flag values to interrupts.
        const adjusted = this.b + (negative ? -1 : 1);
        const half = carry ? (this.b ^ adjusted) & H : 0;
        this.f = (this.b & S) | ((address >>> 8) & XY) | negative
          | (carry ? C : 0) | half | parity(parityInput ^ ((carry ? adjusted : this.b) & 7));
        return true;
      }
      this.f = signZero(this.b) | negative | (carry ? H | C : 0) | parity(parityInput);
      return false;
    }
  };
})();
