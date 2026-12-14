import { useRegisterSW } from 'virtual:pwa-register/react';

/**
 * Aviso de PWA: "lista sin conexión" la primera vez y "nueva versión" cuando hay actualización.
 * La actualización nunca se aplica sola: un temporizador de revelado en marcha no debe recargarse.
 */
export function UpdatePrompt() {
  const {
    offlineReady: [offlineReady, setOfflineReady],
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW();

  if (!offlineReady && !needRefresh) return null;

  return (
    <div
      role="status"
      className="fixed inset-x-4 bottom-[calc(theme(spacing.tabbar)+env(safe-area-inset-bottom)+12px)] z-50 mx-auto flex max-w-md items-center gap-3 border border-line-strong bg-surface-200 p-3 shadow-float md:bottom-6 md:left-[calc(theme(spacing.rail)+24px)]"
    >
      <p className="flex-1 text-body">
        {needRefresh ? 'Hay una versión nueva de Haluro.' : 'Haluro ya funciona sin conexión.'}
      </p>
      {needRefresh && (
        <button type="button" className="hx-key hx-key-primary" onClick={() => updateServiceWorker(true)}>
          Actualizar
        </button>
      )}
      <button
        type="button"
        className="hx-key"
        onClick={() => {
          setOfflineReady(false);
          setNeedRefresh(false);
        }}
      >
        {needRefresh ? 'Después' : 'Vale'}
      </button>
    </div>
  );
}
