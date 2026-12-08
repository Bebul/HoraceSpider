import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const code = ['world','sync'].map(n=>fs.readFileSync(new URL('../src/coop-'+n+'.js',import.meta.url),'utf8')).join('\n');
const {CoopWorld: world, CoopTimeline} = vm.runInNewContext(code+'\n;({CoopWorld,CoopTimeline})',
  {structuredClone,crypto,performance,setTimeout,clearTimeout});

test('seven connected floors, four distinct ladders per floor, repeatable seed', () => {
  const w = world.create(100);
  assert.equal(w.web.length,84);
  assert.ok(w.ladders.length === 7 && w.ladders.every(c=>new Set(c).size===4));
  assert.deepEqual(w,world.create(100));
  assert.notDeepEqual(w.ladders,world.create(101).ladders);
});

function trap(w,id=0) {
  const s = {id,x:1,y:27,mode:'trap',hits:0,wait:50,owner:-1};
  w.spiders=[s]; w.unborn=0; w.remaining=1; w.web[72]=4;
  for (const p of w.players) Object.assign(p,{x:1,y:25,shield:100});
  return s;
}
test('either player can supply the fourth stomp and gets the points on impact', () => {
  for (const finisher of [0,1]) {
    const w=world.create(1), s=trap(w);
    const order=[1-finisher,1-finisher,finisher,finisher];
    for (const [i,id] of order.entries()) {
      Object.assign(w.players[id],{x:s.x,y:25,stamp:4});
      world.step(w,[0,0]);
      assert.equal(s.hits,i+1);
      assert.equal(s.mode,i===3 ? 'fall' : 'trap');
    }
    while(w.remaining) world.step(w,[0,0]);
    assert.equal(w.players[finisher].score,100);
    assert.equal(w.players[1-finisher].score,0);
  }
});
test('a stomped spider lands one floor down and repairs at most one grade of damage', () => {
  for (const damage of [0,1,2,3]) {
    const w=world.create(1), s=trap(w);
    s.y=7; s.hits=3;
    w.web.fill(0); w.web[12]=4; w.web[24]=damage;
    Object.assign(w.players[0],{y:5,stamp:4});
    world.step(w,[0,0]);
    assert.equal(s.mode,'fall');
    assert.equal(w.players[0].score,0);
    assert.ok(world.step(w,[0,0]).includes('impact'));
    assert.equal(w.spiders.length,0);
    assert.deepEqual({...w.effects[0]},{x:1,y:9,age:0});
    assert.equal(w.web[24],Math.max(0,damage-1));
    assert.equal(w.players[0].score,100);
  }
});

test('a spider caught one floor below needs four new stomps before it scores', () => {
  const w=world.create(1), s=trap(w);
  s.y=7; s.hits=3;
  w.web.fill(0); w.web[12]=w.web[24]=4;
  Object.assign(w.players[0],{y:5,stamp:4});
  world.step(w,[0,0]);
  assert.ok(!world.step(w,[0,0]).includes('impact'));
  assert.equal(w.spiders[0],s);
  assert.deepEqual([s.mode,s.y,s.hits,s.wait],['trap',11,0,130]);
  assert.equal(w.web[24],4);
  assert.equal(w.players[0].score,0);
  assert.equal(w.remaining,1);

  Object.assign(w.players[1],{x:1,y:9});
  for (let i=0;i<4;i++) {
    w.players[1].stamp=4;
    world.step(w,[0,0]);
  }
  assert.ok(world.step(w,[0,0]).includes('impact'));
  assert.equal(w.effects[0].y,13);
  assert.equal(w.players[0].score,0);
  assert.equal(w.players[1].score,100);
});

test('partner cuts the web, the corner player waits and takes the kill', () => {
  for (const side of [0,1]) {
    const w=world.create(2), [hunter,builder]=w.players;
    const x = col => side ? 46-col : col;
    const dx = side ? 1 : -1;
    Object.assign(hunter,{x:x(0),y:25,dx,shield:0});
    Object.assign(builder,{x:x(5),y:25,dx,shield:0});
    w.web.fill(0); w.web[72+(x(5)>>2)]=3;
    w.unborn=0; w.remaining=2;
    const repairer={id:1,x:x(12),y:25,dx,dy:0,mode:'walk',wait:5,pose:0};
    const follower={...repairer,id:2,x:x(16)};
    w.spiders=[repairer,follower];
    for (let t=0;t<100 && repairer.mode!=='trap';t++) world.step(w,[0,16]);
    assert.equal(repairer.mode,'trap');
    assert.equal(hunter.x,x(0));
    assert.ok(builder.y>25);
    for (let t=0;t<49 && hunter.score===0;t++) {
      world.step(w,[hunter.x===x(5) ? 16 : side ? 8 : 4,0]);
      if (follower.y===25 && repairer.mode==='trap')
        assert.ok(Math.abs(follower.x-x(0))>=7);
    }
    assert.equal(hunter.serum,3);
    assert.equal(hunter.score,100);
    assert.equal(builder.score,0);
  }
});
test('a fresh spider cannot spawn behind a player in a cut-off corner', () => {
  for (let seed=0;seed<256;seed++) {
    const w=world.create(seed);
    for (const p of w.players) Object.assign(p,{y:25,x:p.id ? 45 : 1,dx:p.id ? 1 : -1});
    w.web[73]=w.web[82]=4;
    world.step(w,[0,0]);
    assert.equal(w.spiders.length,1);
    assert.notEqual(w.spiders[0].y,25);
  }
});
test('a repairer enters the hole and can be stamped from the row above', () => {
  const w = world.create(10);
  const spider = {id:0, mode:'walk', x:4, y:25, dx:1, dy:0, pose:0, wait:1};
  w.spiders = [spider]; w.unborn = 0; w.web.fill(0); w.web[73] = 4;
  world.step(w,[0,0]);
  assert.deepEqual([spider.mode,spider.x,spider.y],['trap',5,27]);
  Object.assign(w.players[0],{x:5,y:25});
  for (let i=0; i<40 && spider.mode==='trap'; i++) world.step(w,[16,0]);
  assert.equal(spider.owner,0);
  assert.ok(spider.y > 27);
});

test('both players walk from spawn, retain direction after a stomp and fall, and march at the edge', () => {
  const w = world.create(1);
  w.unborn = 0; w.web.fill(0);
  world.step(w,[0,0]);
  assert.deepEqual(Array.from(w.players,p=>p.x),[1,45]);
  for (const p of w.players) { p.y = 25; w.web[72+(p.x>>2)] = 3; }
  while (w.web[72] !== 4) world.step(w,[16,16]);
  for (let i=0; i<70; i++) world.step(w,[0,0]);
  assert.equal(w.players[0].y,29); assert.equal(w.players[1].y,29);
  assert.ok(w.players[0].x>1 && w.players[1].x<45);
  for (let i=0; i<150; i++) world.step(w,[0,0]);
  assert.deepEqual(Array.from(w.players,p=>p.x),[46,0]);
  const poses = w.players.map(p=>p.pose);
  for (let i=0; i<3; i++) world.step(w,[0,0]);
  assert.deepEqual(Array.from(w.players,p=>p.x),[46,0]);
  for (const p of w.players) assert.notEqual(p.pose,poses[p.id]);
});

test('an unattended trap lasts 130 ticks and each following repair takes 13 ticks', () => {
  const w = world.create(1);
  const spider = {id:0, x:5, y:25, dx:1, dy:0, pose:0, mode:'walk', wait:1};
  w.spiders = [spider]; w.unborn = 0; w.web.fill(0); w.web[73] = 4;
  world.step(w,[0,0]);
  assert.equal(spider.mode,'trap');
  for (let t=0; t<129; t++) world.step(w,[0,0]);
  assert.equal(spider.mode,'trap');
  world.step(w,[0,0]);
  assert.equal(spider.mode,'walk');
  for (const damage of [3,2,1]) {
    for (let t=0; t<12; t++) world.step(w,[0,0]);
    assert.equal(w.web[73],damage);
    world.step(w,[0,0]);
    assert.equal(w.web[73],damage-1);
  }
});

test('one spider heads to a hole while others patrol and turn away from occupied cells', () => {
  const w = world.create(1);
  w.web.fill(0); w.web[73] = 4;
  w.unborn = 0;
  const repairer = {id:0,x:10,y:25,dx:1,dy:0,pose:0,mode:'walk',wait:1};
  const patroller = {...repairer,id:1,x:14};
  const blocker = {...repairer,id:2,x:16,wait:2};
  w.spiders = [repairer,patroller,blocker];
  world.step(w,[0,0]);
  assert.equal(repairer.x,9);
  assert.equal(patroller.x,14);
  assert.equal(patroller.dx,-1);
  assert.equal(blocker.x,16);
});

test('an unattended spider escapes and repairs the hole', () => {
  const w=world.create(3), s=trap(w);
  for (const p of w.players) p.x=15;
  s.wait=1;
  world.step(w,[0,0]);
  assert.equal(s.mode,'walk'); assert.equal(w.web[72],3);
});
test('an expiring spider waits under either player through the stomp and repairs the floor on release', () => {
  for (const id of [0,1]) {
    const w=world.create(1), s=trap(w), p=w.players[id];
    w.players[1-id].x=16;
    Object.assign(p,{shield:0,stamp:2});
    s.wait=1;
    const keys=[0,0]; keys[id]=16;
    let impacts=0;
    for (let t=0;t<40 && w.remaining;t++) {
      const events=world.step(w,keys);
      assert.ok(!events.includes('hit'));
      assert.equal(p.serum,3);
      if (events.includes('impact')) impacts++;
    }
    assert.equal(impacts,1);
    assert.equal(p.score,100);
    assert.equal(w.web[72],0);
    world.step(w,[0,0]);
    assert.equal(p.y,25);
  }
});
test('partial occupation blocks escape until the last player clears the two-cell exit', () => {
  const w=world.create(1), s=trap(w);
  Object.assign(w.players[0],{x:2,wait:2,shield:0});
  w.players[1].x=20; s.wait=1;
  world.step(w,[0,0]);
  assert.equal(s.mode,'trap');
  assert.equal(w.players[0].serum,3);
  world.step(w,[0,0]); world.step(w,[0,0]);
  assert.equal(s.mode,'walk');
  assert.equal(w.web[72],3);
});

test('independent serum, respawn protection, spectator revival and game over', () => {
  const w=world.create(1), p=w.players[0];
  const s=trap(w); Object.assign(s,{mode:'walk',y:25,wait:500}); w.web[72]=0;
  p.shield=0;
  world.step(w,[0,0]);
  assert.equal(p.serum,2); assert.equal(w.players[1].serum,3);
  for(let i=0;i<20;i++) world.step(w,[0,0]);
  assert.equal(p.x,0); assert.equal(p.y,29); assert.equal(p.shield,40);
  Object.assign(p,{serum:1,shield:0,x:1,y:25});
  world.step(w,[0,0]);
  assert.equal(p.serum,0); assert.equal(w.over,false);
  w.spiders=[]; w.remaining=0;
  world.step(w,[0,0]); assert.equal(p.serum,1);
  for(const actor of w.players) Object.assign(actor,{x:1,y:25,shield:0,serum:1});
  w.spiders=[{...s,x:1,y:25}];
  world.step(w,[0,0]); assert.equal(w.over,true);
});

test('jitter and different frame rates converge with exactly-once publication', () => {
  const packets=[[],[]], emitted=[[],[]], peers=[0,1].map(id=>new CoopTimeline(72,id,
    m=>packets[1-id].push(m),(events,w)=>emitted[id].push([w.tick,...events])));
  function deliver(id) {
    for(const m of packets[id].splice(0)) {
      if(m.type==='input') peers[id].input(m.tick,m.mask);
      else peers[id].hash(m);
    }
  }
  for(let i=0;i<2400;i++) {
    for(const [id,p] of peers.entries()) {
      if(p.world.tick<500 && (id ? i%3 : i%2)) p.advance([0,4,8,1,2,16][Math.floor((p.world.tick+id)/7)%6]);
      if(i%(id?5:13)===0) deliver(id);
    }
  }
  deliver(0); deliver(1); deliver(0);
  assert.equal(peers[0].verified,500);
  assert.equal(peers[1].verified,500);
  assert.deepEqual(peers[0].world,peers[1].world);
  assert.deepEqual(emitted[0],emitted[1]);
  assert.equal(emitted[0].length,500);
});
test('late stomp changes the repairer route on replay', () => {
  const make=id=>new CoopTimeline(3,id,()=>{},()=>{});
  const peers=[make(0),make(1)];
  for(const p of peers) {
    const w=p.world; w.web.fill(0); w.web[72]=3; w.unborn=0;
    Object.assign(w.players[1],{x:1,y:25});
    w.spiders=[{id:0,mode:'walk',x:10,y:25,dx:1,dy:0,wait:6,hits:0,pose:0}];
  }
  for(let i=0;i<15;i++) { peers[0].advance(0); peers[1].advance(16); peers[1].input(i+1,0); }
  const guessed=peers[0].world.spiders[0].x;
  for(let i=0;i<15;i++) peers[0].input(i+1,16);
  assert.notEqual(guessed,peers[0].world.spiders[0].x);
  assert.deepEqual(peers[0].world,peers[1].world);
});
test('prediction stops at two seconds and missing inputs can be resent', () => {
  const q=[], p=new CoopTimeline(1,0,m=>q.push(m),()=>{});
  for(let n=0;n<40;n++) assert.equal(p.advance(0),true);
  assert.equal(p.advance(0),false);
  q.length=0; p.resend(30);
  assert.deepEqual(q.map(m=>m.tick),Array.from({length:10},(_,i)=>31+i));
  p.input(1,0); assert.equal(p.advance(0),true);
});
test('divergent checksum replays from last agreed frame, persistent difference stops play', () => {
  const q=[], p=new CoopTimeline(1,0,m=>q.push(m),()=>{});
  for(let t=1;t<=20;t++){p.advance(0);p.input(t,0);}
  const digest=p.digest(20);
  p.world.players[0].score=123;
  p.hash({tick:20,value:digest});
  assert.equal(q.at(-1).retry,true); assert.equal(q.at(-1).value,digest);
  p.hash({tick:20,value:digest,retry:true}); assert.equal(p.verified,20);
  for(let t=21;t<=40;t++){p.advance(0);p.input(t,0);}
  p.hash({tick:40,value:0});
  assert.throws(()=>p.hash({tick:40,value:0,retry:true}),/stále liší/);
});
