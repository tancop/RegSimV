<script lang="ts">
  import type { MouseEventHandler } from "svelte/elements";
  interface Props {
    onclick: MouseEventHandler<HTMLButtonElement>;
    text: string;
    shadowColor?: string;
  }

  const { onclick, text, shadowColor = "oklch(43.9% 0 0)" }: Props = $props();

  let btn: HTMLButtonElement = $state()!;

  $effect(() => {
    btn.style.setProperty("--my-shadow", `0 1px 4px ${shadowColor}`);
  });
</script>

<button
  bind:this={btn}
  class="px-4 py-1 size-fit shadow-(--my-shadow) rounded-md cursor-pointer bg-white"
  {onclick}>{text}</button
>
