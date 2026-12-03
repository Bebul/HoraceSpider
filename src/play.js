(() => {
  const hz = 3500000;
  const sliceMs = 20;
  const panel = document.querySelector('#play');
  const canvas = document.querySelector('#hill-screen');
  const display = canvas.getContext('2d');
  const start = document.querySelector('#start-hill');
  const restart = document.querySelector('#restart-hill');
  const addSerum = document.querySelector('#add-serum');
  const status = document.querySelector('#hill-status');
  const round = document.querySelector('#game-round');
  const sound = document.querySelector('#hill-sound');
  const title = document.querySelector('#scene-title');
  const held = new Map();
  const heldKeyboard = new Set();
  const audioSources = new Set();
  const sceneNames = {
    title: 'Titulní obrazovka', hills: 'Horská cesta', chasm: 'Propast', lair: 'Pavoučí doupě',
  };
  const aliases = new Map([['ArrowUp', 1], ['Space', 1], ['ArrowDown', 2], ['ArrowRight', 4], ['ArrowLeft', 8]]);
  const keyboard = new Map();
  const special = {'^': 'ShiftLeft', '\n': 'Enter', ' ': 'Space', '*': 'ControlRight'};
  for (const [row, symbols] of ['^ZXCV', 'ASDFG', 'QWERT', '12345', '09876', 'POIUY', '\nLKJH', ' *MNB'].entries()) {
    for (const [bit, symbol] of Array.from(symbols).entries()) {
      const code = special[symbol] ?? (/\d/.test(symbol) ? 'Digit' : 'Key') + symbol;
      keyboard.set(code, {row, mask: 1 << bit});
    }
  }
  keyboard.set('ShiftRight', keyboard.get('ShiftLeft'));
  const direction = {
    mask: 15, pending: 0, tick: null, rows: new Uint8Array(8),
    codes: new Set(['KeyQ', 'Digit4', 'Digit9', 'KeyZ', 'Digit3', 'Digit8',
      'KeyP', 'Digit2', 'Digit7', 'KeyI', 'Digit1', 'Digit6']),
  };
  const stamp = {
    mask: 16, pending: 0, tick: null, rows: new Uint8Array(8),
    codes: new Set(['KeyV', 'KeyB', 'KeyN', 'KeyM']),
  };
  let game, timer, deadline, audio, filter, audioDeadline;
  let paused = true, starting = false;

  function stopAudio() {
    for (const source of audioSources) {
      source.stop();
      source.disconnect();
    }
    audioSources.clear();
    audioDeadline = 0;
  }

  function unlockAudio() {
    if (!sound.checked || !window.AudioContext) return;
    if (!audio) {
      audio = new AudioContext();
      filter = audio.createBiquadFilter();
      filter.type = 'highpass';
      filter.frequency.value = 20;
      filter.connect(audio.destination);
    }
    if (audio.state === 'suspended') audio.resume().catch(() => {});
  }

  function playAudio(from, elapsed, speaker, edges) {
    if (!sound.checked || audio?.state !== 'running') return;
    if (!(audioDeadline > audio.currentTime)) audioDeadline = audio.currentTime + 0.025;
    const length = Math.round(elapsed * audio.sampleRate / hz);
    if (speaker || edges.length) {
      const buffer = audio.createBuffer(1, length, audio.sampleRate);
      const samples = buffer.getChannelData(0);
      let edge = 0;
      for (let i = 0; i < length; i++) {
        const sampleTime = from + (i * hz) / audio.sampleRate;
        while (edge < edges.length && edges[edge] <= sampleTime) {
          speaker = !speaker;
          edge++;
        }
        samples[i] = speaker ? 0.18 : 0;
      }
      const source = audio.createBufferSource();
      source.buffer = buffer;
      source.connect(filter);
      source.onended = () => {
        source.disconnect();
        audioSources.delete(source);
      };
      audioSources.add(source);
      source.start(audioDeadline);
    }
    audioDeadline += length / audio.sampleRate;
  }

  function heldMask() {
    let mask = 0;
    for (const value of held.values()) mask |= value;
    return mask;
  }

  function setKeyboardKey(rows, code) {
    const {row, mask} = keyboard.get(code);
    rows[row] |= mask;
  }

  function clearLatch(latch) {
    latch.pending = 0;
    latch.tick = null;
    latch.rows.fill(0);
  }

  function expireLatch(latch, scanned) {
    // A turn that has already started might have read its input before the tap.
    // The following turn can consume the tap or ignore it during an animation.
    if (scanned || (latch.tick !== null && game.finishedPlayerTicks > latch.tick)) clearLatch(latch);
  }

  function latchActions(latch) {
    // Keep a quick tap until the program starts the corresponding scan.
    // Pause and quit use the current keys because they can wait for release.
    latch.pending = heldMask() & latch.mask;
    latch.tick = game.playerTicks;
    latch.rows.fill(0);
    for (const code of heldKeyboard) {
      if (latch.codes.has(code)) setKeyboardKey(latch.rows, code);
    }
  }

  function press(id, mask) {
    held.set(id, mask);
    latchActions(mask === stamp.mask ? stamp : direction);
  }

  function clearInput() {
    held.clear();
    heldKeyboard.clear();
    game.keys = 0;
    clearLatch(direction);
    clearLatch(stamp);
    game.keyboardRows.fill(0);
  }

  function paint() {
    const flash = Math.floor(game.cpu.t / (hz * 0.32)) % 2 !== 0;
    display.putImageData(new ImageData(decodeScreen(game.screen, flash), 256, 192), 0, 0);
    addSerum.disabled = !game.canAddSerum;
  }

  function instructions() {
    if (game.phase === 'title') {
      return game.lastScore === null
        ? 'Stiskni klávesu nebo zvol Začít hru.'
        : 'Konečné skóre ' + game.lastScore + '. Rekord ' + game.high + '.';
    }
    if (game.phase === 'lair') return 'Po žebřících lez nahoru a dolů. Dupáním proboř síť a shoď uvázlé pavouky.';
    if (game.phase === 'chasm') return 'Na okraji břehu skoč po vlákně, které se blíží zprava. Na druhém břehu sesedni.';
    return 'Přeskoč pavouky a vystoupej k propasti.';
  }

  function showScene() {
    const phase = game.phase;
    const name = sceneNames[phase];
    title.textContent = name;
    canvas.setAttribute('aria-label', name + ', herní obraz');
    round.hidden = phase === 'title';
    round.textContent = 'Okruh ' + game.round;
    for (const control of panel.querySelectorAll('[data-phase]')) {
      control.hidden = !control.dataset.phase.split(' ').includes(phase);
    }
    const playing = phase !== 'title' || starting;
    start.textContent = playing ? (paused ? 'Pokračovat' : 'Pozastavit') : 'Začít hru';
    restart.hidden = !playing;
    status.textContent = paused && playing ? 'Hra je pozastavená.' : instructions();
  }

  function advance() {
    timer = null;
    const phase = game.phase;
    const before = game.cpu.t, speaker = game.speaker;
    const {directionScans, stampScans} = game;
    game.keys = heldMask() | direction.pending | stamp.pending;
    for (let row = 0; row < game.keyboardRows.length; row++) {
      game.keyboardRows[row] = direction.rows[row] | stamp.rows[row];
    }
    for (const code of heldKeyboard) setKeyboardKey(game.keyboardRows, code);
    try {
      game.run((hz * sliceMs) / 1000);
    } catch (error) {
      pause();
      status.textContent = 'Hru se nepodařilo spustit. ' + error.message;
      console.error(error);
      return;
    }
    expireLatch(direction, game.directionScans !== directionScans);
    expireLatch(stamp, game.stampScans !== stampScans);
    if (game.phase !== phase) {
      starting = false;
      if (game.phase === 'title') clearInput();
      else if (game.phase !== 'lair') clearLatch(stamp);
      showScene();
    }
    const elapsed = game.cpu.t - before;
    playAudio(before, elapsed, speaker, game.edges);
    game.edges.length = 0;
    paint();
    deadline = Math.max(performance.now(), deadline + (elapsed * 1000) / hz);
    schedule();
  }

  function schedule() {
    if (!paused && timer === null) timer = setTimeout(advance, Math.max(0, deadline - performance.now()));
  }

  function pause() {
    clearTimeout(timer);
    timer = null;
    clearInput();
    stopAudio();
    paused = true;
    showScene();
  }

  function resume() {
    if (paused) {
      paused = false;
      deadline = performance.now() + sliceMs;
      schedule();
    }
    showScene();
  }

  function begin() {
    starting = true;
    game.startKey = true;
    resumePlaying();
  }

  function resumePlaying() {
    unlockAudio();
    resume();
    canvas.focus({preventScroll: true});
  }

  function reset(newGame = false) {
    clearTimeout(timer);
    timer = null;
    stopAudio();
    game = new HoraceGame(game?.high ?? 0);
    clearInput();
    paused = true;
    starting = false;
    paint();
    if (newGame) begin();
    else resume();
  }

  start.addEventListener('click', () => {
    if (game.phase === 'title' && !starting) begin();
    else if (paused) resumePlaying();
    else pause();
  });
  restart.addEventListener('click', () => reset(true));
  addSerum.addEventListener('click', event => {
    const doses = game.addSerum();
    if (doses === null) return;
    paint();
    status.textContent = (paused ? 'Hra je pozastavená. ' : '')
      + 'Dávka přidána. Zásoba séra je nyní ' + doses + '.';
    if (!paused && event.detail > 0) canvas.focus({preventScroll: true});
  });
  sound.addEventListener('change', () => {
    if (sound.checked) unlockAudio();
    else stopAudio();
  });

  window.addEventListener('keydown', event => {
    const {code} = event;
    if (panel.hidden || event.defaultPrevented || event.altKey || event.metaKey || (event.ctrlKey && code !== 'ControlRight')) return;
    const target = event.target instanceof Element ? event.target : null;
    if ((code === 'Space' || code === 'Enter') && target?.closest('button, input, select, textarea, a')) return;
    if (event.repeat) {
      if (code === 'Escape' || aliases.has(code) || keyboard.has(code)) event.preventDefault();
      return;
    }
    if (code === 'Escape') {
      event.preventDefault();
      if (paused) resumePlaying();
      else pause();
    } else if (game.phase === 'title' && !starting) {
      const editing = target?.closest('input:not([type=checkbox]), select, textarea, [contenteditable=true], nav');
      if (!editing && (event.key?.length === 1 || aliases.has(code) || code === 'Enter')) {
        event.preventDefault();
        begin();
      }
    } else if (!paused && aliases.has(code)) {
      event.preventDefault();
      if (code === 'Space') heldKeyboard.add(code);
      press(code, aliases.get(code));
    } else if (!paused && keyboard.has(code)) {
      event.preventDefault();
      heldKeyboard.add(code);
      if (direction.codes.has(code)) latchActions(direction);
      if (game.phase === 'lair' && stamp.codes.has(code)) latchActions(stamp);
    }
  });
  window.addEventListener('keyup', event => {
    held.delete(event.code);
    heldKeyboard.delete(event.code);
  });
  for (const button of panel.querySelectorAll('[data-key]')) {
    button.addEventListener('pointerdown', event => {
      event.preventDefault();
      if (paused || game.phase === 'title') return;
      button.setPointerCapture(event.pointerId);
      press(event.pointerId, Number(button.dataset.key));
    });
    button.addEventListener('click', event => {
      if (!paused && event.detail === 0 && game.phase !== 'title') {
        const mask = Number(button.dataset.key);
        const latch = mask === stamp.mask ? stamp : direction;
        latch.pending |= mask;
        latch.tick = game.playerTicks;
      }
    });
    for (const release of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      button.addEventListener(release, event => held.delete(event.pointerId));
    }
  }
  window.addEventListener('blur', pause);
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
  document.querySelector('nav').addEventListener('click', () => {
    if (panel.hidden) pause();
    else if (game.phase === 'title' && !starting) resume();
  });
  reset();
})();
