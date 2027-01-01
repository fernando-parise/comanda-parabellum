import { botao, el } from './dom.js';

const UMA_HORA = 3600000;

export async function cuidarDaVersao(lugar) {
  if (!('serviceWorker' in navigator)) return;
  let pediu = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (pediu) location.reload(); });

  const avisar = (novo) => lugar.replaceChildren(el('div', { class: 'versao', role: 'status' },
    el('span', {}, 'Há uma versão nova.'),
    botao('Instalar versão nova', () => { pediu = true; novo.postMessage('atualizar'); }, { class: 'acao' })));

  try {
    const registro = await navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' });
    if (registro.waiting && navigator.serviceWorker.controller) avisar(registro.waiting);
    registro.addEventListener('updatefound', () => {
      const novo = registro.installing;
      novo.addEventListener('statechange', () => {
        if (novo.state === 'installed' && navigator.serviceWorker.controller) avisar(novo);
      });
    });
    const procurar = () => registro.update().catch(() => {});
    setInterval(procurar, UMA_HORA);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) procurar(); });
  } catch {
    // Sem o service worker o app funciona, só não abre sem sinal.
  }
}
