// Signalling only locates the two browsers. All game traffic uses DataConnection.
class CoopRoom {
  static version = 8;
  constructor(slot, update, publish) {
    this.slot = slot;
    this.update = update;
    this.publish = publish;
    this.token = Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-');
    this.seed = crypto.getRandomValues(new Uint32Array(1))[0];
    this.epoch = [0,0];
    this.ready = [false,false];
    this.message = '';
    this.code = '';
    this.connected = false;
    this.closed = false;
    this.skew = 0;
  }
  get playing() { return this.connected && this.ready.every(Boolean) && !this.timeline.committed.over; }
  start(code) {
    this.code = code;
    const prefix = 'horace-coop-';
    const options = window.HoracePeerOptions || {};
    this.peer = this.slot === 0 ? new Peer(prefix+code,options) : new Peer(options);
    this.peer.on('open', () => {
      if (this.closed) return;
      if (this.slot) this.dial();
      else this.status('Pošli parťákovi kód nebo odkaz.');
    });
    this.peer.on('connection', c => {
      if (this.slot || this.channel || this.closed) c.close();
      else this.bind(c);
    });
    this.peer.on('error', e => {
      if (this.closed) return;
      if (this.timeline && this.slot && e.type === 'peer-unavailable') this.retry();
      else if (!this.connected) this.fail('Spojení se nezdařilo ('+e.type+'). Zkus to znovu.');
    });
    this.peer.on('disconnected', () => {
      if (!this.closed && !this.peer.destroyed) this.peer.reconnect();
    });
    this.status(this.slot ? 'Připojuji se k parťákovi…' : 'Zakládám místnost…');
  }
  status(text) { this.message = text; this.update(); }
  send(m) { if (this.channel?.open) this.channel.send(m); }
  dial() {
    if (this.closed || this.peer.disconnected || this.channel) return;
    this.bind(this.peer.connect('horace-coop-'+this.code,{reliable:true,serialization:'json'}));
  }
  retry() {
    clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => {
      if (this.closed || this.connected) return;
      if (this.channel || this.peer.disconnected) this.retry();
      else this.dial();
    },1200);
  }
  bind(c) {
    this.channel = c;
    let timer = setTimeout(() => lost(),12000);
    const lost = () => {
      if (this.channel !== c) return;
      this.channel = null;
      clearTimeout(timer);
      c.close();
      this.connected = false;
      this.ready.fill(false);
      if (this.closed) return;
      if (!this.timeline) { this.fail('Spojení se nepodařilo. Zkontroluj kód, síť nebo nastavení TURN.'); return; }
      this.status('Spojení přerušeno. Čekám na opětovné připojení…');
      if (this.slot) this.retry();
    };
    c.on('open', () => {
      if (this.slot) this.send({type:'hello',version:CoopRoom.version,token:this.token,
        received:this.timeline?.received ?? 0,verified:this.timeline?.verified ?? 0,head:this.timeline?.world.tick ?? 0});
    });
    c.on('data', m => {
      if (this.closed || this.channel !== c) return;
      try {
        this.receive(m);
        if (this.connected) clearTimeout(timer);
      } catch (e) { this.fail(e.message,true); }
    });
    c.on('close',lost);
    c.on('error',lost);
  }
  receive(m) {
    if (!m || typeof m.type !== 'string') throw Error('Neplatná zpráva.');
    if (m.type === 'end') { this.fail(m.reason || 'Parťák ukončil partii.'); return; }
    if (!this.connected) {
      if (m.version !== CoopRoom.version) throw Error('Každý máte jinou verzi hry.');
      if (!this.slot && m.type === 'hello') {
        if (this.guest && this.guest !== m.token) {
          const c = this.channel;
          this.channel = null;
          c.send({type:'end',reason:'Tato místnost už má dva hráče.'});
          setTimeout(() => c.close(),100);
          return;
        }
        this.guest = m.token;
        this.epoch[0]++;
        this.send({type:'welcome',version:CoopRoom.version,seed:this.seed,epoch:this.epoch,
          received:this.timeline?.received ?? 0,verified:this.timeline?.verified ?? 0,head:this.timeline?.world.tick ?? 0});
      } else if (this.slot && m.type === 'welcome') {
        if (this.timeline && this.seed !== m.seed) throw Error('Pozvánka patří jiné partii.');
        this.seed = m.seed;
        this.epoch = [...m.epoch];
      } else throw Error('Neočekávaná odpověď při připojení.');
      this.connected = true;
      this.ready.fill(false);
      this.timeline ??= new CoopTimeline(this.seed,this.slot,v=>this.send(v),this.publish);
      this.timeline.resend(m.received,m.verified);
      // A paused browser can be a few ticks behind. Supply neutral local input
      // for that tail so both reach the same confirmed tick before resuming.
      if (!Number.isSafeInteger(m.head) || m.head < 0 || m.head > this.timeline.world.tick+40)
        throw Error('Nelze sjednotit čas po přerušení spojení.');
      this.resumeAt = Math.max(m.head,this.timeline.world.tick);
      this.align();
      this.status('Spojeno. Připrav se ke společné hře.');
      return;
    }
    const other = 1-this.slot;
    switch (m.type) {
      case 'input':
        this.timeline.input(m.tick,m.mask);
        if (this.resumeAt) this.align();
        break;
      case 'hash': this.timeline.hash(m); break;
      case 'pause':
        if (m.epoch > this.epoch[other]) {
          this.epoch[other] = m.epoch;
          this.ready.fill(false);
          this.status('Společná pauza.');
        }
        break;
      case 'ready':
        if (m.epoch === this.epoch.join('/')) { this.ready[other] = true; this.update(); }
        break;
      case 'ping':
        this.send({type:'clock',sent:m.sent,tick:this.timeline.world.tick}); break;
      case 'clock':
        if (this.slot && this.playing) {
          const elapsed = Math.min(500,performance.now()-m.sent);
          this.skew = Math.max(-5,Math.min(5,(m.tick+elapsed/100-this.timeline.world.tick)*2));
        }
        break;
      default: throw Error('Neznámá zpráva.');
    }
  }
  align() {
    while (this.timeline.world.tick < this.resumeAt) {
      if (!this.timeline.advance(0)) return;
    }
    if (this.timeline.confirmed >= this.resumeAt) { this.resumeAt = 0; this.update(); }
  }
  pause() {
    if (!this.connected || !this.ready.some(Boolean)) return;
    this.ready.fill(false);
    this.send({type:'pause',epoch:++this.epoch[this.slot]});
    this.status('Společná pauza.');
  }
  prepare() {
    if (!this.connected || this.timeline.confirmed < this.resumeAt || this.timeline.committed.over) return;
    this.ready[this.slot] = true;
    this.send({type:'ready',epoch:this.epoch.join('/')});
    this.update();
  }
  advance(mask) {
    if (!this.playing) return false;
    const moved = this.timeline.advance(mask);
    if (this.slot && moved && this.timeline.world.tick % 20 === 0)
      this.send({type:'ping',sent:performance.now()});
    return moved;
  }
  fail(reason,notify=false) {
    if (notify) this.send({type:'end',reason});
    this.close();
    this.status(reason);
  }
  close() {
    this.closed = true;
    this.connected = false;
    clearTimeout(this.retryTimer);
    this.peer?.destroy();
  }
}
