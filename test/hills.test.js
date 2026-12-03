import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { runInNewContext } from 'node:vm';

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const {MountainGame, assets} = runInNewContext(
  ['src/hillworld.js', 'src/hills.js', 'src/chasm.js', 'assets/chasm.js', 'assets/hills.js'].map(read).join('\n') +
  '\n;({MountainGame, assets:hillAssets})', {atob});
const traces = JSON.parse(read('test/hills.json'));

for (const [route, trace] of Object.entries(traces)) {
  test('Přehrání Z80 po jednotlivých krocích: ' + route, () => {
    const game = new MountainGame(assets, route === 'crossing' ? undefined : trace.seeds);
    let displayMs = 0;
    let originalMs = 0;
    for (const [i, ref] of trace.frames.entries()) {
      const timeline = game.advance(ref.keys);
      const where = route + ' #' + (i + 1);
      const audio = Array.from(timeline, event => event.tone).filter(Boolean);
      displayMs += timeline.reduce((sum, slice) => sum + slice.ms, 0);
      originalMs += ref.cycles / 3500;
      assert.deepEqual(audio, ref.audio, where + ' zvuk');
      assert.equal(game.score, ref.score, where + ' skóre');
      assert.equal(game.mem[0x6902], ref.serum, where + ' sérum');
      assert.equal(game.word(0x6908), ref.pos, where + ' poloha');
      assert.equal(game.word(0x690a), ref.sprite, where + ' póza');
      assert.equal(game.mem[0x68f8], ref.jump, where + ' skok');
      assert.equal(game.mem[0x6901], ref.hit, where + ' kolize');
      assert.equal(Buffer.from(game.mem.slice(0x690f, 0x6957)).toString('hex'), ref.actors, where + ' pavouci');
      assert.equal(createHash('sha256').update(game.screen).digest('hex'), ref.screen, where + ' obraz');
    }
    const last = trace.frames.at(-1);
    assert.equal(game.phase, {0x6075:'hills', 0x6398:'chasm', 0x604a:'over'}[last.pc]);
    if (game.phase !== 'hills') assert.ok(Math.abs(displayMs - originalMs) < originalMs * 0.01,
      'délka dokončené trasy ' + displayMs + ' ms, reference ' + originalMs + ' ms');
  });
}
