import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { runInNewContext } from 'node:vm';

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const {MountainGame, assets} = runInNewContext(
  ['src/hillworld.js', 'src/hills.js', 'src/chasm.js', 'src/lair.js', 'assets/hills.js', 'assets/chasm.js']
    .map(read).join('\n') + '\n;({MountainGame, assets:hillAssets})', {atob});
const traces = JSON.parse(read('test/chasm.json'));
const approach = JSON.parse(read('test/hills.json')).crossing.frames;

for (const [name, trace] of Object.entries(traces)) {
  test('Z hor přes propast do doupěte: ' + name, () => {
    const seeds = name === 'crossing' ? undefined : assets.seeds.concat(trace.seeds);
    const game = new MountainGame(assets, seeds);
    for (const f of approach.slice(0, -1)) game.advance(f.keys);
    let ms = 0, originalMs = 0;
    for (const [i, f] of trace.frames.entries()) {
      const timeline = game.advance(f.keys);
      const at = name + ' #' + (i + 1);
      const m = game.mem;
      if (i > 0) {
        ms += timeline.reduce((sum, slice) => sum + slice.ms, 0);
        originalMs += f.cycles / 3500;
      }
      assert.deepEqual(Array.from(timeline, event => event.tone).filter(Boolean), f.audio, at + ' zvuky');
      assert.deepEqual([game.word(0x6908), game.word(0x690a), m[0x68f8], m[0x6901], m[0x6902], game.score],
        [f.pos, f.sprite, f.jump, f.hit, f.serum, f.score], at + ' Horace');
      assert.deepEqual([m[0x5fbd], m[0x5fbc], m[0x5fc0], m[0x5fc6]],
        [f.grip, f.transfer, f.caught, f.swing], at + ' zavěšení');
      assert.equal(Buffer.from(m.slice(0x5fc9, 0x5fd1)).toString('hex'), f.threads, at + ' vlákna');
      assert.equal(Buffer.from(m.slice(0x690f, 0x693f)).toString('hex'), f.actors, at + ' pavouci');
      assert.equal(createHash('sha256').update(game.screen).digest('hex'), f.screen, at + ' obraz');
    }
    assert.equal(game.phase, 'lair');
    assert.equal(game.mem[0x5fc0], 4);
    assert.ok(Math.abs(ms - originalMs) < originalMs * 0.01, 'doba průchodu propastí');
  });
}
