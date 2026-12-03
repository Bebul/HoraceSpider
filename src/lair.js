// Arrival only: $6514, $6EA5–6F7D and the opening tick at $64B3.
// All ten possible spawn sites are at an outer end of a web level.
function enterLair(game, keys) {
  const m = game.mem;
  m.fill(0, 0x4000, 0x5b00);
  m.fill(0, 0x690f, 0x6967);
  m[0x68e7] = m[0x6901] = m[0x6900] = m[0x696f] = 0;
  m[0x5ffa] = m[0x68ea] = 3;
  m[0x5ffb] = 0;
  m[0x5ffc] = 2;
  m[0x5ffd] = 4;
  for (let level = 0; level < 5; level++) {
    for (let x = 0; x < 32; x += 4) {
      let pattern;
      do { pattern = game.random(2) & 7; } while (pattern < 1 || pattern > 4);
      const source = game.word(0x654c + 2*(pattern - 1));
      m.copyWithin(0x5bd5, source, source + 16);
      const cell = hillRow(0x4000 + x, 3 + 4*level);
      game.tiles(cell, 0x5bcd, 4, 1, 0x38);
      m.set(m.subarray(0x5bc0, 0x5bc4), hillAttr(cell));
    }
  }
  for (let x = 0; x < 32; x += 4) game.tiles(hillRow(0x4000 + x, 23), 0x5ce6, 4, 1, 0x38);
  game.hold(185); // $6EA5 builds the web before adding ladders and the HUD.
  for (let level = 0; level < 5; level++) {
    for (let ladder = 0; ladder < 3; ladder++) {
      let column;
      do { column = game.random(2) & 7; } while (!column);
      game.tiles(hillRow(0x4003 + 4*(column-1), 6 + 4*level), 0x5d06, 2, 3, 7);
    }
  }
  game.text(0, 0, 'SERUM      SCORE        HI      ', 7);
  game.text(0, 27, String(game.high).padStart(5), 7);
  game.hud(7);

  let spawn;
  do { spawn = game.random(3) & 15; } while (spawn >= 10);
  const old = game.word(0x5bed + 2*spawn);
  m.copyWithin(0x690f, 0x68c5, 0x68d1);
  game.setWord(0x6913, old);
  m[0x6910] = 1;
  m.fill(0, 0x5eda, 0x5efe);
  if ((game.random(2) & 7) < 3) {
    m[0x6910] = 2;
    let pos = old;
    if ((old & 31) === 30) m[0x6912] = 3;
    else {
      pos++;
      game.tiles(old, 0x5eda, 2, 2);
      game.tiles(pos, 0x5eda, 2, 2, null, true);
    }
    game.setWord(0x6913, pos);
    m[0x6915] = 1;
    game.tiles(pos, 0x65a6, 2, 2, 2);
  }
  game.initPlayer(0x50c0, 0);
  let pos = 0x50c1;
  if (keys & 8) {
    pos = 0x50c0;
    m[0x6907] = 3;
    game.advancePose();
  } else {
    game.tiles(0x50c0, 0x6972, 2, 2);
    game.tiles(pos, 0x6972, 2, 2, null, true);
  }
  game.setWord(0x6908, pos);
  game.tiles(pos, game.word(0x690a), 2, 2, 4);
  game.advancePose();
  game.phase = 'lair';
  game.hold(0);
}
