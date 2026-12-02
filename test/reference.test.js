import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { runInNewContext } from 'node:vm';
import { readSnapshot } from '../src/snapshot.js';

const read = path => readFileSync(new URL('../' + path, import.meta.url));
const sha = data => createHash('sha256').update(data).digest('hex');
const snapshot = readSnapshot(read('ZX/HSPIDER.Z80'));
const screens = runInNewContext(read('assets/screens.js') + '\nscreens');
const atlas = runInNewContext(read('assets/atlas.js') + '\natlas');
const decodeScreen = runInNewContext(read('src/display.js') + '\ndecodeScreen');

test('originální registry, RAM a titulní displej', () => {
  assert.equal(snapshot.pc, 0x6E05);
  assert.equal(snapshot.sp, 0x7FF8);
  assert.equal(sha(snapshot.ram), '15cff3176548a77ba9d930ac16f34e3d4f1b8682e11790c3610c170f27b9027e');
  assert.deepEqual(Buffer.from(snapshot.ram.slice(0, 6912)), Buffer.from(screens.titulek, 'base64'));
});

test('obrazy tří scén odpovídají výstupu Z80', () => {
  const hashes = {
    hory: '2e66061986c7e30a79f6bb225f84de729f541f37deff7dddacd6b9bee153eca5',
    propast: '037ef1af8758c0f2bba63ee6ff6a6e6ec648338696fd993ecac8d0b7cce1c802',
    doupe: 'e9aac32499d5c14653c1ecb21649bd5701f8bb32f3d4b40e2a3956cc2b9206b3',
  };
  for (const [name, hash] of Object.entries(hashes)) {
    const screen = Buffer.from(screens[name], 'base64');
    assert.equal(screen.length, 6912);
    assert.equal(sha(screen), hash, name);
  }
});

test('dekodér displeje překládá třetiny, scanliny, BRIGHT a FLASH', () => {
  const bytes = Buffer.alloc(6912);
  // x=24, y=145: third screen bank, cell row 2, scanline 1.
  bytes[0x1143] = 0x40;
  bytes[6144 + 18 * 32 + 3] = 0xCA; // bright red ink, blue paper, flash
  const p = (145 * 256 + 24) * 4;
  assert.deepEqual(Array.from(decodeScreen(bytes).slice(p, p + 8)), [0,0,255,255,255,0,0,255]);
  assert.deepEqual(Array.from(decodeScreen(bytes, true).slice(p, p + 8)), [255,0,0,255,0,0,255,255]);
});

test('adresy směrových snímků a sítí se shodují s tabulkami v RAM', () => {
  const ram = Buffer.from(snapshot.ram);
  const word = a => ram.readUInt16LE(a - 0x4000);
  for (let d = 0; d < 4; d++) {
    assert.equal(atlas[d].frames[0].address, word(0x5D36 + 2 * d));
    assert.equal(atlas[d].frames[1].address, word(0x5DBE + 2 * d));
  }
  const web = atlas.find(g => g.name === 'Články sítě');
  for (const [i, frame] of web.frames.entries()) assert.equal(frame.address, word(0x654C + 2 * i));
  const png = read('assets/sprites.png');
  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  for (const {frames} of atlas) for (const frame of frames) {
    assert.ok(frame.x >= 0 && frame.x + frame.w <= width);
    assert.ok(frame.y >= 0 && frame.y + frame.h <= height);
    assert.equal(frame.attrs.length * 8, frame.w);
  }
});
