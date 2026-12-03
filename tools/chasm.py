"""Replay both scenes from the title, sampling the unmodified game's loop boundaries."""
from hashlib import sha256
import json

from skoolkit.simulator import Simulator
from skoolkit.simutils import from_snapshot, PC, T
from skoolkit.snapshot import Snapshot

from hills import Keyboard, ROOT, SNAPSHOT


def capture(retry=False):
    sim = from_snapshot(Simulator, Snapshot.get(SNAPSHOT), config={'fast_djnz': True, 'fast_ldir': True})
    mem, reg = sim.memory, sim.registers
    keys = Keyboard()
    sim.set_tracer(keys)
    frames, seeds, sounds = [], [], []
    hill_tick = 0
    start = sound_return = None
    tried_swing = False
    word = lambda p: mem[p] + 256 * mem[p+1]
    for _ in range(90_000_000):
        pc = reg[PC]
        if pc == 0x6075:
            hill_tick += 1
            keys.keys = 5 if hill_tick in (7, 22, 25) else 0
        if start is not None:
            if pc == 0x6D48 and mem[0x5ED7] == 63:
                seeds.append(reg[0])
            if pc == sound_return:
                sound_return = None
            if pc in (0x03B5, 0x6DF1) and sound_return is None:
                name = 'step' if reg[2] == 0 else 'impact'
                if pc == 0x03B5:
                    name = f'rom-{reg[4]*256+reg[5]:04x}-{reg[6]*256+reg[7]:04x}'
                sounds.append(name)
                sound_return = word(reg[12])
        if pc in (0x6398, 0x64BF, 0x604A):
            frames.append(dict(pc=pc, keys=keys.keys, pos=word(0x6908), sprite=word(0x690A),
                               jump=mem[0x68F8], hit=mem[0x6901], serum=mem[0x6902],
                               score=int(bytes(mem[0x68BB:0x68C0])), audio=sounds[:],
                               screen=sha256(bytes(mem[0x4000:0x5B00])).hexdigest(),
                               actors=bytes(mem[0x690F:0x693F]).hex(), threads=bytes(mem[0x5FC9:0x5FD1]).hex(),
                               grip=mem[0x5FBD], transfer=mem[0x5FBC], caught=mem[0x5FC0],
                               swing=mem[0x5FC6], cycles=reg[T]-start if start is not None else 0))
            start = reg[T]
            sounds.clear()
            if pc == 0x64BF:
                break
            if pc == 0x604A:
                raise RuntimeError('Ran out of serum')
            x = mem[0x6908] & 31
            caught, ride = mem[0x5FC0], mem[0x5FBD]
            target = mem[0x5FC9 + 2*caught]
            approach = target & 128 and 3 <= (target & 31)-x <= 9
            if not caught:
                if retry and len(frames) == 1:
                    keys.keys = 1  # ordinary missed jump on the bank
                else:
                    keys.keys = 4 if x < 6 else int(bool(approach))
            elif retry and mem[0x6902] == 5:
                # Try swinging once out of reach, then let the spider reel Horace in.
                swing = ride == 3 and not mem[0x5FC6] and not approach and not tried_swing
                keys.keys = int(swing)
                tried_swing |= swing
            elif ride and x >= 28 and caught >= 2:
                keys.keys = 2
            else:
                keys.keys = int(bool(ride == 3 and not mem[0x5FC6] and approach))
        sim.opcodes[mem[pc]]()
    else:
        raise RuntimeError(f'Timeout at ${reg[PC]:04X}')
    print('retry' if retry else 'crossing', len(frames), frames[-1], flush=True)
    return dict(seeds=seeds, frames=frames)


if __name__ == '__main__':
    traces = {name: capture(retry) for name, retry in [('crossing', False), ('retry', True)]}
    seeds = traces['crossing']['seeds']
    (ROOT / 'assets/chasm.js').write_text('const chasmSeeds = ' + json.dumps(seeds) + ';\n')
    (ROOT / 'test/chasm.json').write_text(json.dumps(traces, indent=1) + '\n')
