/**
 * Deferred reloads for screens with a wayfinding view (WAYFINDING_SPEC.md
 * §7.8, §8.1). A visitor using the map must not be interrupted by a live
 * update or a scheduled transition: the reload waits until every wayfinding
 * view on the screen is idle again, at most `maxWaitMs`. Emergencies are
 * urgent and reload straight away.
 */

const busySources = new Set();
let pending = null;

export function setBusy(source, busy) {
  if (busy) busySources.add(source);
  else busySources.delete(source);
  if (!busySources.size && pending) {
    const run = pending.run;
    clearTimeout(pending.timer);
    pending = null;
    run();
  }
}

export const isBusy = () => busySources.size > 0;

/**
 * Run `reload` now, or once nothing is busy (and at the latest after
 * maxWaitMs). Urgent reloads never wait.
 */
export function requestReload({
  urgent = false,
  maxWaitMs = 120 * 1000,
  reload = () => window.location.reload(),
} = {}) {
  if (urgent || !isBusy()) {
    if (pending) clearTimeout(pending.timer);
    pending = null;
    reload();
    return;
  }
  if (pending) return;
  pending = {
    run: reload,
    timer: setTimeout(() => {
      pending = null;
      reload();
    }, maxWaitMs),
  };
}

/** For tests. */
export function resetBusy() {
  busySources.clear();
  if (pending) clearTimeout(pending.timer);
  pending = null;
}
