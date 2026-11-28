/** The flag the hydration entry sets once every instance has adopted its server nodes; page
 * scripts that append into the hydrated tree wait for it (`preview.ts`). */
declare global {
  // eslint-disable-next-line @typescript-eslint/consistent-type-definitions -- declaration merging needs the interface form
  interface Window {
    gildrbHydrated?: true;
  }
}

function hydrationComplete(): boolean {
  return window.gildrbHydrated === true;
}

/** Runs `run` once the page's hydration adoption has completed (at once if it already has). */
export function onHydrationComplete(run: () => void): void {
  if (hydrationComplete()) {
    run();
    return;
  }
  window.addEventListener("gildrb:hydrated", () => run(), { once: true });
}

/** Marks the page's hydration adoption as complete and tells the page scripts. */
export function signalHydrationComplete(): void {
  window.gildrbHydrated = true;
  window.dispatchEvent(new CustomEvent("gildrb:hydrated"));
}
