// Abre o app sem sinal. VERSAO e ARQUIVOS são preenchidos na montagem.
const VERSAO = "57105feea427";
const ARQUIVOS = [
  "css/app.css",
  "fontes/saira-semi-condensed-500.woff2",
  "fontes/saira-semi-condensed-600.woff2",
  "fontes/saira-semi-condensed-700.woff2",
  "fontes/saira-semi-condensed.txt",
  "fontes/stardos-stencil-700.woff2",
  "fontes/stardos-stencil.txt",
  "icones/icone-192.png",
  "icones/icone-512.png",
  "icones/icone-mascara-512.png",
  "icones/mapa.svg",
  "index.html",
  "js/acesso.js",
  "js/app.js",
  "js/arquivo.js",
  "js/arte.js",
  "js/atualizacao.js",
  "js/banco.js",
  "js/busca.js",
  "js/cadeado.js",
  "js/config.js",
  "js/dom.js",
  "js/dominio.js",
  "js/edicoes.js",
  "js/fala.js",
  "js/itens.js",
  "js/lancados.js",
  "js/montagem.js",
  "js/parados.js",
  "js/rascunho.js",
  "js/saida.js",
  "js/tela-entrada.js",
  "js/tela-instrutor.js",
  "js/tela-recepcao.js",
  "js/voz.js",
  "manifest.webmanifest"
];
const PREFIXO = 'comanda-teste-';
const CACHE = PREFIXO + VERSAO;
const BASE = new URL('./', self.location);

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ARQUIVOS.map((f) => new Request(f, { cache: 'reload' })))));
});

// O endereço é dividido com os outros sites da mesma conta: só mexe no que é deste.
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const antigos = (await caches.keys()).filter((n) => n.startsWith(PREFIXO) && n !== CACHE);
    await Promise.all(antigos.map((n) => caches.delete(n)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (e) => {
  if (e.data === 'atualizar') self.skipWaiting();
});

// As comandas vão direto para a rede: aqui só passam arquivos da própria página.
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || !url.href.startsWith(BASE.href)) return;
  const alvo = e.request.mode === 'navigate' ? 'index.html' : url.pathname.slice(BASE.pathname.length);
  e.respondWith(caches.open(CACHE).then((c) => c.match(new URL(alvo, BASE))).then((r) => r ?? fetch(e.request)));
});
