// One writer, one outstanding snapshot. Keep the latest full sheet set instead of stacking stale PNGs.
export function createBoardPublisher({ getSnapshot, send, onPhase, onAcknowledged, debounceMs = 220, maxWaitMs = 650, minIntervalMs = 220 }) {
  let latest = 0, acknowledged = 0, inFlight = false, disposed = false, timer, dirtySince = null;
  let lastStart = 0, retryAt = 0, failures = 0, superseded = false;
  const cancel = () => { clearTimeout(timer); timer = undefined; };
  const later = delay => { cancel(); if (!disposed) timer = setTimeout(flush, Math.max(0, delay)); };
  function plan(immediate = false) {
    if (disposed || superseded || inFlight || latest === acknowledged) return;
    const now = Date.now(), age = now - (dirtySince ?? now);
    later(Math.max(retryAt - now, minIntervalMs - (now - lastStart),
      immediate ? 0 : Math.min(debounceMs, Math.max(0, maxWaitMs-age))));
  }
  async function flush() {
    cancel();
    if (disposed || superseded || inFlight || latest === acknowledged) return;
    const version = latest;
    inFlight = true; dirtySince = null; lastStart = Date.now();
    onPhase('pending');
    try {
      const snapshot = getSnapshot();
      const response = await send(snapshot);
      if (disposed) return;
      if (response?.superseded === true) {
        superseded = true; onPhase('superseded'); return;
      }
      if (response !== true) throw new Error('board-not-acknowledged');
      acknowledged = version; failures=0; retryAt=0;
      if (version === latest) { onPhase('sent'); onAcknowledged(snapshot); }
    } catch {
      if (disposed) return;
      failures++; retryAt = Date.now() + Math.min(12000, 1100 * 2 ** Math.min(failures - 1, 4));
      onPhase('error');
    } finally {
      inFlight = false;
      if (!disposed && latest !== acknowledged) plan(true);
    }
  }
  return {
    change(immediate = false) {
      if (disposed || superseded) return;
      latest++; if(dirtySince === null) dirtySince=Date.now();
      if (!inFlight && !failures) onPhase('queued');
      plan(immediate);
    },
    retry() { if (disposed || superseded || latest === acknowledged) return; retryAt=0; plan(true); },
    dispose() { disposed=true; cancel(); }
  };
}
