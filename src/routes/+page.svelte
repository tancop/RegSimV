<script lang="ts">
  import { assemble } from "#lib/assemble";
  import Button from "#lib/Button.svelte";
  import CpuDiagram, { type Registers } from "#lib/diagram/CpuDiagram.svelte";
  import { BUILTIN_OPCODES, createOpcodeTable } from "#lib/opcodes.ts";
  import { MEMORY_SIZE, Simulator } from "#lib/simulator";
  import { SvelteMap } from "svelte/reactivity";
  import ErrorText from "../ErrorText.svelte";
  import { onMount } from "svelte";
  import { range } from "#lib/range.ts";
  import CodeInput from "#lib/CodeInput.svelte";
  import { validateSavedProgram, type SavedProgram } from "#lib/import/savedProgram.ts";

  const OPCODES = createOpcodeTable(BUILTIN_OPCODES);

  const DEMO = ["load [1024]", "add 5", "add 7", "store [1024]", "halt"];

  const CURRENT_PROGRAM_KEY = "currentProgram";

  let loadedSource,
    loadedMemory,
    loadedStart = undefined;

  if ("localStorage" in globalThis) {
    const saved = JSON.parse(localStorage.getItem(CURRENT_PROGRAM_KEY) ?? "{}");
    if (validateSavedProgram(saved)) {
      loadedSource = saved.source;
      loadedMemory = new SvelteMap<number, number>(saved.memory);
      loadedStart = saved.dataMemoryStart;
    }
  }

  let running = $state(false);
  let sim = $state(new Simulator());
  let source = $state(loadedSource ?? DEMO);
  let runtimeError = $state("");
  let memory = $state(loadedMemory ?? new SvelteMap<number, number>([[0, 0]]));
  let dataMemoryStart = $state(loadedStart ?? 1024);
  let tick = $state(0);

  let [program, assembleErrors] = $derived.by(() => {
    const result = assemble(source, OPCODES, {});
    if ("code" in result) {
      return [result.code, undefined];
    } else {
      return [undefined, result.errors];
    }
  });

  $effect(() => {
    if (!program) return;

    localStorage.setItem(
      CURRENT_PROGRAM_KEY,
      JSON.stringify({
        source,
        memory: Array.from(memory.entries()),
        dataMemoryStart,
        customInstructions: [],
      } satisfies SavedProgram),
    );
  });

  function refresh() {
    tick++;
  }

  function load() {
    if (!program) return;
    sim.reset();
    sim.dataMemoryStart = dataMemoryStart;
    sim.loadProgram(OPCODES, program);

    for (const [k, v] of memory.entries()) {
      sim.memory[dataMemoryStart + k] = v;
      sim.markInitialized(dataMemoryStart + k);
    }
  }

  function step() {
    if (!program) return;
    runtimeError = "";

    if (!running) {
      try {
        load();
        running = true;
      } catch (e) {
        runtimeError = e instanceof Error ? e.message : String(e);
        return;
      }
    }

    try {
      sim.step();
    } catch (e) {
      runtimeError = e instanceof Error ? e.message : String(e);
    }

    refresh();
  }

  function uStep() {
    if (!program) return;
    runtimeError = "";

    if (!running) {
      try {
        load();
        running = true;
      } catch (e) {
        runtimeError = e instanceof Error ? e.message : String(e);
        return;
      }
    }

    try {
      sim.uStep();
    } catch (e) {
      runtimeError = e instanceof Error ? e.message : String(e);
    }

    refresh();
  }

  function uBack() {
    if (!program || !running) return;
    runtimeError = "";

    try {
      sim.uBack();
    } catch (e) {
      runtimeError = e instanceof Error ? e.message : String(e);
    }

    refresh();
  }

  function back() {
    if (!program || !running) return;
    runtimeError = "";

    try {
      sim.back();
    } catch (e) {
      runtimeError = e instanceof Error ? e.message : String(e);
    }

    refresh();
  }

  function run() {
    if (!program) return;
    runtimeError = "";

    try {
      load();
      running = true;
    } catch (e) {
      runtimeError = e instanceof Error ? e.message : String(e);
      return;
    }

    try {
      sim.run(1_000_000);
    } catch (e) {
      runtimeError = e instanceof Error ? e.message : String(e);
    }

    refresh();
  }

  function reset() {
    runtimeError = "";
    sim.reset();
    running = false;
    refresh();
  }

  let registers = $derived.by<Registers>(() => {
    void tick;
    return {
      pc: sim.pc,
      acc: sim.acc,
      mar: sim.mar,
      mbr: sim.mbr,
      ir: sim.ir,
      sr: sim.srValue(),
      instruction: sim.decodedInstruction,
      uop: sim.uopNames[sim.uopIndex] ?? "[none]",
      ef: sim.ef,
      zf: sim.zf,
      nf: sim.nf,
      of: sim.of,
      cf: sim.cf,
    };
  });

  let memoryView = $derived.by(() => {
    void tick;
    return range(MEMORY_SIZE - dataMemoryStart).map((idx) => {
      if (running) {
        return {
          idx,
          value: sim.memory[dataMemoryStart + idx],
          initialized: sim.isInitialized(dataMemoryStart + idx),
        };
      }
      const value = memory.get(idx);
      return { idx, value, initialized: value !== undefined };
    });
  });
</script>

<main class="mx-auto grid main-grid p-5 size-full overflow-y-auto bg-neutral-100 gap-2">
  <CodeInput
    initialCode={source}
    bind:source
    errorLines={assembleErrors?.map((e) => e.lineNum) ?? []}
    lineCount={dataMemoryStart}
  />
  <div class="w-full flex flex-col gap-2">
    <CpuDiagram {registers} opcodes={OPCODES} />
    <div class="flex gap-3 items-start">
      <Button onclick={back} text="Back" shadowColor="var(--color-orange-700)" />
      <Button onclick={uBack} text="Back 1" shadowColor="var(--color-orange-500)" />
      <Button onclick={uStep} text="Micro" shadowColor="var(--color-blue-500)" />
      <Button onclick={step} text="Step" shadowColor="var(--color-blue-700)" />
      <Button onclick={run} text="Run" shadowColor="var(--color-green-500)" />
      <Button onclick={reset} text="Reset" shadowColor="var(--color-red-500)" />
    </div>
  </div>
  <div class="flex flex-col size-full overflow-hidden">
    {#if assembleErrors}
      {#each assembleErrors as error}
        <ErrorText error={error.message} />
      {/each}
    {:else if runtimeError}
      <ErrorText error={runtimeError} />
    {/if}
    <div class="h-full"></div>
    <h1 class="font-bold text-xl">RegSimV</h1>
    <p class="text-sm">2026 Teodor Potančok</p>
    <a href="https://github.com/tancop/RegSimV" class="text-sky-500 underline">GitHub</a>
  </div>
  <div class="w-full h-full flex min-h-0 overflow-y-scroll bg-white">
    <div class="h-full min-w-15">
      {#each range(Math.ceil((MEMORY_SIZE - dataMemoryStart) / 8)) as idx}
        <p class="h-6 text-md/6 text-gray-600 font-mono text-start">
          {dataMemoryStart + idx * 8}
        </p>
      {/each}
    </div>
    <div class="size-full grid grid-cols-8">
      {#each memoryView as { idx, value, initialized }}
        <input
          class="h-6 focus:outline-none"
          placeholder="-"
          value={initialized ? String(value) : undefined}
          onchange={(e) => {
            let value = e.currentTarget.value;
            if (value === undefined || value.trim() === "") {
              memory.delete(idx);
              return;
            }
            memory.set(idx, parseInt(e.currentTarget.value));
          }}
        />
      {/each}
    </div>
  </div>
</main>

<style>
  .main-grid {
    grid-template-columns: 1fr 4fr;
    grid-template-rows: 2fr 1fr;
  }
</style>
