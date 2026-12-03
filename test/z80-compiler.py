"""Run the generic compiler checks with `python -B test/z80-compiler.py`."""

from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
from subprocess import run
from sys import executable
from tempfile import TemporaryDirectory
from unittest import TestCase, main


ROOT = Path(__file__).resolve().parents[1]
COMPILER = ROOT / 'tools/compile-z80.py'
RUNTIME = ROOT / 'src/z80.js'
SPEC = spec_from_file_location('z80compiler', COMPILER)
compiler = module_from_spec(SPEC)
SPEC.loader.exec_module(compiler)


class CompilerTest(TestCase):
    def test_bad_instruction_reports_address(self):
        for listing, message in (
            (' $1000 LD A,$100', r'\$1000.*integer'),
            (' $1000 JR $2000', r'\$1000.*relative target'),
            (' $1000 NOOP', r'\$1000.*unsupported instruction'),
            (' $1000 LD A,$01\n $1001 NOP', r'\$1001.*overlapping'),
            ('@bytes=$ED,$63,$00,$10\nc$1000 LD ($1000),HL', r'@bytes overrides'),
        ):
            with self.subTest(listing=listing), self.assertRaisesRegex(ValueError, message):
                compiler.compile_listing(listing)

    def test_execution_can_stop_at_instruction_boundaries(self):
        listing = '''
c$1000 LD SP,$F000
 $1003 LD IX,$1234
 $1007 LD (IX-2),$80
 $100B LD A,(IX-$02)
 $100E BIT 7,(IX-2)
 $1012 JR Z,$1024
 $1014 CALL NZ,$1100
 $1017 LD HL,$1232
 $101A LD DE,$4000
 $101D LD BC,$0002
 $1020 LDIR
 $1022 LD A,R
 $1024 OUT ($FE),A
 $1026 HALT
 $1027 DEFB $42
c4352 LD B,$02
*4354 DJNZ $1102
 4356 RLC (IX-$02),C
 4360 RET
'''
        checks = '''
const assert = require('node:assert/strict');
const ports = [];
const cpu = new Z80({output: (port, byte, t) => ports.push([cpu.pc, port, byte, t])});
cpu.pc = 0x1000;
cpu.r = 0xfa;
cpu.mem[0x1233] = 0x55;

assert.equal(runBlocks(cpu, null, 41), 'budget');
assert.deepEqual([cpu.pc, cpu.t, cpu.r], [0x100b, 43, 0xff]);

const iterations = [];
const stop = z => {
  if (z.pc === 0x1020) iterations.push(z.t);
  return z.pc === 0x1022;
};
assert.equal(runBlocks(cpu, stop, 1000), 'stop');
assert.deepEqual(iterations, [197, 218]);
assert.deepEqual([cpu.sp, cpu.t, cpu.read16(0x4000)], [0xf000, 234, 0x5501]);

assert.equal(runBlocks(cpu, null, 1000), 'halt');
assert.deepEqual(ports, [[0x1024, 0x94fe, 0x94, 243]]);
assert.deepEqual([cpu.pc, cpu.t, cpu.r, cpu.a], [0x1027, 258, 0x96, 0x94]);
cpu.halted = false;
assert.equal(runBlocks(cpu, null, 1000), 'missing');
'''
        with TemporaryDirectory(dir=ROOT) as temp:
            directory = Path(temp)
            source = directory / 'source.skool'
            output = directory / 'instructions.js'
            source.write_text(listing, encoding='utf-8')
            run([executable, '-B', COMPILER, source, output], check=True)
            program = RUNTIME.read_text(encoding='utf-8') + output.read_text(encoding='utf-8') + checks
            run(['node', '-'], input=program, text=True, check=True)

    def test_large_listing_executes_local_loops_and_cross_page_branches(self):
        listing = []
        for page in range(1, 49):
            entry = page * 256
            next_entry = (page % 48 + 1) * 256
            loop = [
                (0, 'LD C,20'), (2, 'LD B,250'), (4, 'NOP'),
                (5, f'DJNZ ${entry + 4:04X}'), (7, 'DEC C'),
                (8, f'JR NZ,${entry + 2:04X}'), (10, f'JP ${next_entry:04X}'),
            ]
            listing.extend(f' ${entry + offset:04X} {op}' for offset, op in loop)
            listing.extend(f' ${entry + offset:04X} NOP' for offset in range(13, 80))

        checks = '''
const assert = require('node:assert/strict');
for (const stop of [null, z => z.pc === 0xfffe]) {
  const cpu = new Z80();
  cpu.pc = 256;
  assert.equal(runBlocks(cpu, stop, 40_000_000), 'budget');
  assert.deepEqual([cpu.pc, cpu.t, cpu.r], [9476, 40_000_003, 58]);
}
'''
        output = compiler.compile_listing('\n'.join(listing))
        program = RUNTIME.read_text(encoding='utf-8') + output + checks
        run(['node', '-'], input=program, text=True, check=True, timeout=30)


if __name__ == '__main__':
    main()
