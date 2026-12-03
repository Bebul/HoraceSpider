import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { runInThisContext } from 'node:vm';
import { readSnapshot } from '../src/snapshot.js';

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const Game = runInThisContext(['src/z80.js', 'assets/program.js', 'src/game.js'].map(read).join('\n') + '\nHoraceGame');
const hills = JSON.parse(read('test/hills.json'));
const chasm = JSON.parse(read('test/chasm.json'));
const stops = new Set([0x6075, 0x6398, 0x64bf, 0x604a]);
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const lairFields = {
  stamp: 0x68f8, streak: 0x68fc, standing: 0x68f7, direction: 0x6907, remaining: 0x68ea,
  effect: 0x696f, wave: 0x6900, difficulty: 0x5ed9, trapTime: 0x68f0,
  threadLength: 0x5ed4, targetWaves: 0x68ff,
};

test('Úplná počáteční RAM a vstupní adresa odpovídají dodanému snapshotu', () => {
  const saved = readSnapshot(readFileSync(new URL('../ZX/HSPIDER.Z80', import.meta.url)));
  const game = new Game();
  assert.deepEqual(game.mem.subarray(0x4000), saved.ram);
  assert.deepEqual([game.cpu.pc, game.cpu.sp], [saved.pc, saved.sp]);
});

function replay(frames, name) {
  const game = new Game();
  game.startKey = true;
  for (const [i, f] of frames.entries()) {
    game.keys = f.keys;
    const start = game.cpu.t;
    const at = name + ' #' + (i + 1);
    game.edges.length = 0;
    const sounds = [], messages = [];
    let soundReturn = null;
    const result = game.run(30e6, z => {
      if (z.t !== start && stops.has(z.pc)) return true;
      if (!f.messages) return false;
      if (z.pc === soundReturn) soundReturn = null;
      if ((z.pc === 0x03b5 || z.pc === 0x6df1) && soundReturn === null) {
        const hex = n => n.toString(16).padStart(4, '0');
        sounds.push(z.pc === 0x03b5 ? 'rom-' + hex(z.de) + '-' + hex(z.hl)
          : {0:'step', 3:'impact', 4:'stamp'}[z.b]);
        soundReturn = z.read16(z.sp);
      }
      if (z.pc === 0x6e77) messages.push({id:game.mem[0x68e9], serum:game.mem[0x6902], screen:sha(game.screen)});
      return false;
    });
    assert.equal(result, 'stop', at);
    assert.equal(game.cpu.pc, f.pc, at + ' smyčka');
    const m = game.mem;
    assert.deepEqual([game.cpu.read16(0x6908), game.cpu.read16(0x690a), m[0x6901], m[0x6902], game.score],
      [f.pos, f.sprite, f.hit, f.serum, f.score], at + ' postava a skóre');
    assert.equal(sha(game.screen), f.screen, at + ' displej');
    if (f.actors) assert.equal(Buffer.from(m.slice(0x690f, 0x690f + f.actors.length / 2)).toString('hex'), f.actors, at + ' pavouci');
    if (i && f.cycles) assert.equal(game.cpu.t - start, f.cycles, at + ' T-stavy');
    if (f.messages) {
      for (const [field, address] of Object.entries(lairFields)) assert.equal(m[address], f[field], at + ' ' + field);
      assert.deepEqual(sounds, f.audio, at + ' zvuky');
      assert.deepEqual(messages, f.messages, at + ' zprávy');
    }
  }
  return game;
}

for (const [name, route] of Object.entries(hills)) {
  test('Překlad od uloženého PC přes hory bez dosazení náhody – ' + name, () => replay(route.frames, name));
}
for (const [name, route] of Object.entries(chasm)) {
  test('Překlad od titulku až do doupěte – ' + name, () =>
    replay([...hills.crossing.frames.slice(0, -1), ...route.frames], name));
}
for (const [name, route] of Object.entries(JSON.parse(read('test/lair.json')))) {
  test('Celý okruh od titulku, přes doupě a zpět do hor – ' + name, () => {
    const game = replay([...hills.crossing.frames.slice(0, -1), ...chasm.crossing.frames, ...route.frames], name);
    assert.equal(game.round, 2);
    assert.equal(game.phase, 'hills');
  });
}

const campaign = JSON.parse(read('test/campaign.json'));
for (const [name, checkpoints] of Object.entries(campaign)) {
  test('Titulek, reproduktor a dispečer hry podle Z80 – ' + name, () => {
    const game = new Game(), m = game.mem;
    for (const [i, f] of checkpoints.entries()) {
      if (f.action === 'start') game.startKey = true;
      if (f.action === 'endScene') m[0x68e7] = 1;
      if (f.action === 'endWave') m[0x68ea] = m[0x696f] = 0;
      const start = game.cpu.t, at = name + ' #' + (i + 1);
      game.edges.length = 0;
      const result = game.run(f.cycles + 100, z => z.t > start && z.pc === f.pc);
      assert.equal(result, 'stop', at);
      assert.equal(game.cpu.t - start, f.cycles, at + ' délka');
      assert.equal(game.cpu.r, f.refresh, at + ' registr R');
      assert.equal(createHash('sha256').update(game.screen).digest('hex'), f.screen, at + ' obraz');
      assert.equal(game.edges.length, f.pulses, at + ' počet hran reproduktoru');
      const edges = Buffer.alloc(4 * game.edges.length);
      game.edges.forEach((t, i) => edges.writeUInt32LE(t - start, 4 * i));
      assert.equal(createHash('sha256').update(edges).digest('hex'), f.sound, at + ' čas každé hrany');
      assert.deepEqual([m[0x6902], m[0x6900], m[0x68ff], m[0x5ffa], m[0x5ed9], m[0x5ed4], m[0x68f0]],
        [f.serum, f.wave, f.waves, f.spiders, f.hill, f.length, f.trap], at + ' vlny a obtížnost');
      assert.equal(Buffer.from(m.slice(0x68c0, 0x68c5)).toString('hex'), f.hi, at + ' rekord');
    }
  });
}
