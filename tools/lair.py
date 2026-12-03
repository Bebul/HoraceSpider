"""Replay natural keyboard routes through the original lair with SkoolKit 10.0."""
from hashlib import sha256
import json

from skoolkit.simulator import Simulator
from skoolkit.simutils import from_snapshot, PC, T
from skoolkit.snapshot import Snapshot

from hills import Keyboard, ROOT, SNAPSHOT


KEYS = {'.': 0, 'u': 1, 'd': 2, 'r': 4, 'l': 8, 's': 16}
ROUTES = {
    # Open web holes, knock down three spiders, and let the reward finish.
    'completion': (
        '..u.......r...u...r...u.......l.ssssldll.lr..sssssssssssssrdud.u.......l.sssssssssssssuu'
        'dld...r.sssssssssssssuruudldlu...l...u...l.sssssssssssssullu..u.r......u...l.sssssssssss'
        'ssldrdl.r.....d.......l...d...r.......d...rl............u.......l.sssssssssslrrl.ulr....'
        '..u...r.................sssssssssssssrlllrdrrl........................d...l.ssssrur.ru.u'
        '.......r...u...r.......u...r.......d...r.sssssssssssssudl'
    ),
    # Lose one serum on the first floor, then complete the same wave after the respawn.
    'recovery': (
        '..u...r..............l......u...l...u...l.sssssssssssssuulrldrluruu.u...r.sssssssssssssl'
        'r.l.u...l.sssssssssssssu.udu.sssssssssssssurdldurr.....u...r.....l.u...r...u.......r.l.d'
        '.......l.ssssssssssssslrdd.r....u...l.sssssssssssssrrud.l.ud.r........u.......l.ssssssss'
        'ssssslrdr..ddl....sssssssssssssrrdr'
    ),
}


class LairKeyboard(Keyboard):
    def read_port(self, registers, port):
        value = super().read_port(registers, port)
        if self.keys & KEYS['s'] and not (port >> 8) & 128:
            value &= ~4  # M on the Spectrum keyboard
        return value


def opening():
    """Use only the already recorded key inputs to arrive at the first lair frame."""
    hills = json.loads((ROOT / 'test/hills.json').read_text(encoding='utf-8'))
    chasm = json.loads((ROOT / 'test/chasm.json').read_text(encoding='utf-8'))
    for frame in hills['crossing']['frames'][:-1] + chasm['crossing']['frames']:
        yield frame['pc'], frame['keys']


def capture(name, route):
    sim = from_snapshot(Simulator, Snapshot.get(SNAPSHOT), config={'fast_djnz': True, 'fast_ldir': True})
    mem, reg = sim.memory, sim.registers
    keyboard = LairKeyboard()
    sim.set_tracer(keyboard)
    prefix = iter(opening())
    boundary, keyboard.keys = next(prefix)
    inputs = iter(KEYS[key] for key in route)
    frames, sounds, messages, seeds = [], [], [], []
    start = sound_return = None
    word = lambda p: mem[p] + 256 * mem[p + 1]

    def screen_hash():
        return sha256(bytes(mem[0x4000:0x5b00])).hexdigest()

    for _ in range(120_000_000):
        pc = reg[PC]
        if start is None:
            if pc == boundary:
                try:
                    boundary, keyboard.keys = next(prefix)
                except StopIteration:
                    start = reg[T]
                    keyboard.keys = next(inputs)
        else:
            if pc == 0x6d48 and mem[0x5ed7] == 63:
                seeds.append(reg[0])
            if pc == sound_return:
                sound_return = None
            if pc in (0x03b5, 0x6df1) and sound_return is None:
                if pc == 0x03b5:
                    tone = f'rom-{reg[4]*256+reg[5]:04x}-{reg[6]*256+reg[7]:04x}'
                else:
                    tone = {0: 'step', 3: 'impact', 4: 'stamp'}[reg[2]]
                sounds.append(tone)
                sound_return = word(reg[12])
            if pc == 0x6e77:
                messages.append(dict(id=mem[0x68e9], serum=mem[0x6902], screen=screen_hash()))
            if pc in (0x64bf, 0x6075):
                frames.append(dict(
                    pc=pc, keys=keyboard.keys, pos=word(0x6908), sprite=word(0x690a),
                    hit=mem[0x6901], serum=mem[0x6902], score=int(bytes(mem[0x68bb:0x68c0])),
                    screen=screen_hash(), actors=bytes(mem[0x690f:0x696f]).hex(),
                    stamp=mem[0x68f8], streak=mem[0x68fc], standing=mem[0x68f7],
                    direction=mem[0x6907], remaining=mem[0x68ea], effect=mem[0x696f],
                    wave=mem[0x6900], difficulty=mem[0x5ed9], trapTime=mem[0x68f0],
                    threadLength=mem[0x5ed4], targetWaves=mem[0x68ff],
                    audio=sounds[:], messages=messages[:], cycles=reg[T]-start,
                ))
                if pc == 0x6075:
                    break
                start = reg[T]
                sounds.clear()
                messages.clear()
                keyboard.keys = next(inputs, 0)
        sim.opcodes[mem[pc]]()
    else:
        raise RuntimeError(f'{name}: timeout at ${reg[PC]:04X}')
    last = frames[-1]
    print(name, len(frames), f'${last["pc"]:04X}', last['score'], last['serum'], flush=True)
    return dict(seeds=seeds, frames=frames)


if __name__ == '__main__':
    traces = {name: capture(name, route) for name, route in ROUTES.items()}
    completion = traces['completion']['frames']
    recovery = traces['recovery']['frames']
    assert completion[-1]['pc'] == 0x6075 and completion[-1]['serum'] == 6
    assert completion[-1]['score'] == 1000 and completion[-1]['wave'] == 1
    assert any(msg['id'] == 3 for f in completion for msg in f['messages'])
    assert recovery[-1]['pc'] == 0x6075 and recovery[-1]['serum'] == 5
    assert recovery[-1]['score'] == 1000 and recovery[-1]['wave'] == 1
    assert any(msg['id'] == 2 for f in recovery for msg in f['messages'])
    assert any(msg['id'] == 3 for f in recovery for msg in f['messages'])
    with (ROOT / 'test/lair.json').open('w', encoding='utf-8') as output:
        output.write('{\n')
        for i, (name, trace) in enumerate(traces.items()):
            if i:
                output.write(',\n')
            output.write(f'  "{name}": {{"seeds": {json.dumps(trace["seeds"])}, "frames": [\n')
            output.write(',\n'.join('    ' + json.dumps(frame, separators=(',', ':')) for frame in trace['frames']))
            output.write('\n  ]}')
        output.write('\n}\n')
