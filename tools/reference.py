"""Capture ULA references with SkoolKit 10.0. All keys are released after the title."""
from pathlib import Path
from skoolkit.simulator import Simulator
from skoolkit.simutils import from_snapshot, PC
from skoolkit.snapshot import Snapshot

ROOT = Path(__file__).resolve().parents[1]
class Keyboard:
    def read_port(self, registers, port):
        return 0xFE if registers[PC] == 0x6FD6 else 0xFF

def capture():
    screens = {}
    samples = {'hory': [], 'propast': []}
    for name, entry, boundary, frames in [
        ('hory', 0x6023, 0x6075, 6),
        ('propast', 0x6026, 0x6398, 8),
        ('doupe', 0x6029, 0x64BF, 10),
    ]:
        machine = from_snapshot(Simulator, Snapshot.get(str(ROOT / 'ZX/HSPIDER.Z80')))
        machine.set_tracer(Keyboard())
        mem, regs = machine.memory, machine.registers
        for _ in range(3_000_000):
            pc = regs[PC]
            if pc == 0x6023 and entry != pc:
                # The dispatcher normally reaches this CALL after the previous scene.
                regs[PC] = pc = entry
            if name in samples and len(samples[name]) < 4:
                # The actual bytes immediately before the generator returns.
                if name == 'hory' and pc == 0x6364:
                    samples[name].append(bytes(mem[0x5FB2:0x5FBA]))
                if name == 'propast' and pc == 0x73A5:
                    samples[name].append(bytes(mem[0x5FD1:0x5FE1]))
            if pc == boundary:
                frames -= 1
                if frames == 0:
                    screens[name] = bytes(mem[0x4000:0x5B00])
                    print(name, hex(pc), 'position', bytes(mem[0x6908:0x690a]).hex(),
                          'actors', list(mem[0x690f:0x696f:12]), 'serum', mem[0x6902])
                    break
            machine.opcodes[mem[pc]]()
        else:
            raise RuntimeError(f'{name}: PC=${regs[PC]:04X}')
    return screens, samples

if __name__ == '__main__':
    screens, _ = capture()
    folder = ROOT / 'analysis' / 'screens'
    folder.mkdir(exist_ok=True, parents=True)
    for name, screen in screens.items():
        (folder / (name + '.scr')).write_bytes(screen)
