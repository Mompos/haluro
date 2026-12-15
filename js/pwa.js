// Registro del service worker y avisos de PWA.
// La versión nueva nunca se aplica sola: un temporizador de revelado en marcha no debe recargarse.
import { html } from './dom.js';

export function toast(text, actions) {
  document.querySelector('.toast')?.remove();
  const el = html(`<div class="toast" role="status"><p class="t-body"></p></div>`).firstElementChild;
  el.querySelector('p').textContent = text;
  for (const [label, primary, fn] of actions) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = primary ? 'key key--primary' : 'key';
    b.textContent = label;
    b.addEventListener('click', () => {
      el.remove();
      fn?.();
    });
    el.append(b);
  }
  document.body.append(el);
}

export function registerPWA() {
  if (!('serviceWorker' in navigator)) return;
  // Sin servidor (file://) o en http no seguro el navegador no permite service workers.
  if (!window.isSecureContext) return;

  const firstInstall = !navigator.serviceWorker.controller;

  navigator.serviceWorker.register('./sw.js').then((reg) => {
    const offerUpdate = (worker) =>
      toast('Hay una versión nueva de Haluro.', [
        ['Actualizar', true, () => worker.postMessage('skip-waiting')],
        ['Después', false],
      ]);

    if (reg.waiting && navigator.serviceWorker.controller) offerUpdate(reg.waiting);

    reg.addEventListener('updatefound', () => {
      const worker = reg.installing;
      worker?.addEventListener('statechange', () => {
        if (worker.state !== 'installed') return;
        if (navigator.serviceWorker.controller) offerUpdate(worker);
        else if (firstInstall) toast('Haluro ya funciona sin conexión.', [['Vale', false]]);
      });
    });
  }).catch(() => {
    /* entorno que no permite service workers (p. ej. una vista previa embebida): la app sigue funcionando */
  });

  // Cuando el usuario acepta la actualización, el nuevo SW toma el control: recargamos una vez.
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (firstInstall || reloading) return;
    reloading = true;
    location.reload();
  });
}
