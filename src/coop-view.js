class CoopView {
  constructor(canvas) {
    this.ctx = canvas.getContext('2d');
    this.frames = new Map(atlas.flatMap(g => g.frames).map(f => [f.address,f]));
    this.tiles = new Map();
    this.buffers = new Map();
    this.voices = new Set();
  }
  tile(address,x,y,ink) {
    const key = address+'/'+ink;
    let tile = this.tiles.get(key);
    if (!tile) {
      const f = this.frames.get(address);
      tile = document.createElement('canvas');
      tile.width = f.w; tile.height = f.h;
      const ctx = tile.getContext('2d');
      ctx.drawImage(sheet,f.x,f.y,f.w,f.h,0,0,f.w,f.h);
      for (const [col,attr] of f.attrs.entries()) {
        ctx.globalCompositeOperation = 'source-atop';
        ctx.fillStyle = spectrumColor(ink ?? (attr & 7));
        ctx.fillRect(col*8,0,8,f.h);
        if (ink === undefined) {
          ctx.globalCompositeOperation = 'destination-over';
          ctx.fillStyle = spectrumColor((attr >> 3) & 7);
          ctx.fillRect(col*8,0,8,f.h);
        }
      }
      this.tiles.set(key,tile);
    }
    this.ctx.drawImage(tile,x*8,y*8);
  }
  draw(w) {
    if (!sheet.complete || !sheet.naturalWidth) return;
    this.ctx.fillStyle = '#000';
    this.ctx.fillRect(0,0,384,256);
    for (let i=0; i<w.web.length; i++) {
      const x = 4*(i%12), y = 3+4*Math.floor(i/12);
      this.tile(0x5bcd,x,y);
      this.tile(0x6556 + 16*w.web[i],x+1,y);
    }
    w.ladders.forEach((cols,f) => cols.forEach(x => this.tile(0x5d06,x,4+4*f)));
    for (let x=0; x<48; x+=4) this.tile(0x5ce6,x,31);
    for (const s of w.spiders) {
      const trapped = s.mode === 'trap';
      const frame = trapped ? 0x65e6 : s.dy || s.mode === 'fall' ? 0x6606 : 0x65a6 + 32*s.pose;
      this.tile(frame,s.x,s.y,2);
    }
    for (const fx of w.effects) this.tile([0x662e,0x664e,0x666e,0x668e][fx.age>>1],fx.x,fx.y,2);
    for (const p of w.players) {
      if (!p.serum || p.respawn) continue;
      let frame = 0x5d3e + 32*p.face + 136*p.pose;
      if (p.stamp) frame = p.stamp === 2 || p.stamp === 3 ? 0x5e46 : 0x5e66;
      this.tile(frame,p.x,p.y-(p.stamp===3 ? 1 : 0),p.id ? 5 : 4);
    }
  }
  unlock() {
    if (!window.AudioContext) return;
    this.audio ??= new AudioContext();
    this.audio.resume().catch(()=>{});
  }
  silence() {
    for (const v of this.voices) v.stop();
    this.voices.clear();
  }
  sound(event) {
    if (this.audio?.state !== 'running' || event === 'level') return;
    if (!this.buffers.has(event)) {
      // Sample the original port FE routine once and cache each effect.
      const game = new HoraceGame(), cpu = game.cpu;
      cpu.pc = 0x6df1; cpu.sp = 0x8000; cpu.push(0x6020);
      cpu.bc = event === 'stamp' ? 0x0410 : event === 'hit' ? 0x0310 : 2;
      cpu.de = event === 'stamp' ? 0 : event === 'hit' ? 0x0800 : 0x0080;
      game.mem[0x5ffe] = 31;
      const start = cpu.t;
      game.run(400000,z=>z.pc===0x6020);
      const rate = this.audio.sampleRate;
      const buf = this.audio.createBuffer(1,Math.ceil((cpu.t-start)*rate/3500000),rate);
      const samples = buf.getChannelData(0);
      let edge = 0;
      for (let i=0; i<samples.length; i++) {
        while (edge<game.edges.length && game.edges[edge]-start<=i*3500000/rate) edge++;
        samples[i] = edge%2 ? .14 : 0;
      }
      this.buffers.set(event,buf);
    }
    const source = this.audio.createBufferSource();
    source.buffer = this.buffers.get(event);
    source.connect(this.audio.destination);
    source.onended = () => { source.disconnect(); this.voices.delete(source); };
    this.voices.add(source);
    source.start();
  }
}
