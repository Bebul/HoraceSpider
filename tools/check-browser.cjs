// Optional visual regression. Requires Playwright and a Chromium executable.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {chromium} = require('playwright');

async function playToLair(page, root) {
  const hills = JSON.parse(await fs.readFile(path.join(root, 'test/hills.json'), 'utf8')).crossing;
  const chasm = JSON.parse(await fs.readFile(path.join(root, 'test/chasm.json'), 'utf8')).crossing;
  const route = [...hills.frames.slice(0, -1), ...chasm.frames];
  await page.clock.install();
  await page.clock.pauseAt(new Date(Date.now() + 1000));
  const start = page.locator('#start-hill');
  const screen = page.locator('#hill-screen');
  const initial = await screen.evaluate(canvas => canvas.toDataURL());
  await page.evaluate(() => {
    const startBuffer = AudioBufferSourceNode.prototype.start;
    window.playedTones = [];
    AudioBufferSourceNode.prototype.start = function (...args) {
      if (this.buffer.getChannelData(0).some(sample => sample !== 0)) window.playedTones.push(this.buffer.length);
      return startBuffer.apply(this, args);
    };
  });
  await start.click();
  await page.keyboard.press('Escape');
  await page.clock.runFor(500);
  assert.equal(await screen.evaluate(canvas => canvas.toDataURL()), initial);
  await page.locator('#restart-hill').dispatchEvent('click');

  // Drive the real keyboard and presentation clock. Compare the displayed canvas with
  // the native port that was checked against the Z80, through the first lair frame.
  const expected = await page.evaluate(keys => {
    const game = new MountainGame(hillAssets);
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 192;
    return keys.map(mask => {
      game.advance(mask);
      canvas.getContext('2d').putImageData(new ImageData(decodeScreen(game.screen), 256, 192), 0, 0);
      return canvas.toDataURL();
    });
  }, route.map(f => f.keys));
  for (let i = 1; i < expected.length; i++) {
    const down = ['ArrowUp', 'ArrowDown', 'ArrowRight', 'ArrowLeft']
      .filter((_, bit) => route[i].keys & (1 << bit));
    if (route[i].keys === 2) await page.getByRole('button', {name:'Sesednout', exact:true}).tap();
    else for (const key of down) await page.keyboard.down(key);
    let matched = false;
    for (let elapsed = 0; elapsed < 800 && !matched; elapsed += 20) {
      await page.clock.runFor(20);
      matched = await screen.evaluate((canvas, image) => canvas.toDataURL() === image, expected[i]);
    }
    if (route[i].keys !== 2) for (const key of down) await page.keyboard.up(key);
    assert.ok(matched, 'hratelný krok ' + (i + 1));
    if (i === hills.frames.length - 1) {
      assert.equal(await page.locator('#scene-title').textContent(), 'Propast');
      await page.setViewportSize({width:390, height:800});
      assert.equal(await page.getByRole('button', {name:'Sesednout', exact:true}).isVisible(), true);
    }
  }
  await page.clock.runFor(5);
  assert.match(await page.locator('#hill-status').textContent(), /doupěte.*600.*5/);
  assert.ok(await page.evaluate(() => new Set(window.playedTones).size >= 4), 'puls a tři tóny skoku');
  await page.locator('#hill-sound').uncheck();
  const count = await page.evaluate(() => window.playedTones.length);
  await page.locator('#restart-hill').click();
  assert.equal(await screen.evaluate(canvas => canvas.toDataURL()), initial);
  await page.clock.runFor(45000);
  assert.match(await page.locator('#hill-status').textContent(), /Sérum došlo/);
  assert.equal(await page.evaluate(() => window.playedTones.length), count);
  await page.locator('#restart-hill').click();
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
      const allowed = /^(index\.html|game\.css|(src|assets)\/[a-z]+\.(js|png))$/;
      if (!allowed.test(file)) return route.fulfill({status: 404});
      const types = {'.png':'image/png', '.css':'text/css', '.js':'text/javascript', '.html':'text/html'};
      await route.fulfill({body: await fs.readFile(path.join(root, file)), contentType: types[path.extname(file)]});
    });
    await page.goto('http://horace.test/');
    await playToLair(page, root);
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
    console.log('Ověřeny obě scény, přeskoky mezi vlákny, dotykové sesednutí až do doupěte, zvuk, pauza, restart, atlas a CRT.');
  } finally {
    await browser.close();
  }
}

check().catch(error => { console.error(error); process.exitCode = 1; });
