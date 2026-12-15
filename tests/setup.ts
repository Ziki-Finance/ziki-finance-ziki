// jsdom has no CSS.escape, which React Aria's overlays use when they open; browsers all have it.
if (typeof window !== "undefined" && !globalThis.CSS?.escape) {
  const escape = (value: string) => value.replace(/[^\w-]/g, (character) => `\\${character}`);
  globalThis.CSS = { ...globalThis.CSS, escape } as typeof CSS;
}
