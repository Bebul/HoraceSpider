// Two independent Chromium contexts with a local signalling server and real RTCDataChannels.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const vm = require('node:vm');
const {pathToFileURL} = require('node:url');
const express = require('express');
const {ExpressPeerServer} = require('peer');
const {chromium} = require('playwright');
const root = path.join(__dirname,'..');
const sim = vm.runInNewContext(fs.readFileSync(path.join(root,'src/coop-world.js'),'utf8')+';CoopWorld');

function hunt(w,id) {
  const p=w.players[id], dir=x=>p.x<x ? 4 : p.x>x ? 8 : 0;
  const ladder = id ? w.ladders[6].at(-1) : w.ladders[6][0];
  const target = ladder + (id ? -2 : 2);
  if (!p.serum || p.respawn) return 0;
  if (p.y===29) return dir(ladder) || 1;
  if (p.y!==25) return p.fall ? 0 : 1;
  return dir(target) || 16;
}
function makeRoute(seed) {
  const w=sim.create(seed), inputs=[];
  while(w.level===1 && !w.over && w.tick<6000) {
    const masks=w.players.map(p=>hunt(w,p.id));
    inputs.push(masks);
    sim.step(w,masks);
  }
  return {w,inputs};
}

async function checkBoard(page) {
  for (const width of [1600,1280,800,360]) {
    await page.setViewportSize({width,height:900});
    await page.locator('nav [aria-controls="play"]').click();
    const solo = await page.locator('#hill-screen').boundingBox();
    await page.locator('#open-coop').click();
    const coop = await page.locator('#coop-screen').boundingBox();
    assert.ok(Math.abs(coop.width/48-solo.width/32)<0.02,'cell width at '+width);
    assert.ok(Math.abs(coop.height/32-solo.height/24)<0.02,'cell height at '+width);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth));
  }
  await page.setViewportSize({width:1280,height:900});
  await page.waitForFunction(()=>sheet.complete && sheet.naturalWidth);
  const pixels = await page.evaluate(()=>{
    const canvas = document.createElement('canvas');
    canvas.width = 384; canvas.height = 256;
    const view = new CoopView(canvas), w = CoopWorld.create(1);
    w.unborn = 0; w.web.fill(0); w.web[0] = 4;
    w.spiders = [{id:0,x:1,y:1,dx:1,dy:0,wait:2,mode:'walk',pose:0}];
    const count = (x,y,width,height,r,g,b) => {
      const data = view.ctx.getImageData(x,y,width,height).data;
      let total = 0;
      for (let i=0; i<data.length; i+=4)
        if (data[i]===r && data[i+1]===g && data[i+2]===b) total++;
      return total;
    };
    let visible = true;
    for (let tick=0; tick<=40; tick++) {
      view.draw(w);
      for (const p of w.players)
        visible &&= count(p.x*8,p.y*8,16,16,0,205,p.id ? 205 : 0)>0;
      if (tick<40) CoopWorld.step(w,[0,0]);
    }
    return {visible, above:count(8,8,16,16,205,0,0), inHole:count(8,24,16,8,205,0,0)};
  });
  assert.ok(pixels.visible,'both players visible in every protected starting frame');
  assert.equal(pixels.above,0);
  assert.ok(pixels.inHole>0,'trapped sprite occupies the opening');
}

async function checkStompAnimation(page) {
  const result = await page.evaluate(() => {
    const view = new CoopView(document.createElement('canvas'));
    const w = CoopWorld.create(3), p = w.players[0];
    Object.assign(p,{x:5,y:25,shield:0});
    w.web[73] = 4;
    w.unborn = 0; w.remaining = 1;
    w.spiders = [{id:0,x:5,y:27,mode:'trap',hits:0,wait:2,owner:-1}];
    const stomps = [], impact = [];
    let greenFrame;
    view.tile = (frame,x,y,ink) => {
      if (ink === 4) greenFrame = [frame,y];
      if ([0x662e,0x664e,0x666e,0x668e].includes(frame)) impact.push(frame);
    };
    for (let t=0; t<80 && w.level===1; t++) {
      CoopWorld.step(w,[16,0]);
      view.draw(w);
      if (w.spiders[0]?.mode === 'trap') stomps.push(greenFrame);
    }
    const after = w.tick;
    for (let t=0; t<4; t++) CoopWorld.step(w,[0,0]);
    return {stomps,impact,level:w.level,score:p.score,walked:p.x>0 && w.tick>after};
  });
  const cycle = [[0x5e66,25],[0x5e46,25],[0x5e46,24],[0x5e66,25],
    [0x5e66,25],[0x5e66,25],[0x5e66,25]];
  assert.deepEqual(result.stomps,[...cycle,...cycle,...cycle,...cycle.slice(0,4)]);
  assert.deepEqual(result.impact,[0x662e,0x662e,0x664e,0x664e,0x666e,0x666e,0x668e,0x668e]);
  assert.equal(result.score,100);
  assert.equal(result.level,2);
  assert.ok(result.walked);
}

async function check() {
  const seed = 9;
  const {w,inputs} = makeRoute(seed);
  assert.equal(w.level,2,'scripted keyboard route must complete the first lair');
  const app = express(), server=http.createServer(app);
  app.use('/signal',ExpressPeerServer(server,{path:'/'}));
  app.use(express.static(root,{dotfiles:'deny'}));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const port=server.address().port, url='http://127.0.0.1:'+port+'/';
  let browser;
  try {
    browser=await chromium.launch({executablePath:process.env.CHROME_PATH,headless:true});
    const pages = await Promise.all([0,1].map(async id=>{
      const context=await browser.newContext(), page=await context.newPage();
      await page.addInitScript(({port})=>{
        window.HoracePeerOptions={host:'127.0.0.1',port,path:'/signal',secure:false,config:{iceServers:[]}};
      },{port});
      return page;
    }));
    const errors=[];
    pages.forEach(p=>p.on('pageerror',e=>errors.push(String(e))));
    async function observe(page) {
      await page.evaluate(({inputs,seed})=>{
        // Choose a reproducible invitation seed and observe the ordinary room lifecycle.
        const start=CoopRoom.prototype.start;
        CoopRoom.prototype.start=function(...args) {
          window.observed=this;
          if (!this.slot) this.seed=seed;
          return start.apply(this,args);
        };
        // Feed next tick's controls through the same keyboard listeners as a player.
        let previous=0;
        window.drive=()=>{
          const r=window.observed;
          if (!r?.playing) { previous=0; return; }
          const mask=inputs[r.timeline.world.tick]?.[r.slot] ?? 0;
          for(const [i,code] of ['ArrowUp','ArrowDown','ArrowRight','ArrowLeft','KeyM'].entries()){
            const bit=1<<i;
            if ((previous^mask)&bit) window.dispatchEvent(new KeyboardEvent(mask&bit?'keydown':'keyup',
              {code,bubbles:true,cancelable:true}));
          }
          previous=mask;
        };
        const advance=CoopRoom.prototype.advance;
        CoopRoom.prototype.advance=function(...args) {
          const result=advance.apply(this,args);
          if(result) window.drive();
          return result;
        };
        const prepare=CoopRoom.prototype.prepare, receive=CoopRoom.prototype.receive;
        CoopRoom.prototype.prepare=function(...args){prepare.apply(this,args); window.drive();};
        CoopRoom.prototype.receive=function(m){receive.call(this,m); if(m.type==='ready') window.drive();};
      },{inputs,seed});
    }
    const [a,b]=pages;
    await a.goto(url);
    await checkBoard(a);
    await checkStompAnimation(a);
    await observe(a);
    await a.locator('#coop-create').click();
    await a.waitForFunction(()=>window.observed?.peer.open);
    const link=await a.locator('#coop-link').inputValue(), code=await a.locator('#coop-share-code').inputValue();
    await b.goto(link); await observe(b);
    assert.equal(await b.locator('#coop-code').inputValue(),code);
    await b.locator('#coop-join-form button').click();
    await Promise.all(pages.map(p=>p.locator('#coop-ready').waitFor()));
    await Promise.all(pages.map(p=>p.clock.install()));
    await Promise.all(pages.map(p=>p.clock.pauseAt(new Date(Date.now()+1000))));
    await Promise.all(pages.map(p=>p.locator('#coop-ready').dispatchEvent('click')));
    await Promise.all(pages.map(p=>p.waitForFunction(()=>window.observed.playing,null,{polling:50})));
    const advance=ms=>Promise.all(pages.map(p=>p.clock.runFor(ms)));
    await advance(1200);
    await a.keyboard.press('Escape');
    await b.locator('#coop-ready').waitFor();
    assert.equal(await b.evaluate(()=>observed.playing),false);
    // Drop the transport while paused, then rejoin the existing timeline.
    await b.evaluate(()=>observed.channel.close());
    for(let i=0;i<10;i++){
      await advance(500);
      if(await b.evaluate(()=>observed.connected && observed.epoch[0]>1)) break;
    }
    assert.ok(await b.evaluate(()=>observed.connected && observed.epoch[0]>1),'resumed session');
    await Promise.all(pages.map(p=>p.locator('#coop-ready').dispatchEvent('click')));
    await Promise.all(pages.map(p=>p.waitForFunction(()=>observed.playing,null,{polling:50})));
    for(let i=0;i<Math.ceil(inputs.length/20)+15;i++){
      await advance(1000);
      if((await Promise.all(pages.map(p=>p.evaluate(()=>observed.timeline.committed.level)))).every(n=>n===2)) break;
    }
    const result=await Promise.all(pages.map(p=>p.evaluate(()=>({
      level:observed.timeline.committed.level, scores:observed.timeline.committed.players.map(p=>p.score),
      verified:observed.timeline.verified,status:document.querySelector('#coop-status').textContent
    }))));
    for(const r of result) {
      assert.equal(r.level,2,JSON.stringify(result)); assert.ok(r.verified>=20);
      assert.equal(r.scores[0]+r.scores[1],600);
    }
    assert.deepEqual(result[0].scores,result[1].scores);
    for(const [id,p] of pages.entries()) {
      for(const player of [0,1]) {
        const label=await p.locator('#coop-p'+player).innerText();
        assert.ok(label.includes(result[id].scores[player]+' bodů'));
        assert.equal(label.includes('(ty)'),id===player);
      }
    }
    // File entry uses a manually entered code and the bundled client.
    await a.locator('#coop-leave').dispatchEvent('click');
    await b.goto(pathToFileURL(path.join(root,'index.html')).href);
    await b.locator('#open-coop').click();
    await a.locator('#coop-create').dispatchEvent('click');
    await a.waitForFunction(()=>observed.peer.open,null,{polling:50});
    await b.locator('#coop-code').fill(await a.locator('#coop-share-code').inputValue());
    await b.locator('#coop-join-form button').click();
    await b.locator('#coop-ready').waitFor();
    assert.deepEqual(errors,[]);
    console.log('Two-browser WebRTC campaign passed.',result[0].scores);
  } finally { await browser?.close(); server.closeAllConnections(); server.close(); }
}
check().then(()=>process.exit(0),e=>{console.error(e);process.exit(1);});
