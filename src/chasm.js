// The ceiling spiders, their threads and Horace share the ULA screen and its attributes.
class ChasmScene {
  constructor(game) {
    this.game = game;
    this.mem = game.mem;
  }

  spiders() {
    const g = this.game, m = this.mem;
    for (let i = 0; i < 4; i++) {
      const p = 0x690f + 12 * i;
      if (m[p]) continue;
      if (!m[0x5ed8] || --m[0x5ed8] === 0) {
        m[0x5ed8] = g.random(2) + 4;
        m.copyWithin(p, 0x68c5, 0x68d1);
        m[p + 3] = 3;
        g.setWord(p + 4, 0x405e);
        m[0x5fc9 + 2*i] = 30;
        m[0x5fca + 2*i] = m[0x5ed4];
        const bg = 0x5eda + 36*i;
        m.fill(0, bg, bg + 32);
        m.fill(0x30, bg + 32, bg + 36);
      }
      break;
    }
    for (let i = 0; i < 4; i++) {
      const p = 0x690f + 12*i;
      if (!m[p]) continue;
      const old = g.word(p + 4);
      let dir = m[p + 3], next = old + (dir === 1 ? 1 : -1);
      const attr = hillAttr(next) + (dir === 1 ? 1 : 0);
      if ((m[attr] & 7) === 2 || (m[attr-32] & 7) === 2 || (next & 31) === 31) {
        dir = 4 - dir;
        next = old;
      }
      if ((next & 31) === 30 || (next & 31) === 9) {
        dir = 4 - dir;
        next = old;
      }
      if (next !== old) g.tiles(old, 0x5eda, 2, 2);
      m[p + 3] = dir;
      g.setWord(p + 4, next);
      m[p + 6] ^= 1;
      g.tiles(next, m[p + 6] ? 0x65a6 : 0x65c6, 2, 2, 0x32);
    }
  }

  drawThreads(erase = false) {
    const g = this.game, m = this.mem;
    for (let t = 0x5fc9; t < 0x5fd1; t += 2) {
      if (!m[t]) continue;
      if (erase) this.erasedRows += m[t+1];
      else this.drawnRows += m[t+1];
      for (let row = 0; row < m[t+1]; row++) {
        if (!erase) {
          for (let j = 0; j < 8; j++) {
            const bit = g.randomPair() & 1;
            m[0x5fd1+j] = bit;
            m[0x5fd9+j] = bit ? 0 : 128;
          }
        }
        g.tiles(hillRow(0x4080 + (m[t] & 127), row),
          erase ? 0x669e : 0x5fd1, 2, 1, erase ? 0x30 : 0x31);
      }
    }
  }
  updateThreads() {
    const m = this.mem, len = this.game.word(0x5fbe) + 1;
    this.drawThreads(true);
    if (m[0x5fbd] === 2) {
      const beat = --m[0x5fc5];
      if (!beat) m[0x5fbd] = 3;
      m[len] += ((beat & 4) || !beat) ? 1 : -1;
    } else if (m[0x5fbd] === 3 && --m[0x5fc4] === 0) {
      m[0x5fc4] = 4;
      if (m[len]) m[len]--;
    }
    for (let i = 0; i < 4; i++) {
      const p = 0x690f + 12*i, t = 0x5fc9 + 2*i;
      if (m[p] && m[t]) m[t] = (m[p+4] & 31) | (m[p+3] === 3 ? 128 : 0);
    }
    if (!m[0x5fbd]) this.drawThreads();
  }

  // $79B7. Jump from column six on the bank, or during the free phase on the current thread.
  tryCatch(x) {
    const g = this.game, m = this.mem, ride = m[0x5fbd];
    m[0x5fc8] = 0;
    const current = g.word(0x5fbe);
    if (ride && (ride !== 3 || m[0x5fc6] || !m[current + 1])) return;
    const next = ride ? current + 2 : 0x5fc9;
    const gap = (m[next] & 127) - x;
    if ((ride || x === 6) && (m[next] & 128) && gap >= 2 && gap <= 8) {
      const i = m[0x5fc0]++;
      m[0x5fbd] = 0;
      m[0x5fbc] = 1;
      g.setWord(0x5fbe, 0x5fc9 + 2*i);
      m[0x6912 + 12*i] = 3;
    } else if (ride) {
      m[0x5fc4] = m[0x5fc6] = 1;
    } else {
      m[0x68f8] = m[0x5fc8] = 1;
      return;
    }
    m[0x5eca]++;
    g.sound('impact');
  }
  transfer(old) {
    const m = this.mem;
    const phase = ++m[0x5fbc];
    let pos = hillRow(old + 1, phase < 4 ? -1 : 1);
    if (pos <= 0x40a0) pos = 0x40a0 + (pos & 31);
    const target = m[this.game.word(0x5fbe)] & 31;
    if ((pos & 31) >= target - 1 || phase === 5) {
      m[0x5fbd] = m[0x5fc6] = 1;
      m[0x5fc4] = 4;
      m[0x5fbc] = 0;
    }
    return pos;
  }
  ride(old) {
    const g = this.game, m = this.mem, thread = g.word(0x5fbe);
    const x = (m[thread] & 31) - 1, length = m[thread + 1];
    let pos = (old & ~31) + x;
    const target = hillRow(0x40a0 + x, length);
    if (!length) m[0x6901] = 1;
    if (pos !== target) {
      if (pos < target) m[0x5fc4] = 4;
      pos = hillRow(pos, pos < target ? 1 : -1);
    } else if (m[0x5fbd] === 1) {
      m[0x5fbd] = 2;
      m[0x5fc5] = 6;
    }
    const swing = m[0x5fc6];
    const poses = [0x5b00,0x5b00,0x5d7e,0x5e06,0x5b20,0x5e06,0x5d7e,0x5b00];
    if (swing > 1 && swing < 7) pos += swing === 4 ? 2 : 1;
    if (swing) m[0x5fc6] = (swing + 1) & 7;
    const retainPose = m[0x5fbd] === 3 && (m[0x5fc6] === 3 || m[0x5fc6] === 4);
    if (retainPose && m[0x5fc6] === 4) pos++;
    if (!retainPose) g.setWord(0x690a, poses[swing]);
    return pos;
  }
  descend(pos) {
    const g = this.game, m = this.mem;
    g.sound('impact');
    if (pos > 0x50bb) {
      m[0x68e7] = 1;
      return pos;
    }
    g.setWord(0x690a, m[0x5fc7]++ & 1 ? 0x5e66 : 0x5e46);
    return hillRow(pos, 1);
  }
  player(keys) {
    const g = this.game, m = this.mem;
    if (!m[0x6906]) g.initPlayer(hillRow(g.word(0x5fba), -1), 0x30);
    const old = g.word(0x6908);
    let pos = old;
    if (!m[0x68f8] && !m[0x5fbc]) {
      if ((keys & 14) === 2 && m[0x5fbd] && (old & 31) >= 28) m[0x68f7] = m[0x5fbd] = 0;
      if (m[0x68f7] && (keys & 9) === 1) {
        this.tryCatch(old & 31);
        if (m[0x5fbc]) this.drawThreads();
      }
    }
    if (m[0x5fbc]) pos = this.transfer(old);
    else if (m[0x68f8]) pos = g.jump(old);
    else if (!m[0x68f7]) pos = this.descend(old);
    else if (m[0x5fbd]) pos = this.ride(old);
    else if (keys & 12) {
      const next = old + (keys & 8 ? -1 : 1);
      if ((next & 7) !== 7) pos = next;
    }
    if (!m[0x5fc0] && --m[0x6904] === 0) {
      m[0x6904] = 2;
      g.sound('step');
    }
    if (old !== pos) g.tiles(old, 0x6972, 2, 2);
    g.setWord(0x6908, pos);
    if (m[0x5fbd]) this.drawThreads();
    g.tiles(pos, g.word(0x690a), 2, 2, 0x31);
    g.advancePose();
  }

  tick(keys) {
    const g = this.game;
    this.erasedRows = this.drawnRows = 0;
    this.spiders();
    this.updateThreads();
    g.score += this.mem[0x5eca] * 100;
    this.mem[0x5eca] = 0;
    g.hud(0x30);
    this.player(keys);
  }
  advance(keys) {
    const g = this.game, m = this.mem;
    if (m[0x68e7]) {
      g.hold(0x3000 * 26 / 3500);
      enterLair(g, keys);
    } else if (m[0x6901]) {
      const pos = g.word(0x6908);
      g.tiles(pos, 0x6972, 2, 2);
      g.setWord(0x6908, pos - 32);
      g.die();
    } else {
      this.tick(keys);
      // $7332 clears old segments. Each new segment also consumes eight RNG samples.
      // A catch can draw the threads twice; releasing at the bank can skip the redraw.
      g.hold(102 + this.erasedRows * 0.38 + this.drawnRows * 0.86);
    }
  }
}
