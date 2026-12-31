import React, { Component, lazy, Suspense } from 'react';

// Keep initial and library visits independent of the lesson editor/runner.
// A deployment can invalidate the URLs of lazy chunks in an already-open
// browser. Never reload automatically or reset a local draft in that case.
class ViewChunkError extends Error {}

export function lazyView(loadModule, exportName) {
  return lazy(async () => {
    try {
      const module = await loadModule();
      if (!module[exportName]) throw new Error('Missing view export');
      return { default: module[exportName] };
    } catch {
      throw new ViewChunkError('Unable to load requested view');
    }
  });
}

function LoadingNotice({ failed, onDismiss }) {
  return <section className={onDismiss ? 'studio-deferred studio-deferred--modal' : 'studio-deferred'} aria-label="Загрузка раздела">
    {failed ? <div role="alert">
      <h2>Не удалось загрузить раздел</h2>
      <p>Проверьте подключение. Возможно, вышла новая версия платформы. Обновите страницу, когда готовы: незавершённые изменения могут быть потеряны.</p>
      <button type="button" className="lib-primary" onClick={() => window.location.reload()}>Обновить страницу</button>
    </div> : <p role="status" aria-live="polite">Загрузка раздела…</p>}
    {onDismiss && <button type="button" className="studio-text-action" onClick={onDismiss}>Закрыть</button>}
  </section>;
}

class ChunkBoundary extends Component {
  state = { failed: false };
  static getDerivedStateFromError(error) {
    // Do not conceal unrelated rendering or application defects.
    if (!(error instanceof ViewChunkError)) throw error;
    return { failed: true };
  }
  render() {
    if (this.state.failed) return <LoadingNotice failed onDismiss={this.props.onDismiss}/>;
    return this.props.children;
  }
}

export function DeferredView({ children, resetKey, onDismiss }) {
  return <ChunkBoundary key={resetKey} onDismiss={onDismiss}>
    <Suspense fallback={<LoadingNotice onDismiss={onDismiss}/>}>
      {children}
    </Suspense>
  </ChunkBoundary>;
}
