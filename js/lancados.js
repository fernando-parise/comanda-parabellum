// O que já foi lançado: uma linha por item, somada. Cada lançamento continua guardado à parte, com quem lançou e a hora.
import { caixinha } from './arte.js';
import { botao, el } from './dom.js';

const somar = (lista) => lista.reduce((s, l) => s + l.qtd, 0);

function porChave(lista, chave) {
  const grupos = new Map();
  for (const x of lista) grupos.set(x[chave], [...(grupos.get(x[chave]) ?? []), x]);
  return [...grupos];
}

const conteudo = (nome, qtd, detalhe) => el('span', { class: 'registro' },
  el('b', {}, nome), ' ', el('strong', {}, String(qtd)), ' ', el('span', { class: 'fraco' }, detalhe));

const linha = (l, detalhe, acoes, figura) => el('li', { class: 'lancado', 'data-id': l.id },
  figura && caixinha(l.itemId),
  conteudo(l.itemNome, l.qtd, detalhe),
  acoes && el('span', { class: 'botoes' }, acoes));

// Quantidade baixada depois: quanto era e quem mudou.
export function mudancaDe({ ajustes }) {
  return Array.isArray(ajustes) && ajustes.length ? ` · era ${ajustes[0].de}, mudado por ${ajustes.at(-1).nome}` : '';
}

// Apagar numa linha somada não apaga nada: mostra os lançamentos, para a pessoa escolher qual.
export function listaDeLancados(lancamentos, { aberto, aoAbrir, detalhe, podeApagar = () => true, acoes }) {
  const umaLinha = (l, figura) => linha(l, detalhe(l), podeApagar(l) && acoes(l), figura);
  return el('ul', { class: 'lancamentos' }, porChave(lancamentos, 'itemId').map(([itemId, partes]) => {
    if (partes.length === 1) return umaLinha(partes[0], true);
    const mostrando = aberto === itemId;
    const quem = porChave(partes, 'autorNome').map(([nome, dele]) => `${nome} ${somar(dele)}`);
    if (partes.some((l) => !l.recebidoEm)) quem.push('aguardando envio');
    return el('li', { class: 'lancado', 'data-item': itemId },
      caixinha(itemId),
      conteudo(partes[0].itemNome, somar(partes), quem.join(' · ')),
      partes.some(podeApagar) && el('span', { class: 'botoes' },
        botao(mostrando ? 'Não' : 'Apagar', () => aoAbrir(mostrando ? null : itemId), { class: !mostrando && 'apagar', 'aria-expanded': mostrando })),
      mostrando && el('div', { class: 'partes' }, el('b', {}, 'Qual deles apagar?'), el('ul', {}, partes.map((l) => umaLinha(l, false)))));
  }));
}
