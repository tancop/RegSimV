import { assemble } from "#lib/assemble.ts";
import { decodeInstruction, printInstruction } from "#lib/encoding.ts";
import { BUILTIN_OPCODES, createOpcodeTable } from "#lib/opcodes.ts";
import { MEMORY_SIZE } from "#lib/simulator.ts";
import type { SavedProgram } from "./savedProgram";
import type { Serializer } from "./serializer";

function parseInt(s: string, radix: number = 10): number {
  const res = Number.parseInt(s.trim(), radix);
  if (!Number.isInteger(res)) {
    throw new TypeError(`"${s}" is not an integer`);
  }
  return res;
}

function parseBool(s: string): boolean {
  switch (s.trim().toLowerCase()) {
    case "true":
      return true;
    case "false":
      return false;
    default:
      throw new TypeError(`"${s}" is not a boolean`);
  }
}

function* every<T>(count: number, arr: T[]): Generator<T[], void, void> {
  if (arr.length % count != 0) throw new Error(`Array must have length divisible by ${count}`);

  for (let i = 0; i < arr.length; i += count) {
    let res = [];
    for (let j = 0; j < count; j++) {
      res.push(arr[i + j]);
    }
    yield res;
  }
}

// Index of the first line after memory end, always "YYYYYYYYYY"
const ENDING_LINE_IDX = 3 * 2048 + 1;

export const RegsSerializer = {
  import: function (saved: string): SavedProgram {
    const lines = saved
      .trimEnd()
      .split("\n")
      .map((s) => s.trim());
    const dataMemoryStart = parseInt(lines[0]);

    // Lines containing memory values
    const memLines = lines.slice(1, ENDING_LINE_IDX);
    // Lines containing custom instructions
    const customLines = lines.slice(ENDING_LINE_IDX);

    if (dataMemoryStart > MEMORY_SIZE) {
      throw new RangeError(`Data memory cannot start at ${dataMemoryStart}`);
    }

    console.log(customLines);

    if (customLines.length > 1) {
      // List of indexes where each instruction definition starts
      const instructionStarts = customLines
        .reduce((arr, v, idx) => (v === "XXXXXXXXXX" ? (arr.push(idx + 1), arr) : arr), [1])
        .slice(0, -1);

      for (const idx of instructionStarts) {
        console.log(customLines[idx]);
      }
    }

    let source = [] as string[];
    let memory = [] as [number, number][];

    // TODO support loading instructions from file
    const opcodes = createOpcodeTable(BUILTIN_OPCODES);

    let idx = 0;
    let emptyLines = 0;

    for (const [a, b, c] of every(3, memLines)) {
      const code = parseInt(a);
      const isInit = parseBool(b);
      const _isBreakpoint = parseBool(c);

      if (idx < dataMemoryStart) {
        if (isInit) {
          if (emptyLines > 0) {
            for (let i = 0; i < emptyLines; i++) source.push("");
            emptyLines = 0;
          }

          const ins = decodeInstruction(code);
          source.push(printInstruction(ins, opcodes, true));
        } else {
          emptyLines++;
        }
      } else if (isInit) {
        memory.push([idx, code]);
      }

      idx++;
    }

    return {
      source,
      memory,
      dataMemoryStart,
      customInstructions: [],
    };
  },

  export: function (program: SavedProgram): string {
    let result = program.dataMemoryStart.toString() + "\n";

    const opcodes = createOpcodeTable(BUILTIN_OPCODES.concat(program.customInstructions));
    const assembled = assemble(program.source, opcodes, {});

    if ("errors" in assembled) throw new Error("Failed to assemble code for export");

    const codeEnd = Math.min(program.dataMemoryStart, program.source.length);

    // Assemble code
    for (let i = 0; i < codeEnd; i++) {
      const ins = assembled.code[i];

      if (ins === undefined) {
        result += `0\nfalse\nfalse\n`;
      } else {
        result += `${ins}\ntrue\nfalse\n`;
      }
    }

    // Fill empty space after code
    for (let i = codeEnd; i < program.dataMemoryStart; i++) {
      result += `0\nfalse\nfalse\n`;
    }

    const data = new Map<number, number>(program.memory);

    // Fill data memory
    for (let i = program.dataMemoryStart; i < MEMORY_SIZE; i++) {
      if (data.has(i)) {
        result += `${data.get(i)!}\ntrue\nfalse\n`;
      } else {
        result += `0\nfalse\nfalse\n`;
      }
    }

    // Terminator
    result += `YYYYYYYYYY\n`;

    return result;
  },
} satisfies Serializer;
