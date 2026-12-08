// Optional visual regression. Requires Playwright and a Chromium executable.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {chromium} = require('playwright');

// Read-only observation of the running game. Input still comes through the page's
// keyboard/touch listeners, and the page's ordinary timer advances the program.
async function playCampaign(page, root) {
  const fixtures = async name => JSON.parse(await fs.readFile(path.join(root, 'test', name + '.json')));
  const hills = (await fixtures('hills')).crossing.frames;
  const chasm = (await fixtures('chasm')).crossing.frames;
  const lair = (await fixtures('lair')).completion.frames;
  const initialCycles = (await fixtures('campaign')).progression[0].cycles;
  const route = [...hills.slice(0, -1), ...chasm, ...lair];
  const screen = page.locator('#hill-screen');
  const start = page.locator('#start-hill');
  const addSerum = page.getByRole('button', {name:'Přidat sérum', exact:true});
  const picture = () => screen.evaluate(c => c.toDataURL());
  await page.evaluate(() => {
    window.samples = [];
    window.audioBlocks = 0;
    const run = HoraceGame.prototype.run;
    HoraceGame.prototype.run = function(...args) {
      window.activeGame = this;
      return run.apply(this, args);
    };
    const observe = HoraceGame.prototype.observe;
    HoraceGame.prototype.observe = function(pc) {
      if (pc === 0x6075 || pc === 0x6398 || pc === 0x64bf) {
        window.samples.push({pc, t: this.cpu.t, pixels: btoa(String.fromCharCode(...this.screen))});
      }
      observe.call(this, pc);
    };
    const play = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function(...args) {
      if (this.buffer.getChannelData(0).some(sample => sample !== 0)) window.audioBlocks++;
      return play.apply(this, args);
    };
  });

  const title = await picture();
  assert.ok(await addSerum.isHidden());
  await page.clock.runFor(450);
  assert.notEqual(await picture(), title, 'animovaný titulek');
  await start.click();
  await page.clock.runFor(500);
  await page.keyboard.press('Escape');
  const paused = await picture();
  await page.clock.runFor(500);
  assert.equal(await picture(), paused);
  const serum = () => page.evaluate(() => window.activeGame.mem[0x6902]);
  const before = await serum();
  await addSerum.click();
  assert.equal(await serum(), before + 1);
  assert.notEqual(await picture(), paused, 'počitadlo séra se překreslí i v pauze');
  await page.keyboard.press('Escape');
  await addSerum.click();
  assert.equal(await serum(), before + 2);
  for (let elapsed = 0; elapsed < 15000 && await serum() === before + 2; elapsed += 200)
    await page.clock.runFor(200);
  assert.equal(await serum(), before + 1, 'zásah spotřebuje jednu z přidaných dávek');
  await page.locator('#restart-hill').dispatchEvent('click');
  await page.evaluate(() => { window.samples = []; });
  const sha = bytes => require('node:crypto').createHash('sha256').update(bytes).digest('hex');
  const controls = ['ArrowUp', 'ArrowDown', 'ArrowRight', 'ArrowLeft', 'm'];
  let held = 0, target = 0, mutedCount, tappedStamp = false;
  const tap = async label => {
    const button = page.getByRole('button', {name: label, exact: true});
    assert.ok(await button.isVisible(), label);
    await button.evaluate(el => el.scrollIntoView({block:'center'}));
    const box = await button.boundingBox();
    await page.touchscreen.tap(box.x + box.width/2, box.y + box.height/2);
  };
  for (const [i, frame] of route.entries()) {
    // At the shared first chasm frame its trace starts counting from zero.
    const delta = i === 0 ? initialCycles : i === hills.length - 1 ? hills.at(-1).cycles : frame.cycles;
    target += delta;
    let mask = frame.keys;
    if (frame.pc === 0x6398 && mask === 2) { await tap('Sesednout'); mask = 0; }
    if (frame.pc === 0x64bf && mask === 16 && !tappedStamp) {
      await tap('Dupnout'); mask = 0; tappedStamp = true;
    }
    for (const [bit, key] of controls.entries()) if (held & ~mask & (1 << bit)) await page.keyboard.up(key);
    for (const [bit, key] of controls.entries()) if (mask & ~held & (1 << bit)) await page.keyboard.down(key);
    held = mask;
    const now = i ? await page.evaluate(() => window.activeGame.cpu.t) : 0;
    await page.clock.runFor(Math.max(1, Math.ceil((target - now) / 70000)) * 20);
    for (let j = 0; j < 5 && !(await page.evaluate(i => !!window.samples[i], i)); j++)
      await page.clock.runFor(10);
    const sample = await page.evaluate(i => window.samples[i], i);
    assert.ok(sample, 'hranice ' + i);
    assert.equal(sample.pc, frame.pc, 'scéna ' + i);
    assert.equal(sample.t, target, 'takt ' + i);
    assert.equal(sha(Buffer.from(sample.pixels, 'base64')), frame.screen, 'displej Z80 ' + i);
    if (!i || route[i - 1].pc !== frame.pc || i === route.length - 1) {
      assert.ok(await addSerum.isVisible());
      const displayed = await screen.evaluate((c, pixels) => {
        const bytes = Uint8Array.from(atob(pixels), x => x.charCodeAt(0));
        const rgba = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
        const expected = decodeScreen(bytes, Math.floor(window.activeGame.cpu.t / 1120000) % 2 !== 0);
        return rgba.every((value, k) => value === expected[k]);
      }, sample.pixels);
      assert.ok(displayed, 'viditelné pixely při vstupu do scény ' + i);
    }
    if (i === hills.length - 1) {
      assert.equal(await page.locator('#scene-title').textContent(), 'Propast');
      await page.setViewportSize({width:390, height:800});
      assert.ok(await page.evaluate(() => window.audioBlocks > 0), 'zvuk na výstupu');
      await page.locator('#hill-sound').uncheck();
      mutedCount = await page.evaluate(() => window.audioBlocks);
    }
    if (i === hills.length + chasm.length - 2)
      assert.equal(await page.locator('#scene-title').textContent(), 'Pavoučí doupě');
  }
  for (const [bit, key] of controls.entries()) if (held & (1 << bit)) await page.keyboard.up(key);
  assert.ok(tappedStamp);
  assert.equal(await page.locator('#scene-title').textContent(), 'Horská cesta');
  assert.equal(await page.locator('#game-round').textContent(), 'Okruh 2');
  assert.equal(await page.evaluate(() => window.audioBlocks), mutedCount);
  // Quit using G+H in the original keyboard matrix, return to title with record.
  await page.keyboard.down('g');
  await page.keyboard.down('h');
  await page.clock.runFor(500);
  await page.keyboard.up('g');
  await page.keyboard.up('h');
  assert.equal(await page.locator('#scene-title').textContent(), 'Titulní obrazovka');
  assert.match(await page.locator('#hill-status').textContent(), /Konečné skóre.*Rekord/);
  await page.keyboard.press('x');
  for (let elapsed = 0; elapsed < 3000 && await page.locator('#scene-title').textContent() !== 'Horská cesta'; elapsed += 100)
    await page.clock.runFor(100);
  assert.equal(await page.locator('#scene-title').textContent(), 'Horská cesta');
  assert.equal(await page.locator('#game-round').textContent(), 'Okruh 1');
  await page.keyboard.down('s');
  await page.clock.runFor(600);
  await page.keyboard.up('s');
  const waitingFrame = await page.evaluate(() => window.activeGame.frames);
  await page.clock.runFor(350);
  assert.equal(await page.evaluate(() => window.activeGame.frames), waitingFrame, 'původní pauza S');
  await page.keyboard.down('Space');
  await page.clock.runFor(80);
  await page.keyboard.up('Space');
  await page.clock.runFor(350);
  assert.ok(await page.evaluate(() => window.activeGame.frames) > waitingFrame, 'uvolnění nativní pauzy mezerníkem');
  await page.getByRole('button', {name:'Obrazovky', exact:true}).click();
  assert.equal(await start.textContent(), 'Pokračovat');
}

async function check() {
  const root = path.resolve(__dirname, '..');
  const browser = await chromium.launch({executablePath: process.env.CHROME_PATH, headless: true});
  try {
    const page = await browser.newPage({viewport: {width: 1100, height: 800}, hasTouch:true});
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const input = await fs.readFile(path.join(root, 'ZX/HSPIDER.Z80'));
    const {readSnapshot} = await import('../src/snapshot.js');
    const {ram} = readSnapshot(input);

    // Check direct opening as well as a shared origin for PNG pixel readback.
    await page.goto(pathToFileURL(path.join(root, 'index.html')).href);
    await page.getByRole('button', {name: 'Atlas grafiky'}).click();
    await page.locator('.tile-list canvas').first().waitFor();
    await page.route('http://horace.test/**', async route => {
      const file = new URL(route.request().url()).pathname.slice(1) || 'index.html';
      const allowed = /^(index\.html|game\.css|(src|assets)\/[a-z0-9-]+\.(js|png))$/;
      if (!allowed.test(file)) return route.fulfill({status: 404});
      const types = {'.png':'image/png', '.css':'text/css', '.js':'text/javascript', '.html':'text/html'};
      await route.fulfill({body: await fs.readFile(path.join(root, file)), contentType: types[path.extname(file)]});
    });
    await page.clock.install();
    await page.clock.pauseAt(new Date(Date.now() + 1000));
    await page.goto('http://horace.test/');
    await playCampaign(page, root);
    for (const scene of ['Titulní obrazovka', 'Horská cesta', 'Propast', 'Pavoučí doupě']) {
      await page.getByRole('button', {name: scene, exact: true}).click();
      assert.equal(await page.locator('#caption').textContent(), scene);
    }
    const display = page.locator('#display');
    const frame = await display.evaluate(e => e.toDataURL());
    const crt = page.getByLabel('CRT řádkování');
    assert.equal(await page.locator('#scenes .screen').evaluate(e => getComputedStyle(e, '::after').content), '""');
    await crt.uncheck();
    assert.equal(await page.locator('#scenes .screen').evaluate(e => getComputedStyle(e, '::after').content), 'none');
    assert.equal(await display.evaluate(e => e.toDataURL()), frame);
    await page.reload();
    assert.equal(await crt.isChecked(), false);
    await crt.check();
    await page.getByRole('button', {name: 'Atlas grafiky'}).click();
    await page.locator('.tile-list canvas').first().waitFor();
    // Independently address the pixels as the blitter and title routine do.
    const mismatches = await page.evaluate(ram => {
      const images = [...document.querySelectorAll('.tile-list canvas')];
      const frames = atlas.flatMap(g => g.frames);
      const failures = [];
      for (const [i, f] of frames.entries()) {
        if (f.address === 0x5FB2 || f.address === 0x5FD1) continue; // live scratch samples
        const data = images[i].getContext('2d').getImageData(0, 0, f.w, f.h).data;
        for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) {
          const col = x >> 3;
          let bits, mask;
          if (f.w === 256) {
            bits = ram[f.address - 0x4000 + (y >> 3) * 16 + (x >> 4)];
            mask = 128 >> ((x & 8 ? 4 : 0) + (y & 4 ? 2 : 0) + (x & 4 ? 1 : 0));
          } else {
            const row = (f.h >> 3) - 1 - (y >> 3);
            bits = ram[f.address - 0x4000 + row * f.w + col * 8 + (y & 7)];
            mask = 128 >> (x & 7);
          }
          const attr = f.attrs[col];
          const color = bits & mask ? attr & 7 : (attr >> 3) & 7;
          const p = (y * f.w + x) * 4;
          if ([2,4,1].some((bit, j) => data[p+j] !== (color & bit ? 205 : 0)) || data[p+3] !== 255) {
            failures.push(f.address.toString(16));
            break;
          }
        }
      }
      return failures;
    }, Array.from(ram));
    assert.deepEqual(mismatches, []);
    await page.locator('#category').selectOption({label:'Pavouci'});
    assert.equal(await page.locator('#groups .group').count(), 3);
    await page.locator('#category').selectOption({label:'Vše'});
    await page.setViewportSize({width: 360, height: 740});
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.getByRole('button', {name:'Obrazovky', exact:true}).click();
    assert.ok(await display.evaluate(e => e.getBoundingClientRect().right <= innerWidth));
    assert.deepEqual(errors, []);
    console.log('Ověřeny všechny tři scény, dotykové sesednutí a dupání, další okruh, zvuk, pauza, restart, atlas a CRT.');
  } finally {
    await browser.close();
  }
}

check().catch(error => { console.error(error); process.exitCode = 1; });
