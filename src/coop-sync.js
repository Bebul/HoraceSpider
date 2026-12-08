// Input tick 1 advances the shared seed state (tick 0) by 50 ms.
class CoopTimeline {
  constructor(seed, slot, send, publish) {
    this.slot = slot;
    this.send = send;
    this.publish = publish;
    this.world = CoopWorld.create(seed);
    this.frames = new Map([[0, {world:this.world, remote:0, events:[]}]]);
    this.inputs = [new Map(), new Map()];
    this.confirmed = this.received = this.verified = 0;
    this.hashes = new Map();
    this.repaired = new Set();
    this.checkpoints = new Map();
  }
  get committed() { return this.frames.get(this.confirmed).world; }
  simulate(tick) {
    const prev = this.frames.get(tick-1);
    const remote = this.inputs[1-this.slot].get(tick) ?? prev.remote;
    const local = this.inputs[this.slot].get(tick);
    this.world = structuredClone(prev.world);
    const events = CoopWorld.step(this.world, this.slot ? [remote,local] : [local,remote]);
    this.frames.set(tick,{world:this.world, remote, events});
  }
  advance(mask) {
    if (this.world.tick - this.confirmed >= 40) return false;
    const tick = this.world.tick + 1;
    this.inputs[this.slot].set(tick,mask);
    this.simulate(tick);
    this.send({type:'input',tick,mask});
    this.commit();
    return true;
  }
  input(tick, mask) {
    if (!Number.isSafeInteger(tick) || tick < 1 || !Number.isInteger(mask) || mask < 0 || mask > 31)
      throw Error('Neplatný herní vstup.');
    if (tick <= this.received) return;
    if (tick !== this.received+1 || tick > this.world.tick+41) throw Error('Chybí část historie vstupů.');
    this.received = tick;
    this.inputs[1-this.slot].set(tick, mask);
    if (tick <= this.world.tick && this.frames.get(tick).remote !== mask) this.replay(tick);
    this.commit();
  }
  replay(first) {
    const end = this.world.tick;
    for (let t=first; t<=end; t++) this.simulate(t);
  }
  commit() {
    const end = Math.min(this.received,this.world.tick);
    while (this.confirmed < end) {
      const t = ++this.confirmed, frame = this.frames.get(t);
      this.publish(frame.events,frame.world);
      if (t % 20 === 0) {
        this.send({type:'hash',tick:t,value:this.digest(t)});
        this.verify(t);
      }
    }
  }
  digest(tick) {
    let h = 2166136261;
    for (const c of JSON.stringify(this.frames.get(tick).world))
      h = Math.imul(h ^ c.charCodeAt(0),16777619);
    return h >>> 0;
  }
  hash(message) {
    const t = message.tick;
    if (t <= this.verified) {
      // The other peer may have lost the reply just before a disconnect.
      const saved = this.checkpoints.get(t);
      if (message.retry && saved && !saved.retry) {
        saved.retry = true;
        this.send({type:'hash',tick:t,value:saved.value,retry:true});
      }
      return;
    }
    if (!Number.isSafeInteger(t) || t % 20 || t > this.world.tick+41) throw Error('Neplatný kontrolní krok.');
    this.hashes.set(t,message);
    if (t <= this.confirmed) this.verify(t);
  }
  verify(t) {
    const msg = this.hashes.get(t);
    if (!msg || t !== this.verified+20 || t > this.confirmed) return;
    if (msg.value !== this.digest(t) || msg.retry) {
      if (!this.repaired.has(t)) {
        this.replay(this.verified+1);
        this.repaired.add(t);
        this.send({type:'hash',tick:t,value:this.digest(t),retry:true});
      }
      if (!msg.retry) return;
      if (msg.value !== this.digest(t)) throw Error('Po přehrání vstupů se stav stále liší. Založ novou partii.');
    }
    const before = this.verified;
    this.verified = t;
    this.checkpoints.set(t,{value:this.digest(t), retry:this.repaired.has(t)});
    this.checkpoints.delete(t-100);
    for (let i=before; i<t; i++) this.frames.delete(i);
    for (let i=before+1; i<=t; i++) for (const stream of this.inputs) stream.delete(i);
    this.hashes.delete(t);
    this.repaired.delete(t);
    this.verify(t+20);
  }
  resend(received, verified = this.verified) {
    if (!Number.isSafeInteger(received) || received < this.verified || received > this.world.tick)
      throw Error('Průběh této partie nelze obnovit.');
    for (let t=received+1; t<=this.world.tick; t++)
      this.send({type:'input',tick:t,mask:this.inputs[this.slot].get(t)});
    // The counterpart may have missed our last checksum just before disconnection.
    if (!Number.isSafeInteger(verified) || verified < 0 || verified % 20 || verified > received)
      throw Error('Neplatný kontrolní krok při obnovení.');
    for (let t=verified+20; t<=this.confirmed; t+=20) {
      const saved = this.checkpoints.get(t);
      if (!saved && !this.frames.has(t)) throw Error('Chybí společný kontrolní bod.');
      this.send({type:'hash',tick:t,value:saved?.value ?? this.digest(t),retry:saved?.retry ?? this.repaired.has(t)});
    }
  }
}
