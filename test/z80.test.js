import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const source = readFileSync(new URL('../src/z80.js', import.meta.url), 'utf8');
const Z80 = runInNewContext(source + '\nZ80');

const arithmeticFlags = (result, half, overflow, negative, carry) =>
  (result & 0xa8) | (result === 0 ? 0x40 : 0) | (half ? 0x10 : 0)
    | (overflow ? 4 : 0) | (negative ? 2 : 0) | (carry ? 1 : 0);

test('Z80 register banks, index halves and refresh counter', () => {
  const z = new Z80();
  z.af = 0xa153;
  z.bc = 0x2345;
  z.de = 0x6789;
  z.hl = 0x0fed;
  assert.deepEqual([z.a, z.f, z.b, z.c, z.d, z.e, z.h, z.l], [0xa1, 0x53, 0x23, 0x45, 0x67, 0x89, 0x0f, 0xed]);

  z.af2 = 0xbe01;
  z.bc2 = 0x9abc;
  z.de2 = 0x7643;
  z.hl2 = 0x2135;
  z.exAF();
  z.exx();
  assert.deepEqual([z.af, z.bc, z.de, z.hl], [0xbe01, 0x9abc, 0x7643, 0x2135]);
  assert.deepEqual([z.af2, z.bc2, z.de2, z.hl2], [0xa153, 0x2345, 0x6789, 0x0fed]);

  z.ix = 0x0625;
  z.iy = 0xa184;
  z.ixh = 0x13;
  z.iyl = 0x28;
  assert.deepEqual([z.ix, z.iy, z.ixl, z.iyh], [0x1325, 0xa128, 0x25, 0xa1]);
  z.r = 0xff;
  z.refresh();
  assert.equal(z.r, 0x80);
  z.r = 0x7d;
  z.refresh(4);
  assert.equal(z.r, 1);
});

test('Z80 little-endian memory and stack operations wrap around 64 KiB', () => {
  const z = new Z80();
  z.write16(0xffff, 0x1234);
  assert.deepEqual([z.read8(0xffff), z.read8(0), z.read16(-1)], [0x34, 0x12, 0x1234]);
  z.sp = 1;
  z.push(0x5678);
  z.push(0xabcd);
  assert.deepEqual([z.sp, z.read8(0), z.read8(0xffff), z.read8(0xfffe), z.read8(0xfffd)],
    [0xfffd, 0x56, 0x78, 0xab, 0xcd]);
  assert.deepEqual([z.pop(), z.pop(), z.sp], [0xabcd, 0x5678, 1]);
});

test('Z80 eight-bit addition and subtraction set flags across all operands and carries', () => {
  const z = new Z80();
  const signed = value => value < 128 ? value : value - 256;
  for (let left = 0; left < 256; left++) {
    for (let right = 0; right < 256; right++) {
      for (let carry = 0; carry < 2; carry++) {
        const sum = left + right + carry;
        const signedSum = signed(left) + signed(right) + carry;
        const sumFlags = arithmeticFlags(sum & 255, (left % 16) + (right % 16) + carry >= 16,
          signedSum < -128 || signedSum > 127, false, sum >= 256);
        assert.equal((z.add8(left, right, carry) << 8) | z.f, ((sum & 255) << 8) | sumFlags);

        const difference = left - right - carry;
        const signedDifference = signed(left) - signed(right) - carry;
        const differenceFlags = arithmeticFlags(difference & 255, (left % 16) < (right % 16) + carry,
          signedDifference < -128 || signedDifference > 127, true, difference < 0);
        assert.equal((z.sub8(left, right, carry) << 8) | z.f, ((difference & 255) << 8) | differenceFlags);
      }
    }
  }
  z.cp8(0, 0x28);
  assert.equal(z.f, 0xbb);
  z.a = 0x80;
  assert.equal(z.neg(), 0x80);
  assert.equal(z.f, 0x87);
});

test('Z80 increments, bit tests, shifts and rotates preserve the appropriate flags', () => {
  const z = new Z80();
  z.f = 1;
  assert.deepEqual([z.inc8(0x7f), z.f], [0x80, 0x95]);
  assert.deepEqual([z.dec8(0x80), z.f], [0x7f, 0x3f]);
  z.bit(7, 0xa8);
  assert.equal(z.f, 0xb9);
  z.bit(3, 0, 0x2800);
  assert.equal(z.f, 0x7d);
  assert.deepEqual([z.rotate('SRA', 0x81), z.f], [0xc0, 0x85]);
  assert.deepEqual([z.rotate('SRL', 0x01), z.f], [0, 0x45]);
  assert.deepEqual([z.rotate('RLA', 0x80), z.f], [1, 0x45]);
  assert.deepEqual([z.rotate('SLL', 0x80), z.f], [1, 1]);
  z.a = 0x10;
  z.f = 0x68;
  z.scf(0);
  assert.equal(z.f, 0x69);
  z.ccf(z.f);
  assert.equal(z.f, 0x50);
});

test('Z80 logical, 16-bit and decimal operations share register flags correctly', () => {
  const z = new Z80();
  assert.deepEqual([z.and8(0x82, 0x81), z.f], [0x80, 0x90]);
  assert.deepEqual([z.or8(0x80, 0x01), z.f], [0x81, 0x84]);
  assert.deepEqual([z.xor8(0xa0, 0xa0), z.f], [0, 0x44]);
  assert.deepEqual([z.add16(0x0fff, 0xf001), z.f], [0, 0x55]);
  assert.deepEqual([z.adc16(0x7fff, 0), z.f], [0x8000, 0x94]);
  assert.deepEqual([z.sbc16(0x8000, 1), z.f], [0x7fff, 0x3e]);
  z.a = z.add8(0x99, 1);
  z.daa();
  assert.deepEqual([z.a, z.f], [0, 0x55]);
  z.a = z.sub8(0x10, 0x01);
  z.daa();
  assert.deepEqual([z.a, z.f], [0x09, 0x0e]);
  z.iff2 = true;
  z.f = 1;
  assert.deepEqual([z.loadAR(0), z.f], [0, 0x45]);
  z.iff2 = false;
  assert.deepEqual([z.loadAR(0), z.f], [0, 0x41]);
  z.a = 0x12;
  z.hl = 0x4000;
  z.write8(z.hl, 0x34);
  z.rld();
  assert.deepEqual([z.a, z.read8(z.hl), z.f], [0x13, 0x42, 1]);
  z.rrd();
  assert.deepEqual([z.a, z.read8(z.hl), z.f], [0x12, 0x34, 5]);
});

test('Z80 repeating block operations preserve byte order and stop at the right count', () => {
  const z = new Z80();
  z.a = 0x20;
  z.hl = 0xffff;
  z.de = 0x2000;
  z.bc = 2;
  z.f = 0xc3;
  z.write8(0xffff, 0x02);
  z.write8(0, 0x10);
  assert.equal(z.block('LDIR', 0x2800), true);
  assert.deepEqual([z.hl, z.de, z.bc, z.read8(0x2000), z.f], [0, 0x2001, 1, 0x02, 0xed]);
  assert.equal(z.block('LDIR', 0x2800), false);
  assert.deepEqual([z.hl, z.de, z.bc, z.read8(0x2001), z.f], [1, 0x2002, 0, 0x10, 0xc1]);

  z.a = 0x02;
  z.hl = 0x2001;
  z.bc = 3;
  assert.equal(z.block('CPDR', 0x1000), true);
  assert.deepEqual([z.hl, z.bc, z.f], [0x2000, 2, 0x87]);
  assert.equal(z.block('CPDR', 0x1000), false);
  assert.deepEqual([z.hl, z.bc, z.f], [0x1fff, 1, 0x47]);
});

test('Z80 I/O sees the 16-bit port and current time before input and after output counter updates', () => {
  const calls = [];
  const z = new Z80({
    input: (port, time) => { calls.push(['input', port, time]); return 0xfe; },
    output: (port, value, time) => calls.push(['output', port, value, time]),
  });
  z.t = 125;
  z.bc = 0x02ff;
  z.hl = 0xffff;
  assert.equal(z.block('INIR', 0x2800), true);
  assert.deepEqual([z.bc, z.hl, z.read8(0xffff), z.f], [0x01ff, 0, 0xfe, 0x2e]);
  z.t = 146;
  assert.equal(z.block('INIR', 0x2800), false);
  assert.deepEqual([z.bc, z.hl, z.read8(0), z.f], [0x00ff, 1, 0xfe, 0x46]);
  z.t = 162;
  z.bc = 0x0202;
  z.hl = 0;
  assert.equal(z.block('OUTD'), false);
  assert.deepEqual([z.bc, z.hl, z.f], [0x0102, 0xffff, 0x13]);
  assert.deepEqual(calls, [
    ['input', 0x02ff, 125],
    ['input', 0x01ff, 146],
    ['output', 0x0102, 0xfe, 162],
  ]);
});
