import { assemble } from "#lib/assemble.ts";
import { AddressMode, decodeInstruction, printInstruction } from "#lib/encoding.ts";
import {
  BUILTIN_OPCODES,
  createOpcodeTable,
  type OpcodeDefinition,
  type Operation,
} from "#lib/opcodes.ts";
import { MEMORY_SIZE } from "#lib/simulator.ts";
import type { UOp } from "#lib/uops.ts";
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

const INDEX_TO_UOP = [
  "accToMbr",
  "mbrToAcc",
  "pcToMar",
  "mSub",
  "testNotAcc",
  "mbrToIr",
  "halt",
  "readMem",
  "writeMem",
  "mAdd",
  "incrementPc",
  "testAcc",
  "notAcc",
  "rshiftAcc",
  "decode",
  "mbrToMar",
  "irToMbr",
  "mMul",
  "mDiv",
  "lshiftAcc",
  "mAnd",
  "mOr",
  "mXor",
  "cmp",
  "mbrToPc",
  "incrementAcc",
  "decrementAcc",
  "nop",
  "testEf",
  "testNotEf",
  "lshiftAccOf",
  "rshiftAccOf",
  "srToAcc",
  "clearSr",
  "setZf",
  "setNf",
  "setOf",
  "setEf",
] as UOp[];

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

    let customInstructions = [] as OpcodeDefinition[];
    let originalOpcodes = new Map<number, number>();

    if (customLines.length > 1) {
      // List of indexes where each instruction definition starts
      const instructionStarts = customLines
        .reduce((arr, v, idx) => (v === "XXXXXXXXXX" ? (arr.push(idx + 1), arr) : arr), [1])
        .slice(0, -1);

      for (const idx of instructionStarts) {
        const name = customLines[idx];
        const opcode = parseInt(customLines[idx + 2]);
        const takesArgument = customLines[idx + 3] === "1";

        let uops = [] as UOp[];
        let i = idx + 5;

        while (customLines[i] !== "XXXXXXXXXX") {
          // Original index is 1 based
          uops.push(INDEX_TO_UOP[parseInt(customLines[i]) - 1]);
          i++;
        }

        let operation: Operation;
        switch (customLines[idx + 4]) {
          case "0":
            operation = {
              immediate: uops,
              isZeroArgument: !takesArgument,
            };
            break;
          case "1":
            operation = {
              direct: uops,
            };
            break;
          case "2":
            operation = {
              indirect: uops,
            };
            break;
          default:
            throw new RangeError(
              `Address mode out of range: ${parseInt(customLines[idx + 4])} (expected 0, 1 or 2)`,
            );
        }

        // Add a mapping from original opcode
        originalOpcodes.set(opcode, customInstructions.length);

        customInstructions.push({
          name,
          uops: operation,
        });
      }
    }

    let source = [] as string[];
    let memory = [] as [number, number][];

    const builtinLength = BUILTIN_OPCODES.length;
    const opcodes = createOpcodeTable([...BUILTIN_OPCODES, ...customInstructions]);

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

          if (originalOpcodes.has(ins.opcode)) {
            ins.opcode = originalOpcodes.get(ins.opcode)! + builtinLength;
          }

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
      customInstructions,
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
