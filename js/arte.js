// Cartuchos, alvo e ícones desenhados em código. São só enfeite: quem usa leitor de tela não ouve nada daqui.
const NS = 'http://www.w3.org/2000/svg';

function svg(tag, atributos = {}, ...filhos) {
  const no = document.createElementNS(NS, tag);
  for (const [nome, valor] of Object.entries(atributos)) no.setAttribute(nome, valor);
  no.append(...filhos);
  return no;
}

const METAIS = {
  latao: [[0, '#2b1c06'], [0.16, '#8a6420'], [0.34, '#f6dc8f'], [0.44, '#d9ae4f'], [0.72, '#7c5615'], [0.92, '#2a1b06'], [1, '#6b5526']],
  cobre: [[0, '#2a0f06'], [0.18, '#8b4322'], [0.35, '#f3b48c'], [0.47, '#c8703f'], [0.75, '#6b2f15'], [0.93, '#230c05'], [1, '#6d4029']],
  chumbo: [[0, '#15181a'], [0.2, '#5d666b'], [0.36, '#dfe6e9'], [0.5, '#98a2a7'], [0.78, '#3e4549'], [1, '#1a1d1f']],
  plastico: [[0, '#2a0505'], [0.2, '#8d1a17'], [0.34, '#f2756a'], [0.46, '#c02b25'], [0.76, '#640f0d'], [1, '#280505']],
};

// As cores dos metais ficam uma vez só na página, e todo desenho aponta para elas.
function garantirMetais() {
  if (document.getElementById('metal-latao')) return;
  document.body.append(svg('svg', { width: 0, height: 0, class: 'metais', 'aria-hidden': 'true' }, svg('defs', {},
    ...Object.entries(METAIS).map(([nome, tons]) => svg('linearGradient', { id: `metal-${nome}` },
      ...tons.map(([onde, cor]) => svg('stop', { offset: onde, 'stop-color': cor })))))));
}
const metal = (nome) => `url(#metal-${nome})`;

// Em milímetros: comprimento, estojo, diâmetro do estojo, do projétil e do aro. "ponta" vai de 0, redonda, a 1, chata.
const MEDIDAS = {
  c22: { total: 25.4, estojo: 15.6, corpo: 5.8, bala: 5.6, aro: 7, ponta: 0.25, cor: 'chumbo' },
  c38: { total: 39, estojo: 29.3, corpo: 9.7, bala: 9, aro: 11.2, ponta: 0.45, cor: 'chumbo' },
  c380: { total: 25, estojo: 17.3, corpo: 9.5, bala: 9, aro: 9.5, ponta: 0.2, cor: 'cobre' },
  c38tpc: { total: 28, estojo: 20, corpo: 9.9, bala: 9, aro: 9.9, ponta: 0.5, cor: 'cobre' },
  c9mm: { total: 29.7, estojo: 19.1, corpo: 9.9, bala: 9, aro: 9.9, ponta: 0.15, cor: 'cobre' },
  c40: { total: 28.8, estojo: 21.6, corpo: 10.8, bala: 10.1, aro: 10.8, ponta: 0.65, cor: 'cobre' },
  c45: { total: 32.4, estojo: 22.8, corpo: 12.1, bala: 11.4, aro: 12.1, ponta: 0.2, cor: 'cobre' },
};

function alvo() {
  const aneis = [[19, '#eef2ec'], [15.4, '#16191a'], [11.8, '#eef2ec'], [8.2, '#16191a'], [4.4, '#ffdf00']];
  const furos = [[14, 12], [22.5, 16.5], [17.4, 21]];
  return { largura: 38, altura: 38, no: svg('g', {},
    ...aneis.map(([r, fill]) => svg('circle', { cx: 19, cy: 19, r, fill })),
    ...furos.map(([cx, cy]) => svg('circle', { cx, cy, r: 1.15, fill: '#000', stroke: '#8b918d', 'stroke-width': 0.35 }))) };
}

function cartucho12() {
  return { largura: 15, altura: 46, no: svg('g', {},
    svg('path', { d: 'M.9 2.2Q.9.4 2.6.4H12.4Q14.1.4 14.1 2.2V34H.9Z', fill: metal('plastico') }),
    svg('path', { d: 'M.9 3.4H14.1', stroke: '#2a0505', 'stroke-width': 0.5, opacity: 0.7 }),
    ...[3.2, 5.4, 9.6, 11.8].map((x) => svg('path', { d: `M${x} 4.2V33`, stroke: '#000', 'stroke-width': 0.35, opacity: 0.28 })),
    svg('path', { d: 'M.5 31.5H14.5V44H.5Z', fill: metal('latao') }),
    svg('path', { d: 'M.5 34H14.5M.5 42.8H14.5', stroke: '#2b1c06', 'stroke-width': 0.5, opacity: 0.8 }),
    svg('rect', { x: 0, y: 43.6, width: 15, height: 2.4, rx: 0.7, fill: metal('latao') })) };
}

function municao({ total, estojo, corpo, bala, aro, ponta, cor }) {
  const largura = Math.max(corpo, aro);
  const meio = largura / 2;
  const boca = total - estojo;
  const r = bala / 2;
  const f = r * ponta;
  const [e, d] = [meio - corpo / 2, meio + corpo / 2];
  const no = svg('g', {},
    svg('path', { d: `M${meio - r} ${boca + 1}V${boca - 1}C${meio - r} ${boca * 0.42} ${meio - f - r * 0.28} 0 ${meio - f} 0H${meio + f}C${meio + f + r * 0.28} 0 ${meio + r} ${boca * 0.42} ${meio + r} ${boca - 1}V${boca + 1}Z`, fill: metal(cor) }),
    svg('path', { d: `M${e} ${boca + 0.3}Q${e} ${boca} ${e + 0.3} ${boca}H${d - 0.3}Q${d} ${boca} ${d} ${boca + 0.3}V${total - 2.6}H${e}Z`, fill: metal('latao') }),
    svg('path', { d: `M${e} ${boca + 0.5}H${d}`, stroke: '#fff0bd', 'stroke-width': 0.28, opacity: 0.55 }));
  // Sem aro saliente, o estojo tem a canelura do extrator.
  if (aro <= corpo) no.append(svg('path', { d: `M${e} ${total - 2.6}L${e + 0.7} ${total - 2}V${total - 1.3}H${d - 0.7}V${total - 2}L${d} ${total - 2.6}Z`, fill: '#241704' }));
  no.append(svg('rect', { x: meio - aro / 2, y: total - 1.4, width: aro, height: 1.4, rx: 0.35, fill: metal('latao') }));
  return { largura, altura: total, no };
}

function peca(id) {
  if (id === 'alvo') return alvo();
  if (id === 'c12ga') return cartucho12();
  return Object.hasOwn(MEDIDAS, id) ? municao(MEDIDAS[id]) : null;
}

const VAO = 1.6;
// Em pé, lado a lado e na mesma escala. Item novo no catálogo, ainda sem desenho, fica sem figura.
function desenho(ids, escala, classe) {
  const pecas = ids.map(peca).filter(Boolean);
  if (!pecas.length) return null;
  garantirMetais();
  const largura = pecas.reduce((s, p) => s + p.largura + VAO, -VAO);
  const altura = Math.max(...pecas.map((p) => p.altura));
  const no = svg('svg', { viewBox: `0 0 ${largura} ${altura}`, width: largura * escala, height: altura * escala, class: `arte ${classe}`, 'aria-hidden': 'true' });
  let x = 0;
  for (const p of pecas) {
    p.no.setAttribute('transform', `translate(${x} ${altura - p.altura})`);
    no.append(p.no);
    x += p.largura + VAO;
  }
  return no;
}

export const noBotao = (id) => desenho([id], { alvo: 1.14, c12ga: 1.62 }[id] ?? 1.85, 'na-tecla');

export function caixinha(id) {
  const no = desenho([id], { alvo: 0.74, c12ga: 0.72 }[id] ?? 0.86, '');
  if (!no) return null;
  const caixa = document.createElement('span');
  caixa.className = 'caixinha';
  caixa.append(no);
  return caixa;
}

// Os três calibres mais usados da comanda. Um só aparece repetido, e alvo sozinho é o alvo.
export function daComanda(totais, escala, classe) {
  const ids = totais.filter((i) => i.itemId !== 'alvo').sort((a, b) => b.qtd - a.qtd).slice(0, 3).map((i) => i.itemId);
  if (!ids.length) return totais.length ? desenho(['alvo'], escala, classe) : null;
  return desenho(ids.length === 1 ? [ids[0], ids[0], ids[0]] : ids, escala, classe);
}

const TRACOS = {
  mic: 'M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3ZM5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21',
  gira: 'M20 11a8 8 0 0 0-14.3-4L4 9M4 4v5h5M4 13a8 8 0 0 0 14.3 4L20 15M20 20v-5h-5',
  volta: 'M15 5l-7 7 7 7',
  mais: 'M12 5v14M5 12h14',
  lixo: 'M4 7h16M9.5 7V4.5h5V7M6.5 7l.9 12.5h9.2L17.5 7M10.3 10.8v5M13.7 10.8v5',
  desfaz: 'M8.5 4.5L4 9l4.5 4.5M4 9h10a5.5 5.5 0 0 1 0 11H9',
  certo: 'M5 12.5l4.5 4.5L19 7.5',
  relogio: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16ZM12 8v4.3l2.8 1.7',
  fecha: 'M6 6l12 12M18 6L6 18',
  giro: 'M12 4a8 8 0 1 0 8 8',
  // A alça vem por último, separada: é ela que se mexe quando o cadeado abre.
  cadeado: ['M6 11h12v9H6Z', 'M8.5 11V8a3.5 3.5 0 0 1 7 0v3'],
};
export const icone = (nome, classe = '') => svg('svg', { viewBox: '0 0 24 24', class: `icone ${classe}`.trim(), 'aria-hidden': 'true' },
  ...[TRACOS[nome]].flat().map((d) => svg('path', { d })));
