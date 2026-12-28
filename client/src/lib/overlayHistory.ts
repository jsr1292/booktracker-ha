interface Entry { onBack: () => void }
const stack: Entry[] = [];
let pendingBack = 0;
let listening = false;

function onPop(e: PopStateEvent) {
  const depth = Number(e.state?.overlay ?? 0);
  // Taken off the stack first: a screen that refuses to close registers itself again.
  for (const entry of stack.splice(depth).reverse()) entry.onBack();
}

/** Registers an open screen with the browser history. Returns a release for closing it any other way. */
export function pushOverlay(onBack: () => void): () => void {
  if (!listening) { window.addEventListener('popstate', onPop); listening = true; }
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
