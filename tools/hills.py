"""Extract hill resources and differential test vectors from the unmodified snapshot (SkoolKit 10)."""
from base64 import b64encode
from hashlib import sha256
import json
from pathlib import Path

from skoolkit.simulator import Simulator
from skoolkit.simutils import from_snapshot, PC, T, R
from skoolkit.snapshot import Snapshot

ROOT = Path(__file__).resolve().parents[1]
SNAPSHOT = str(ROOT / 'ZX/HSPIDER.Z80')
encode = lambda data: b64encode(bytes(data)).decode('ascii')


class Keyboard:
    keys = 0
    recording = None

    def read_port(self, registers, port):
        if registers[PC] == 0x6FD6:
            return 0xFE
        value = 255
        for bit, row, column in ((1, 4, 1), (2, 1, 2), (4, 32, 1), (8, 32, 4)):
            if self.keys & bit and not (port >> 8) & row:
                value &= ~column
        return value

    def write_port(self, registers, port, value):
        if self.recording is not None and port & 255 == 254:
            self.recording.append((registers[T], value & 16))


def run(route, assets, sounds):
    sim = from_snapshot(Simulator, Snapshot.get(SNAPSHOT), config={'fast_djnz': True, 'fast_ldir': True})
    mem, reg = sim.memory, sim.registers
    keys = Keyboard()
    sim.set_tracer(keys)
    frames, seeds, audio = [], [], []
    playing = False
    origin = 0
    sound = None

    def word(address):
        return mem[address] + mem[address + 1] * 256

    for _ in range(60_000_000):
        pc = reg[PC]
        if pc == 0x605D and not playing:
            playing = True
            assets['blocks'] = [[a, encode(mem[a:b])] for a, b in ((0x4000, 0x6000), (0x654C, 0x69A8))]
            assets['font'] = encode(mem[0x3D00:0x4000])
            origin = reg[T]
        if playing:
            if pc == 0x6D48 and mem[0x5ED7] == 63:
                seeds.append(reg[0])
            if pc in (0x03B5, 0x6DF1) and sound is None:
                # Sweep routine calls itself with JR, not CALL.
                if pc == 0x03B5:
                    name = f'rom-{reg[4]*256+reg[5]:04x}-{reg[6]*256+reg[7]:04x}'
                else:
                    name = 'step' if reg[2] == 0 else 'impact'
                sound = name, word(reg[12]), reg[T]
                keys.recording = []
                audio.append(name)
            if sound and pc == sound[1]:
                name, _, start = sound
                edges = [t-start for t, bit in keys.recording]
                sounds[name] = dict(cycles=reg[T]-start, edges=edges)
                sound = None
                keys.recording = None
            if pc in (0x6075, 0x6398, 0x604A):
                screen = bytes(mem[0x4000:0x5B00])
                frames.append(dict(pc=pc, keys=keys.keys, pos=word(0x6908), sprite=word(0x690A),
                                   jump=mem[0x68F8], hit=mem[0x6901], serum=mem[0x6902],
                                   score=int(bytes(mem[0x68BB:0x68C0])), screen=sha256(screen).hexdigest(),
                                   actors=bytes(mem[0x690F:0x6957]).hex(), audio=audio[:], cycles=reg[T]-origin))
                origin = reg[T]
                audio.clear()
                if pc != 0x6075:
                    break
                tick = len(frames)
                if route == 'crossing':
                    keys.keys = 5 if tick in (7, 22, 25) else 0
                elif route == 'recovery':
                    x = mem[0x6908] & 31
                    spider_near = any(mem[p] and 0 <= (mem[p+4] & 31) - x <= 9
                                      for p in range(0x690F, 0x6957, 12))
                    edge_near = mem[0x68D1] and 1 <= (mem[0x68D2] & 31) - x <= 7
                    keys.keys = 5 if spider_near or (mem[0x6902] < 5 and edge_near) else 0
                elif route == 'movement':
                    keys.keys = {1:1, 8:8, 9:4, 11:5, 13:1}.get(tick, 0)
                    if tick == 16:
                        break
                else:
                    keys.keys = 0
        sim.opcodes[mem[pc]]()
    else:
        raise RuntimeError(f'{route}: timeout at ${reg[PC]:04X}')
    print(route, len(frames), hex(frames[-1]['pc']), frames[-1]['score'], frames[-1]['serum'], 'seeds',len(seeds))
    return dict(seeds=seeds, frames=frames)


if __name__ == '__main__':
    data, tones = {}, {}
    traces = {name: run(name, data, tones) for name in ('crossing', 'movement', 'idle', 'recovery')}
    assert traces['crossing']['frames'][-1]['pc'] == 0x6398
    assert traces['idle']['frames'][-1]['serum'] == 0
    assert traces['recovery']['frames'][-1]['pc'] == 0x6398
    assert 0 < traces['recovery']['frames'][-1]['serum'] < 5
    data['seeds'] = traces['crossing']['seeds']
    data['tones'] = tones
    (ROOT / 'assets/hills.js').write_text('const hillAssets = ' + json.dumps(data, separators=(',', ':')) + ';\n')
    (ROOT / 'test/hills.json').write_text(json.dumps(traces, indent=1) + '\n')
