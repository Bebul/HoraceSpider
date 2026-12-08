// Coordinates are in 8-pixel cells. Actors occupy 2 × 2 cells, anchored at top left.
const CoopWorld = (() => {
  const floors = 7, sections = 12, right = 46, base = 29;
  const onFloor = y => (y - 1) % 4 === 0;
  const floorOf = y => (y - 1) >> 2;
  const startX = id => id ? right : 0;
  const isCenter = x => x % 4 === 1;
  const cell = (x, y) => floorOf(y) * sections + (x >> 2);
  const spiderStepTicks = 5, trapTicks = 130, repairTicks = 13; // 50 ms per tick.
  const webOffset = 2; // The web starts just below the walking actor's two rows.
  const trappedAt = (w, x, y) => w.spiders.find(s => s.mode === 'trap' && s.x === x && s.y === y + webOffset);
  function random(w, limit) {
    w.rng = (Math.imul(w.rng, 1664525) + 1013904223) >>> 0;
    return Math.floor(w.rng / 4294967296 * limit);
  }
  function place(p) {
    Object.assign(p, {x: startX(p.id), y: base, dx: p.id ? -1 : 1, dy: 0, face: p.id ? 3 : 1,
      stamp: 0, wait: 0, respawn: 0, shield: 40, fall: false, pose: 0, queuedStamp: false});
  }
  function level(w) {
    w.level++;
    w.remaining = 4 + 2 * w.level;
    w.unborn = w.remaining;
    w.cap = Math.min(8, 3 + Math.floor((w.level - 1) / 2));
    w.web = Array.from({length: floors * sections}, () => random(w, 4));
    w.ladders = Array.from({length: floors}, () => {
      const slots = Array.from({length: 11}, (_, i) => 3 + 4*i);
      return Array.from({length: 4}, () => slots.splice(random(w, slots.length), 1)[0]).sort((a,b) => a-b);
    });
    w.spiders = [];
    w.effects = [];
    w.spawnIn = 1;
    for (const p of w.players) {
      if (w.level > 1) p.serum = Math.min(3, p.serum + 1);
      place(p);
    }
  }
  function create(seed) {
    const w = {tick: 0, rng: seed >>> 0, level: 0, nextId: 0, over: false,
      players: [0,1].map(id => ({id, score: 0, serum: 3}))};
    level(w);
    return w;
  }
  function canClimb(w, p, dy) {
    if (!onFloor(p.y)) return p.y + dy >= 1 && p.y + dy <= base;
    return !!w.ladders[floorOf(p.y) - (dy < 0 ? 1 : 0)]?.includes(p.x);
  }
  function player(w, p, mask, stamps) {
    if (!p.serum) return;
    if (p.respawn) {
      if (--p.respawn === 0) place(p);
      return;
    }
    if (p.shield) p.shield--;
    if (mask & 16) p.queuedStamp = true;
    // Phase 5 is the grounded pose until another action actually moves the player.
    if (p.stamp > 0 && p.stamp < 5) {
      if (++p.stamp === 5) stamps.push(p);
      return;
    }
    const vertical = mask & 1 ? -1 : mask & 2 ? 1 : 0;
    const horizontal = mask & 8 ? -1 : mask & 4 ? 1 : 0;
    if (!p.fall) {
      if (vertical && canClimb(w, p, vertical)) { p.dy = vertical; }
      else if (horizontal && onFloor(p.y)) { p.dx = horizontal; p.dy = 0; }
    }
    if (p.wait && --p.wait) return;
    p.wait = 3;
    p.stamp = 0;
    if (onFloor(p.y)) {
      p.fall = false;
      if (p.y < base && isCenter(p.x)) {
        const trap = trappedAt(w, p.x, p.y);
        if (!trap && w.web[cell(p.x, p.y)] === 4) p.fall = true;
        else if (p.queuedStamp) {
          p.stamp = 1;
          p.queuedStamp = false;
          p.dy = 0;
          return;
        }
      }
    }
    p.queuedStamp = false;
    if (p.fall) { p.y++; p.face = 2; p.fall = !onFloor(p.y); }
    else if (p.dy && canClimb(w, p, p.dy)) {
      p.y += p.dy;
      p.face = p.dy < 0 ? 0 : 2;
      if (onFloor(p.y)) p.dy = 0;
    } else {
      p.dy = 0;
      p.x = Math.min(right, Math.max(0, p.x + p.dx));
      p.face = p.dx < 0 ? 3 : 1;
    }
    p.pose ^= 1;
  }
  function finishStamps(w, stamps, events) {
    for (const p of stamps) {
      events.push('stamp');
      const i = cell(p.x,p.y);
      if (!trappedAt(w,p.x,p.y)) w.web[i] = Math.min(4, w.web[i]+1);
    }
    for (const s of w.spiders) {
      if (s.mode !== 'trap') continue;
      const hits = stamps.filter(p => p.x === s.x && p.y + webOffset === s.y);
      if (s.id % 2) hits.reverse();
      for (const p of hits) {
        if (++s.hits === 4) {
          // $752C restores the intact web as the spider starts falling.
          w.web[cell(s.x,s.y-webOffset)] = 0;
          s.mode = 'fall'; s.owner = p.id;
          break;
        }
      }
    }
  }
  function safeEntrance(w, side, floor) {
    const x = startX(side), y = 1+4*floor;
    // The first hole from this edge bounds the pocket a player can shelter in.
    let pocket = 0;
    for (let i=0; i<sections; i++) {
      const col = side ? sections-1-i : i;
      if (w.web[floor*sections+col] === 4) {
        pocket = Math.abs(x-(1+4*col));
        break;
      }
    }
    return spiderFits(w,x,y) && !w.players.some(p => p.serum && !p.respawn && Math.abs(p.y-y)<2 &&
      Math.abs(p.x-x) <= Math.max(1,pocket));
  }
  function spawn(w) {
    const firstSide = random(w,2), firstFloor = random(w,floors);
    let entrance = 2*firstFloor+firstSide;
    for (let i=0; !safeEntrance(w,entrance%2,entrance>>1); i++) {
      if (i===2*floors-1) return;
      entrance = (entrance+1) % (2*floors);
    }
    const side = entrance%2;
    w.spiders.push({id: w.nextId++, x: startX(side), y: 1 + 4*(entrance>>1),
      dx: side ? -1 : 1, dy: 0, mode: 'walk', wait: 4, owner: -1, pose: 0});
    w.unborn--;
    w.spawnIn = 24;
  }
  function enterHole(w, s) {
    if (!onFloor(s.y) || s.y >= base || !isCenter(s.x) ||
        w.web[cell(s.x,s.y)] !== 4 || trappedAt(w,s.x,s.y)) return false;
    s.mode = 'trap';
    s.hits = 0;
    s.owner = -1;
    s.y += webOffset;
    s.dy = 0;
    s.repairing = false;
    s.wait = trapTicks;
    return true;
  }
  function spiderFits(w, x, y, moving) {
    return !w.spiders.some(s => s !== moving && (s.mode === 'walk' || s.mode === 'trap') &&
      Math.abs(x-s.x)<2 && (Math.abs(y-s.y)<2 ||
        (s.mode === 'trap' && y+webOffset === s.y)));
  }
  function repairTargets(w) {
    const targets = new Map();
    const available = w.spiders.filter(s => s.mode === 'walk' && !(s.patrolUntil > w.tick));
    for (let i=0; i<w.web.length && available.length; i++) {
      if (w.web[i] !== 4) continue;
      const x = 1 + 4*(i % sections), y = 1 + 4*Math.floor(i/sections);
      if (trappedAt(w,x,y)) continue;
      let nearest = 0, distance = Infinity;
      for (const [j,s] of available.entries()) {
        const cost = Math.abs(x-s.x) + 2*Math.abs(y-s.y);
        if (cost < distance) { nearest = j; distance = cost; }
      }
      const [spider] = available.splice(nearest,1);
      targets.set(spider,{x,y});
    }
    return targets;
  }
  function climbSpider(w, s, dy) {
    if (!spiderFits(w,s.x,s.y+dy,s)) return false;
    s.y += dy;
    s.dy = dy;
    return true;
  }
  function walk(w, s, goal) {
    if (s.dy && !onFloor(s.y)) {
      if (!climbSpider(w,s,s.dy)) s.dy = -s.dy;
      return;
    }
    s.dy = 0;
    if (!goal && s.y < base && isCenter(s.x)) {
      const i = cell(s.x,s.y);
      if (w.web[i] > 0 && w.web[i] < 4) {
        if (s.repairing) w.web[i]--;
        s.repairing = w.web[i] !== 0;
        if (s.repairing) s.wait = repairTicks;
        return;
      }
    }
    s.repairing = false;
    if (goal && goal.y !== s.y) {
      const dy = Math.sign(goal.y-s.y);
      const ladders = w.ladders[floorOf(s.y) - (dy < 0 ? 1 : 0)];
      const cost = x => 2*Math.abs(x-s.x) + Math.abs(x-goal.x);
      const x = ladders.reduce((a,b) => cost(a) <= cost(b) ? a : b);
      if (x === s.x) {
        if (climbSpider(w,s,dy)) return;
        s.patrolUntil = w.tick + 4*spiderStepTicks;
      } else s.dx = Math.sign(x-s.x);
    } else if (goal && goal.x !== s.x) s.dx = Math.sign(goal.x-s.x);
    else {
      const dy = random(w,2) ? 1 : -1;
      if (canClimb(w,s,dy) && random(w,3) === 0 && climbSpider(w,s,dy)) return;
    }
    if (s.x + s.dx < 0 || s.x + s.dx > right) s.dx = -s.dx;
    const nextX = s.x+s.dx;
    if (spiderFits(w,nextX,s.y,s)) s.x = nextX;
    else {
      // Give a blocked spider time to move away before assigning it another hole.
      s.dx = -s.dx;
      s.patrolUntil = w.tick + 4*spiderStepTicks;
    }
  }
  function step(w, masks) {
    const events = [];
    w.tick++;
    if (w.over) return events;
    for (const fx of w.effects) fx.age++;
    w.effects = w.effects.filter(fx => fx.age < 8);
    if (!w.remaining && !w.effects.length) { level(w); return ['level']; }
    if (w.unborn && w.spiders.length < w.cap && --w.spawnIn <= 0) spawn(w);
    const stamps = [];
    for (const p of w.players) player(w,p,masks[p.id],stamps);
    finishStamps(w,stamps,events);
    const targets = repairTargets(w);
    for (const s of w.spiders) {
      if (s.mode === 'fall') {
        s.y++;
        if (!onFloor(s.y) || enterHole(w,s)) continue;
        // $7536–$75A9: inspect the web on the landing floor before removing the spider.
        if (s.y < base) {
          const i = cell(s.x,s.y);
          if (w.web[i] > 0 && w.web[i] < 4) w.web[i]--;
        }
        w.players[s.owner].score += 100;
        w.remaining--;
        w.effects.push({x:s.x,y:s.y,age:0});
        s.mode = 'gone';
        events.push('impact');
      } else if (s.mode === 'walk' && enterHole(w,s)) {
        continue;
      } else if (--s.wait <= 0) {
        if (s.mode === 'trap') {
          // $762A checks both rows above the opening before the spider climbs out.
          const exitY = s.y - webOffset;
          const blocksExit = actor => Math.abs(actor.x-s.x) < 2 && Math.abs(actor.y-exitY) < 2;
          if (w.players.some(p => p.serum && !p.respawn && blocksExit(p)) ||
              !spiderFits(w,s.x,exitY,s)) {
            s.wait = 2;
            continue;
          }
          s.y = exitY;
          s.mode = 'walk'; w.web[cell(s.x,s.y)] = 3;
          s.repairing = true;
          s.wait = repairTicks;
        } else {
          s.wait = spiderStepTicks;
          s.pose ^= 1;
          walk(w,s,targets.get(s));
          enterHole(w,s);
        }
      }
    }
    w.spiders = w.spiders.filter(s => s.mode !== 'gone');
    for (const p of w.players) {
      if (!p.serum || p.respawn || p.shield) continue;
      if (w.spiders.some(s => s.mode === 'walk' && Math.abs(p.x-s.x)<2 && Math.abs(p.y-s.y)<2)) {
        p.serum--; p.respawn = 20; p.stamp = 0; events.push('hit');
      }
    }
    w.over = w.players.every(p => !p.serum);
    return events;
  }
  return {create, step};
})();
