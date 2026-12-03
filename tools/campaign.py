"""Capture title, sound, game over and later wave/round transitions with SkoolKit 10."""
from hashlib import sha256
import json
import struct

from skoolkit.csimulator import CSimulator
from hills import ROOT, SNAPSHOT, Snapshot, from_snapshot, PC, T, R


class Ports:
    def __init__(self):
        self.start = False
        self.level = 0
        self.edges = []

    def read_port(self, registers, port):
        if self.start and registers[PC] == 0x6FD6:
            self.start = False
            return 254
        return 255

    def write_port(self, registers, port, value):
        if not (port & 1) and value & 16 != self.level:
            self.level = value & 16
            self.edges.append(registers[T])


def capture(later_rounds=False):
    sim = from_snapshot(CSimulator, Snapshot.get(SNAPSHOT))
    ports = Ports()
    sim.set_tracer(ports)
    m, r = sim.memory, sim.registers
    result = []

    def sample(pc, action=None):
        start = r[T]
        if action == 'start':
            ports.start = True
        elif action == 'endScene':
            m[0x68E7] = 1
        elif action == 'endWave':
            m[0x68EA] = m[0x696F] = 0
        ports.edges.clear()
        sim.run(stop=pc)
        edge_data = b''.join(struct.pack('<I', t - start) for t in ports.edges)
        result.append(dict(pc=pc, action=action, cycles=r[T] - start, refresh=r[R],
            screen=sha256(bytes(m[0x4000:0x5B00])).hexdigest(),
            pulses=len(ports.edges), sound=sha256(edge_data).hexdigest(),
            serum=m[0x6902], wave=m[0x6900], waves=m[0x68FF], spiders=m[0x5FFA],
            hill=m[0x5ED9], length=m[0x5ED4], trap=m[0x68F0], hi=bytes(m[0x68C0:0x68C5]).hex()))

    if later_rounds:
        # Isolate the original dispatcher and wave setup. Only the two documented
        # completion conditions are supplied between samples; all redraws run normally.
        sample(0x6075, 'start')
        for visit in range(1, 7):
            sample(0x6398, 'endScene')
            sample(0x64BF, 'endScene')
            for _ in range(min(visit, 4) - 1):
                sample(0x64BF, 'endWave')
            sample(0x6075, 'endWave')
    else:
        for _ in range(5):
            sample(0x6FD5)
        sample(0x6075, 'start')
        sample(0x604A)  # Keep all keys released until the last serum runs out.
        sample(0x6FD5)
        sample(0x6075, 'start')
    return result


if __name__ == '__main__':
    result = dict(title=capture(), progression=capture(True))
    (ROOT / 'test/campaign.json').write_text(json.dumps(result, indent=1) + '\n')
