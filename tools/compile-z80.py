"""Compile an address-annotated SkoolKit listing to JavaScript CPU instructions.

Data directives are ignored. Load code and data into the CPU's memory separately.
The compiled addresses must contain the same instructions throughout execution.
Only canonical encodings are supported. The CPU host handles interrupts and HALT idle cycles.
"""

from argparse import ArgumentParser
from dataclasses import dataclass, replace
from itertools import groupby
from pathlib import Path
import re


LINE = re.compile(r"^\s*[a-z*]?(\$[0-9a-f]{1,4}|\d{1,5})\s+([A-Z]+)\b(.*)$", re.I)
INDEXED = re.compile(r"\((IX|IY)([+-].+)?\)")
BYTE = frozenset(("A", "B", "C", "D", "E", "H", "L"))
HALVES = frozenset(("IXH", "IXL", "IYH", "IYL"))
PAIR = frozenset(("BC", "DE", "HL", "SP", "IX", "IY"))
INDEX = frozenset(("IX", "IY"))
ROTATES = frozenset(("RLC", "RRC", "RL", "RR", "SLA", "SRA", "SLL", "SRL"))
BLOCK = frozenset(("LDI", "LDD", "LDIR", "LDDR", "CPI", "CPD", "CPIR", "CPDR",
                   "INI", "IND", "INIR", "INDR", "OUTI", "OUTD", "OTIR", "OTDR"))
DATA = frozenset(("DEFB", "DEFM", "DEFS", "DEFW"))
CONDITION = {
    "NZ": "!(z.f & 0x40)", "Z": "z.f & 0x40", "NC": "!(z.f & 1)", "C": "z.f & 1",
    "PO": "!(z.f & 4)", "PE": "z.f & 4", "P": "!(z.f & 0x80)", "M": "z.f & 0x80",
}


def number(text, minimum=0, maximum=0xffff):
    if not re.fullmatch(r"[+-]?(?:\$[0-9A-F]+|[0-9]+|0X[0-9A-F]+)", text, re.I):
        raise ValueError(f"expected an integer, got {text!r}")
    value = int(text.replace("$", "0x"), 16 if "$" in text or "0x" in text.lower() else 10)
    if not minimum <= value <= maximum:
        raise ValueError(f"integer {text!r} must be in [{minimum}, {maximum}]")
    return value


def reg(name):
    return f"z.{name.lower()}"


@dataclass(frozen=True)
class Operand:
    read: str
    memory: str | None = None
    indexed: bool = False
    immediate: bool = False

    def write(self, value):
        if self.memory:
            return f"z.write8({self.memory}, {value});"
        if not self.immediate:
            return f"{self.read} = {value};"
        raise ValueError("cannot write to an immediate operand")


def operand(text):
    if text in BYTE or text in HALVES:
        return Operand(reg(text), indexed=text in HALVES)
    if text == "(HL)":
        return Operand("z.read8(z.hl)", "z.hl")
    if (match := INDEXED.fullmatch(text)):
        register, offset = match.groups()
        displacement = number(offset or '0', -128, 127)
        address = f"(({reg(register)} {displacement:+d}) & 0xffff)"
        return Operand(f"z.read8({address})", address, indexed=True)
    return Operand(str(number(text, -128, 255) & 255), immediate=True)


@dataclass(frozen=True)
class Instruction:
    size: int
    cycles: int
    code: str = ""
    refresh: int = 1
    changes_pc: bool = False


def load(dst, src):
    if (dst, src) in (("I", "A"), ("R", "A")):
        return Instruction(2, 9, f"{reg(dst)} = z.a;", 2)
    if (dst, src) in (("A", "I"), ("A", "R")):
        return Instruction(2, 9, f"z.a = z.loadAR({reg(src)});", 2)
    if dst == "SP" and src in ("HL", "IX", "IY"):
        prefix = int(src in INDEX)
        return Instruction(1 + prefix, 6 + 4 * prefix, f"z.sp = {reg(src)};", 1 + prefix)
    if dst in PAIR or src in PAIR:
        pair = dst if dst in PAIR else src
        pair_in_dst = dst == pair
        addr = src if pair_in_dst else dst
        if addr.startswith("(") and addr.endswith(")"):
            absolute = number(addr[1:-1])
            prefix = int(pair != "HL")
            code = (f"{reg(pair)} = z.read16({absolute});" if pair_in_dst
                    else f"z.write16({absolute}, {reg(pair)});")
            return Instruction(3 + prefix, 16 + 4 * prefix, code, 1 + prefix)
        if pair_in_dst:
            absolute = number(src, -32768) & 0xffff
            prefix = int(pair in INDEX)
            return Instruction(3 + prefix, 10 + 4 * prefix, f"{reg(pair)} = {absolute};", 1 + prefix)
        raise ValueError("unsupported 16-bit load operands")

    if (dst == "A" and src.startswith("(") and src != "(HL)" and not INDEXED.fullmatch(src)
            or src == "A" and dst.startswith("(") and dst != "(HL)" and not INDEXED.fullmatch(dst)):
        addr = (src if dst == "A" else dst)[1:-1]
        indirect = addr in ("BC", "DE")
        address = reg(addr) if indirect else str(number(addr))
        code = f"z.a = z.read8({address});" if dst == "A" else f"z.write8({address}, z.a);"
        return Instruction(1 if indirect else 3, 7 if indirect else 13, code)

    left, right = operand(dst), operand(src)
    if left.memory and right.memory:
        raise ValueError("two memory operands cannot be loaded directly")
    if left.memory or right.memory:
        access = left if left.memory else right
        if dst in HALVES or src in HALVES:
            raise ValueError("indexed memory loads use the ordinary H and L registers")
        if access.indexed:
            return Instruction(3 + right.immediate, 19, left.write(right.read), 2)
        return Instruction(1 + right.immediate, 10 if right.immediate else 7, left.write(right.read))
    prefix = int(left.indexed or right.indexed)
    if prefix and (dst in ("H", "L") or src in ("H", "L") or
                   left.indexed and right.indexed and dst[:2] != src[:2]):
        raise ValueError("incompatible index halves and registers")
    return Instruction(1 + prefix + right.immediate, 4 + 4 * prefix + 3 * right.immediate,
                       left.write(right.read), 1 + prefix)


def arithmetic(op, args):
    if len(args) == 2 and args[0] in PAIR:
        left, right = args
        if op == "ADD" and left in ("HL", "IX", "IY") and right in ("BC", "DE", left, "SP"):
            prefix = int(left in INDEX)
            return Instruction(1 + prefix, 11 + 4 * prefix,
                               f"{reg(left)} = z.add16({reg(left)}, {reg(right)});", 1 + prefix)
        if op in ("ADC", "SBC") and left == "HL" and right in ("BC", "DE", "HL", "SP"):
            return Instruction(2, 15, f"z.hl = z.{op.lower()}16(z.hl, {reg(right)});", 2)
        raise ValueError("unsupported 16-bit arithmetic operands")

    if len(args) != 1 and (len(args) != 2 or args[0] != "A"):
        raise ValueError("expected an 8-bit accumulator operation")
    right = operand(args[-1])
    method = {"ADC": "add", "SBC": "sub"}.get(op, op.lower())
    carry = ", z.f & 1" if op in ("ADC", "SBC") else ""
    update = "" if op == "CP" else "z.a = "
    code = f"{update}z.{method}8(z.a, {right.read}{carry});"
    if right.memory:
        return Instruction(3, 19, code, 2) if right.indexed else Instruction(1, 7, code)
    return Instruction(1 + right.immediate + right.indexed,
                       4 + 3 * right.immediate + 4 * right.indexed, code, 1 + right.indexed)


def increment(op, target):
    if target in PAIR:
        prefix = int(target in INDEX)
        delta = "+ 1" if op == "INC" else "- 1"
        return Instruction(1 + prefix, 6 + 4 * prefix,
                           f"{reg(target)} = ({reg(target)} {delta}) & 0xffff;", 1 + prefix)
    dest = operand(target)
    code = dest.write(f"z.{op.lower()}8({dest.read})")
    if dest.memory:
        return Instruction(3, 23, code, 2) if dest.indexed else Instruction(1, 11, code)
    return Instruction(1 + dest.indexed, 4 + 4 * dest.indexed, code, 1 + dest.indexed)


def bit_or_rotate(op, args):
    if op in ROTATES:
        if len(args) not in (1, 2):
            raise ValueError("expected a rotate operand and optional destination register")
        target = operand(args[0])
        value = f'z.rotate("{op}", {target.read})'
        result_register = args[1] if len(args) == 2 else None
    else:
        if len(args) not in (2, 3):
            raise ValueError("expected bit number and operand")
        bit = number(args[0], 0, 7)
        target = operand(args[1])
        result_register = args[2] if len(args) == 3 else None
        value = f"{target.read} | {1 << bit}" if op == "SET" else f"{target.read} & {255 ^ (1 << bit)}"
    if target.immediate or target.indexed and not target.memory:
        raise ValueError("unsupported CB operand")
    if op == "BIT":
        if result_register:
            raise ValueError("BIT does not write a register")
        address = f", {target.memory}" if target.indexed else ""
        code = f"z.bit({bit}, {target.read}{address});"
    else:
        if result_register:
            if not target.indexed or result_register not in BYTE:
                raise ValueError("CB result register requires indexed memory")
            value = f"({reg(result_register)} = {value})"
        code = target.write(value)
    if target.indexed:
        return Instruction(4, 20 if op == "BIT" else 23, code, 2)
    cycles = (12 if op == "BIT" else 15) if target.memory else 8
    return Instruction(2, cycles, code, 2)


def branch(op, args, address):
    if op in ("RET", "RETI", "RETN"):
        if not args:
            if op == "RET":
                return Instruction(1, 10, "pc = z.pop();")
            return Instruction(2, 14, "z.iff1 = z.iff2; pc = z.pop();", 2)
        if op != "RET" or len(args) != 1:
            raise ValueError("invalid return operands")
        return Instruction(1, 5, f"if ({CONDITION[args[0]]}) {{ pc = z.pop(); z.t += 6; }}")
    if op == "JP" and len(args) == 1 and args[0] in ("(HL)", "(IX)", "(IY)"):
        pair = args[0][1:-1]
        prefix = int(pair in INDEX)
        return Instruction(1 + prefix, 4 + 4 * prefix, f"pc = {reg(pair)};", 1 + prefix)
    if len(args) not in (1, 2) or (op in ("DJNZ", "RST") and len(args) != 1):
        raise ValueError("invalid branch operands")
    target = number(args[-1])
    condition = args[0] if len(args) == 2 else None
    if op in ("JR", "DJNZ"):
        offset = ((target - address - 2 + 0x8000) & 0xffff) - 0x8000
        if not -128 <= offset <= 127:
            raise ValueError("relative target is outside signed byte range")
        if op == "DJNZ":
            return Instruction(2, 8, f"z.b = (z.b - 1) & 255; if (z.b) {{ pc = {target}; z.t += 5; }}")
        if condition is None:
            return Instruction(2, 12, f"pc = {target};")
        if condition not in ("NZ", "Z", "NC", "C"):
            raise ValueError("JR expects NZ, Z, NC, or C")
        return Instruction(2, 7, f"if ({CONDITION[condition]}) {{ pc = {target}; z.t += 5; }}")
    if op == "RST":
        if target & ~0x38:
            raise ValueError("RST target must be an eight-byte vector from 0 to 56")
        return Instruction(1, 11, f"z.push(pc); pc = {target};")
    if op == "CALL":
        action = f"z.push(pc); pc = {target};"
        if condition is None:
            return Instruction(3, 17, action)
        return Instruction(3, 10, f"if ({CONDITION[condition]}) {{ {action} z.t += 7; }}")
    return Instruction(3, 10, f"pc = {target};" if condition is None else
                       f"if ({CONDITION[condition]}) pc = {target};")


def port_io(op, args):
    if op == "IN" and len(args) == 1 and args[0] == "(C)":
        return Instruction(2, 12, "z.inFlags(z.readPort(z.bc));", 2)
    if len(args) != 2:
        raise ValueError("expected port and register")
    port, value = args if op == "OUT" else args[::-1]
    if port == "(C)":
        if op == "IN" and value in BYTE:
            code = f"{reg(value)} = z.inFlags(z.readPort(z.bc));"
        elif op == "OUT" and (value in BYTE or value == "0"):
            code = f"z.writePort(z.bc, {reg(value) if value != '0' else '0'});"
        else:
            raise ValueError("invalid register for port (C)")
        return Instruction(2, 12, code, 2)
    if value != "A" or not (port.startswith("(") and port.endswith(")")):
        raise ValueError("immediate port instructions use accumulator A")
    address = f"(z.a << 8) | {number(port[1:-1], 0, 255)}"
    code = f"z.a = z.readPort({address});" if op == "IN" else f"z.writePort({address}, z.a);"
    return Instruction(2, 11, code)


def translate(op, args, address):
    if op == "LD":
        return load(*args)
    if op in ("ADD", "ADC", "SUB", "SBC", "AND", "OR", "XOR", "CP"):
        return arithmetic(op, args)
    if op in ("INC", "DEC"):
        return increment(op, *args)
    if op in ROTATES or op in ("BIT", "RES", "SET"):
        return bit_or_rotate(op, args)
    if op in ("JP", "JR", "DJNZ", "CALL", "RET", "RETN", "RETI", "RST"):
        return replace(branch(op, args, address), changes_pc=True)
    if op in ("IN", "OUT"):
        return port_io(op, args)
    if op in ("POP", "PUSH") and len(args) == 1 and args[0] in (PAIR | {"AF"}) - {"SP"}:
        pair = args[0]
        prefix = int(pair in INDEX)
        code = f"z.push({reg(pair)});" if op == "PUSH" else f"{reg(pair)} = z.pop();"
        return Instruction(1 + prefix, (11 if op == "PUSH" else 10) + 4 * prefix, code, 1 + prefix)
    if op == "EX":
        if args == ["AF", "AF'"]:
            return Instruction(1, 4, "z.exAF();")
        if args == ["DE", "HL"]:
            return Instruction(1, 4, "const word = z.de; z.de = z.hl; z.hl = word;")
        if len(args) == 2 and args[0] == "(SP)" and args[1] in ("HL", "IX", "IY"):
            pair = args[1]
            prefix = int(pair in INDEX)
            code = f"const word = z.read16(z.sp); z.write16(z.sp, {reg(pair)}); {reg(pair)} = word;"
            return Instruction(1 + prefix, 19 + 4 * prefix, code, 1 + prefix)
    if op == "IM" and len(args) == 1:
        return Instruction(2, 8, f"z.im = {number(args[0], 0, 2)};", 2)
    if not args:
        if op in BLOCK:
            if op.endswith("R"):
                code = f'if (z.block("{op}")) {{ pc = z.pc; z.t += 5; }}'
                return Instruction(2, 16, code, 2, changes_pc=True)
            return Instruction(2, 16, f'z.block("{op}");', 2)
        if op in ("RLCA", "RRCA", "RLA", "RRA"):
            return Instruction(1, 4, f'z.a = z.rotate("{op}", z.a);')
        if op in ("DAA", "CPL", "SCF", "CCF", "EXX"):
            return Instruction(1, 4, f"z.{op.lower()}();")
        if op in ("RLD", "RRD"):
            return Instruction(2, 18, f"z.{op.lower()}();", 2)
        if op == "NEG":
            return Instruction(2, 8, "z.a = z.neg();", 2)
        if op in ("DI", "EI"):
            value = 'true' if op == "EI" else 'false'
            return Instruction(1, 4, f"z.iff1 = z.iff2 = {value};")
        if op == "HALT":
            return Instruction(1, 4, "z.halted = true;")
        if op == "NOP":
            return Instruction(1, 4)
    raise ValueError("unsupported instruction or operands")


def instructions(source, start, end):
    previous_end = 0
    for line_number, line in enumerate(source.splitlines(), 1):
        if line.lstrip().startswith('@bytes='):
            raise ValueError(f"line {line_number}: @bytes overrides are unsupported")
        match = LINE.match(line)
        if not match:
            continue
        raw_address, op, operands = match.groups()
        address = number(raw_address)
        op = op.upper()
        if not start <= address <= end or op in DATA:
            continue
        raw_operands = operands.partition(';')[0].strip()
        args = re.sub(r"\s+", "", raw_operands.upper()).split(',') if raw_operands else []
        try:
            if address < previous_end:
                raise ValueError("overlapping or unsorted instructions")
            instruction = translate(op, args, address)
        except (KeyError, TypeError, ValueError) as err:
            raise ValueError(f"line {line_number} at ${address:04X}: {op} {raw_operands}: {err}") from err
        previous_end = address + instruction.size
        yield address, instruction


def compile_listing(source, start=0, end=0xffff):
    """Return a classic script with runBlocks(z, stop, maxCycles)."""
    lines = [
        "// Generated by compile-z80.py. The input listing's data is loaded separately.",
        "// stop(z) runs before the next instruction. Budgets round up to an instruction boundary.",
        '// Return values are "stop", "budget", "halt", and "missing".',
        "function runBlocks(z, stop, maxCycles = Infinity) {",
        "  const end = z.t + maxCycles;",
        "  for (;;) {",
        "    const page = z80CompiledPages[z.pc >>> 8];",
        '    if (!page) return z80BlockBoundary(z, stop, end) || "missing";',
        "    const status = page(z, stop, end);",
        "    if (status) return status;",
        "  }",
        "}",
        "",
        "function z80BlockBoundary(z, stop, end) {",
        '  if (stop && stop(z)) return "stop";',
        '  if (z.t >= end) return "budget";',
        '  if (z.halted) return "halt";',
        "  return null;",
        "}",
        "",
        "const z80CompiledPages = {",
    ]
    # Keep compiled functions small enough for JIT optimization and fall through
    # to the next case when consecutive instructions have no taken branch.
    for page, page_code in groupby(instructions(source, start, end), key=lambda entry: entry[0] >> 8):
        lines.extend([
            f"  0x{page:02x}(z, stop, end) {{",
            f"    while ((z.pc >>> 8) === 0x{page:02x}) {{",
            "      switch (z.pc) {",
        ])
        entries = list(page_code)
        for index, (address, instruction) in enumerate(entries):
            next_pc = (address + instruction.size) & 0xffff
            falls_through = index + 1 < len(entries) and entries[index + 1][0] == next_pc
            lines.extend([
                f"        case 0x{address:04x}: {{",
                "          const status = z80BlockBoundary(z, stop, end);",
                "          if (status) return status;",
            ])
            if instruction.changes_pc:
                lines.append(f"          let pc = 0x{next_pc:04x};")
            lines.append(f"          z.refresh({instruction.refresh});")
            if instruction.code:
                lines.append(f"          {instruction.code}")
            lines.append(f"          z.t += {instruction.cycles};")
            pc = 'pc' if instruction.changes_pc else f'0x{next_pc:04x}'
            lines.append(f"          z.pc = {pc};")
            if not falls_through:
                lines.append("          break;")
            elif instruction.changes_pc:
                lines.append(f"          if (pc !== 0x{next_pc:04x}) break;")
            lines.append("        }")
        lines.extend([
            '        default: return z80BlockBoundary(z, stop, end) || "missing";',
            "      }",
            "    }",
            "    return null;",
            "  },",
        ])
    lines.extend(["};", ""])
    return '\n'.join(lines)


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("listing", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--start", type=number, default=0, help="first instruction address to include")
    parser.add_argument("--end", type=number, default=0xffff, help="last instruction address to include")
    options = parser.parse_args()
    if options.end < options.start:
        parser.error("--end must be at least --start")
    try:
        output = compile_listing(options.listing.read_text(encoding="utf-8-sig"), options.start, options.end)
        options.output.write_text(output, encoding="utf-8", newline="\n")
    except (OSError, ValueError) as err:
        parser.error(str(err))


if __name__ == "__main__":
    main()
