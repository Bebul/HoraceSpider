(() => {
  const el = id => document.getElementById(id);
  const panel = el('coop'), canvas = el('coop-screen'), view = new CoopView(canvas);
  const viewport = el('coop-viewport');
  const held = new Map(), preview = CoopWorld.create(42);
  const keys = new Map();
  for (const [mask,codes] of [[1,'ArrowUp KeyQ Digit4 Digit9'],[2,'ArrowDown KeyZ Digit3 Digit8'],
    [4,'ArrowRight KeyP Digit2 Digit7'],[8,'ArrowLeft KeyI Digit1 Digit6'],[16,'KeyV KeyB KeyN KeyM']])
    for (const code of codes.split(' ')) keys.set(code,mask);
  let room, library, tapped = 0, deadline = 0, running = false, generation = 0;
  let previousWorld, previousHud, animation, waiting = false;
  function refresh() {
    const active = !!room && !room.closed, joined = !!room?.timeline;
    const playing = !!room?.playing;
    if (playing !== running) {
      deadline = performance.now();
      running = playing;
      waiting = false;
      held.clear(); tapped = 0;
      if (!playing) view.silence();
    }
    const w = room?.timeline?.committed;
    el('coop-lobby').hidden = active;
    el('coop-invite').hidden = !active || !!room.slot || joined;
    el('coop-ready').hidden = !room?.connected || playing || !!w?.over;
    el('coop-ready').disabled = !!room?.ready[room.slot] || (joined && room.timeline.confirmed < room.resumeAt);
    el('coop-pause').hidden = !playing;
    el('coop-leave').hidden = !active;
    el('coop-pad').hidden = !playing;
    el('coop-hud').hidden = !joined;
    el('coop-status').textContent = w?.over ? 'Partie skončila. Oba hráči vyčerpali sérum.' :
      playing && waiting ? 'Čekám na vstupy parťáka…' : playing ? 'Společný lov probíhá.' : room?.connected && room.ready[room.slot] ?
        'Čekám, až bude parťák připraven.' : room?.message || 'Pozvi parťáka nebo zadej jeho kód.';
    if (playing && !panel.hidden) canvas.focus({preventScroll:true});
    wake();
  }
  function draw() {
    const t = room?.timeline, w = t?.committed;
    const predicted = t && t.world.level === w.level && !w.over ? t.world : w || preview;
    if (previousWorld !== predicted && sheet.complete && sheet.naturalWidth) {
      view.draw(predicted);
      if (t && viewport.scrollWidth > viewport.clientWidth) {
        const player = predicted.players[room.slot];
        if (previousWorld?.players[room.slot].x !== player.x || previousWorld === preview) {
          const cellWidth = canvas.getBoundingClientRect().width / 48;
          const left = player.x * cellWidth, right = left + 2 * cellWidth;
          if (left < viewport.scrollLeft) viewport.scrollLeft = left;
          else if (right > viewport.scrollLeft + viewport.clientWidth) viewport.scrollLeft = right - viewport.clientWidth;
        }
      }
      previousWorld = predicted;
    }
    if (w) {
      const now = [w.level,w.remaining,...w.players.flatMap(p=>[p.score,p.serum]),room.slot].join(',');
      if (previousHud !== now) {
        el('coop-level').textContent = 'Doupě '+w.level+' · Zbývající pavouci '+w.remaining;
        for (const p of w.players)
          el('coop-p'+p.id).textContent = (p.id ? 'Azurový' : 'Zelený')+(p.id===room.slot ? ' (ty)' : '')+
            ' · '+p.score+' bodů · sérum '+p.serum;
        previousHud = now;
      }
    }
  }
  function frame(now) {
    animation = null;
    if (panel.hidden || document.hidden) return;
    // Several simulation steps may fit between two paints on a slow display.
    deadline = Math.max(deadline, now - 150);
    while (room?.playing && now >= deadline) {
      let mask = tapped;
      for (const bits of held.values()) mask |= bits;
      try {
        const moved = room.advance(mask);
        if (moved) tapped = 0;
        if (waiting !== !moved) { waiting = !moved; refresh(); }
        if (!moved) { deadline = now + 50; break; }
      } catch (e) { room.fail(e.message,true); }
      deadline += 50-room.skew;
    }
    if (running && !room?.playing) refresh();
    draw();
    wake();
  }
  function wake() {
    if (!animation && !panel.hidden && !document.hidden) animation = requestAnimationFrame(frame);
  }
  function loadPeer() {
    if (!library) library = new Promise((resolve,reject) => {
      const script = document.createElement('script');
      script.onload = resolve;
      script.onerror = () => { library = null; script.remove(); reject(Error('Knihovnu PeerJS se nepodařilo načíst.')); };
      script.src = 'assets/vendor/peerjs.min.js';
      document.head.append(script);
    });
    return library;
  }
  const cleanCode = value => value.trim().toUpperCase();
  async function enter(slot) {
    const code = slot ? cleanCode(el('coop-code').value) :
      crypto.getRandomValues(new Uint32Array(1))[0].toString(16).padStart(8,'0').toUpperCase();
    if (!/^[0-9A-F]{8}$/.test(code)) { el('coop-status').textContent = 'Zadej osm znaků kódu pozvánky.'; return; }
    const request = ++generation;
    if (el('coop-sound').checked) view.unlock();
    try {
      await loadPeer();
      if (request !== generation) return;
      room?.close();
      room = new CoopRoom(slot,refresh,events => {
        if (room?.connected && room.ready.every(Boolean) && el('coop-sound').checked && !document.hidden && !panel.hidden) events.forEach(e=>view.sound(e));
      });
      el('coop-share-code').value = code;
      const link = new URL(location.href);
      link.hash = 'room='+code;
      el('coop-link').value = link.href;
      el('coop-link-row').hidden = !/^https?:$/.test(location.protocol);
      room.start(code);
    } catch (e) { if (room) room.fail(e.message); else el('coop-status').textContent = e.message; }
  }
  el('coop-create').onclick = () => enter(0);
  el('coop-join-form').onsubmit = e => { e.preventDefault(); enter(1); };
  el('coop-ready').onclick = () => { if (el('coop-sound').checked) view.unlock(); room.prepare(); };
  el('coop-pause').onclick = () => room.pause();
  el('coop-leave').onclick = () => {
    generation++;
    room?.send({type:'end',reason:'Parťák opustil místnost.'});
    room?.close(); room = null;
    refresh();
  };
  panel.querySelectorAll('[data-copy]').forEach(button => button.onclick = async () => {
    const field = el(button.dataset.copy);
    try { await navigator.clipboard.writeText(field.value); }
    catch { field.select(); if (!document.execCommand('copy')) return; }
    el('coop-status').textContent = 'Pozvánka zkopírována.';
  });
  el('coop-sound').onchange = e => { if (e.target.checked) view.unlock(); else view.silence(); };
  function press(id,mask) { if (room?.playing) { held.set(id,mask); tapped |= mask; } }
  window.addEventListener('keydown', e => {
    if (panel.hidden || !room?.connected || e.target.closest?.('input,textarea') || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code==='Escape') { e.preventDefault(); if (!e.repeat) room.pause(); }
    else if (keys.has(e.code) && room.playing) {
      e.preventDefault(); if (!e.repeat) press(e.code,keys.get(e.code));
    }
  });
  window.addEventListener('keyup', e => held.delete(e.code));
  panel.querySelectorAll('[data-key]').forEach(b => {
    b.onpointerdown = e => { e.preventDefault(); b.setPointerCapture(e.pointerId); press(e.pointerId,+b.dataset.key); };
    for (const name of ['pointerup','pointercancel','lostpointercapture']) b.addEventListener(name,e=>held.delete(e.pointerId));
    b.onclick = e => { if (!e.detail && room?.playing) tapped |= +b.dataset.key; };
  });
  function visibility() {
    if (panel.hidden || document.hidden) { room?.pause(); held.clear(); tapped = 0; }
    else wake();
  }
  document.addEventListener('visibilitychange',visibility);
  document.querySelector('nav').addEventListener('click',visibility);
  el('open-coop').onclick = () => el('coop-tab').click();
  const invited = new URLSearchParams(location.hash.slice(1)).get('room');
  if (invited) { el('coop-code').value = cleanCode(invited); el('coop-tab').click(); }
  refresh();
})();
