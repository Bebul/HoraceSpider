(() => {
  const panel = document.querySelector('#play');
  const canvas = document.querySelector('#hill-screen');
  const display = canvas.getContext('2d');
  const start = document.querySelector('#start-hill');
  const restart = document.querySelector('#restart-hill');
  const status = document.querySelector('#hill-status');
  const sound = document.querySelector('#hill-sound');
  const title = document.querySelector('#scene-title');
  const held = new Map();
  const buffers = new Map();
  let game, slice, queue, timer, running, deadline, remaining, keyLatch, audio, source;
  const keys = new Map([
    ...['KeyQ', 'Digit4', 'Digit9', 'ArrowUp', 'Space'].map(k => [k, 1]),
    ...['KeyZ', 'Digit3', 'Digit8', 'ArrowDown'].map(k => [k, 2]),
    ...['KeyP', 'Digit2', 'Digit7', 'ArrowRight'].map(k => [k, 4]),
    ...['KeyI', 'Digit1', 'Digit6', 'ArrowLeft'].map(k => [k, 8]),
  ]);

  function stopTone() {
    if (source) {
      source.stop();
      source.disconnect();
      source = null;
    }
  }
  function playTone(offsetMs) {
    stopTone();
    if (!sound.checked || !slice.tone || !audio || audio.state !== 'running') return;
    if (!buffers.has(slice.tone)) {
      const {cycles, edges} = hillAssets.tones[slice.tone];
      const hz = audio.sampleRate;
      const buffer = audio.createBuffer(1, Math.ceil(cycles * hz / 3500000), hz);
      const pcm = buffer.getChannelData(0);
      let edge = 0;
      for (let i = 0; i < pcm.length; i++) {
        while (edge < edges.length && edges[edge] <= i * 3500000 / hz) edge++;
        if (edge > 0 && edge < edges.length) pcm[i] = edge & 1 ? 0.13 : -0.13;
      }
      buffers.set(slice.tone, buffer);
    }
    const buffer = buffers.get(slice.tone);
    if (offsetMs / 1000 >= buffer.duration) return;
    source = audio.createBufferSource();
    source.buffer = buffer;
    source.connect(audio.destination);
    source.start(0, offsetMs / 1000);
  }
  function unlockAudio() {
    if (sound.checked && window.AudioContext) {
      audio ??= new AudioContext();
      if (audio.state === 'suspended') audio.resume().catch(() => {});
    }
  }
  function clearInput() {
    held.clear();
    keyLatch = 0;
  }
  function input() {
    let mask = keyLatch;
    for (const value of held.values()) mask |= value;
    keyLatch = 0;
    return mask;
  }
  function press(id, mask) {
    held.set(id, mask);
    keyLatch = 0;
    for (const down of held.values()) keyLatch |= down;
  }
  function paint() {
    display.putImageData(new ImageData(decodeScreen(slice.pixels), 256, 192), 0, 0);
  }
  function instructions() {
    if (game.phase === 'lair') return 'Vstup do pavoučího doupěte.';
    return game.phase === 'chasm'
      ? 'Dojdi na okraj břehu. Skoč po vlákně, které se blíží z pravé strany. Na druhém břehu sesedni šipkou dolů.'
      : 'Přeskoč pavouky a vystoupej k propasti.';
  }
  function showScene() {
    const chasm = game.phase === 'chasm';
    const name = game.phase === 'lair' ? 'Pavoučí doupě' : chasm ? 'Propast' : 'Horská cesta';
    title.textContent = name;
    canvas.setAttribute('aria-label', name + ', herní obraz');
    for (const control of panel.querySelectorAll('[data-chasm]')) control.hidden = !chasm;
    status.textContent = instructions();
  }
  function schedule() {
    playTone(slice.ms - remaining);
    deadline = performance.now() + remaining;
    timer = setTimeout(next, remaining);
  }
  function next() {
    if (!running) return;
    if (!queue.length) {
      if (game.phase === 'over' || game.phase === 'lair') {
        running = false;
        start.hidden = true;
        status.textContent = game.phase === 'lair'
          ? 'Dorazil jsi do doupěte. Skóre ' + game.score + ', sérum ' + game.mem[0x6902] + '.'
          : 'Sérum došlo. Konečné skóre ' + game.score + '.';
        return;
      }
      const previous = game.phase;
      queue = game.advance(input());
      if (previous !== game.phase && game.phase !== 'over') showScene();
    }
    slice = queue.shift();
    remaining = slice.ms;
    paint();
    schedule();
  }
  function reset() {
    clearTimeout(timer);
    stopTone();
    clearInput();
    game = new MountainGame(hillAssets, undefined, game?.high ?? 0);
    queue = game.advance();
    slice = queue.shift();
    remaining = slice.ms;
    running = false;
    paint();
    start.hidden = false;
    start.textContent = 'Začít hru';
    restart.hidden = true;
    showScene();
  }
  function pause() {
    clearInput();
    if (!running) return;
    clearTimeout(timer);
    remaining = Math.max(0, deadline - performance.now());
    stopTone();
    running = false;
    start.textContent = 'Pokračovat';
    status.textContent = 'Hra je pozastavená.';
  }
  function resume() {
    unlockAudio();
    running = true;
    start.textContent = 'Pozastavit';
    restart.hidden = false;
    status.textContent = instructions();
    schedule();
  }
  start.addEventListener('click', () => running ? pause() : resume());
  restart.addEventListener('click', () => { reset(); resume(); });
  sound.addEventListener('change', () => {
    unlockAudio();
    if (running) playTone(Math.max(0, slice.ms - (deadline - performance.now())));
  });

  window.addEventListener('keydown', event => {
    if (panel.hidden || start.hidden) return;
    if (event.code === 'Escape') {
      event.preventDefault();
      if (!event.repeat) running ? pause() : resume();
    } else if (running && keys.has(event.code)) {
      event.preventDefault();
      if (!event.repeat) {
        press(event.code, keys.get(event.code));
      }
    }
  });
  window.addEventListener('keyup', event => held.delete(event.code));
  for (const button of panel.querySelectorAll('[data-key]')) {
    button.addEventListener('pointerdown', event => {
      event.preventDefault();
      if (!running) return;
      button.setPointerCapture(event.pointerId);
      press(event.pointerId, Number(button.dataset.key));
    });
    button.addEventListener('lostpointercapture', event => held.delete(event.pointerId));
  }
  window.addEventListener('blur', pause);
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
  document.querySelector('nav').addEventListener('click', () => { if (panel.hidden) pause(); });
  reset();
})();
