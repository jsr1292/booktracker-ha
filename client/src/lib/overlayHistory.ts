interface Entry { onBack: () => void }
const stack: Entry[] = [];
let pendingBack = 0;

function onPop(e: PopStateEvent) {
  const depth = Number(e.state?.overlay ?? 0);
  // Forward, or an entry from before a reload: that screen is gone, so step over it.
  if (depth > stack.length) { history.back(); return; }
  // Taken off the stack first: a screen that refuses to close registers itself again.
  for (const entry of stack.splice(depth).reverse()) entry.onBack();
}

window.addEventListener('popstate', onPop);
// A reload keeps the history entry but not the screen it stood for.
if (history.state?.overlay) history.replaceState({ ...history.state, overlay: 0 }, '');

/** Registers an open screen with the browser history. Returns a release for closing it any other way. */
export function pushOverlay(onBack: () => void): () => void {
  const entry: Entry = { onBack };
  stack.push(entry);
  const state = { ...history.state, overlay: stack.length };
  if (pendingBack > 0) { pendingBack--; history.replaceState(state, ''); } else history.pushState(state, '');
  return () => {
    const i = stack.indexOf(entry);
    if (i < 0) return; // already closed by Back
    stack.splice(i, 1);
    if (pendingBack++ === 0) setTimeout(() => { const n = pendingBack; pendingBack = 0; if (n) history.go(-n); }, 0);
  };
}
