// Escolha dos itens: os botões dos calibres e, embaixo, a comanda que vai aparecendo. Serve ao celular e ao caixa.
import { CAIXA, QTD_MAX, qtdInicial, validarQtd } from './dominio.js';
import { botao, el, plural, trocar } from './dom.js';

// Quanto cada botão soma. A caixa troca a quantidade sugerida, em vez de somar nela.
const ATALHOS = { municao: [5, 10, CAIXA], cartucho: [1, 5, 10] };

export const resumo = (itens) => itens.map((i) => `${i.nome} ${i.qtd}`).join(' · ');

export function quantos(item) {
  if (!validarQtd(item.qtd)) return 'quantos?';
  return item.tipo === 'alvo' ? plural(item.qtd, 'alvo', 'alvos') : plural(item.qtd, 'tiro', 'tiros');
}

export const itemNovo = (lancamentoId, item, qtd = qtdInicial(item.tipo), sugerida = true) => ({
  lancamentoId, nome: item.nome, tipo: item.tipo, qtd, sugerida,
});

export function criarMontagem({ catalogo, novoId, titulo, marca = 'Falta enviar', aoMudar, itens = new Map(), ativo = null }) {
  const teclas = el('div', { class: 'teclas' });
  const lista = el('div', { class: 'montando' });
  const cabeca = el('h3');

  const emOrdem = () => catalogo().filter((i) => itens.has(i.id)).map((i) => itens.get(i.id));

  // Os botões e o título mudam a cada toque; a lista só quando entra, sai ou abre um item, para não tirar o foco de quem digita.
  function desenhar() {
    cabeca.textContent = titulo();
    trocar(teclas, catalogo().filter((i) => i.ativo).map((i) => {
      const escolhido = itens.get(i.id);
      return botao(escolhido ? [i.nome, el('small', {}, quantos(escolhido))] : i.nome, () => tocar(i.id), {
        'aria-label': i.nome,
        'aria-pressed': Boolean(escolhido),
        'aria-description': escolhido ? quantos(escolhido) : '',
        class: escolhido && `${validarQtd(escolhido.qtd) ? 'pronto' : 'falta'}${ativo === i.id ? ' ativo' : ''}`,
      });
    }));
  }

  // Do último item escolhido para o primeiro. Só um fica aberto por vez, para a tela não crescer.
  function desenharLista() {
    const linhas = [...itens].reverse().map(([id, item]) => (id === ativo ? itemAberto(id, item) : linhaEscolhida(id, item)));
    lista.replaceChildren(...(linhas.length
      ? [el('div', { class: 'topo' }, cabeca, el('span', { class: 'fraco' }, marca)), ...linhas]
      : []));
  }

  function linhaEscolhida(id, item) {
    const falta = !validarQtd(item.qtd);
    return botao([el('b', {}, item.nome), ' ', el('span', {}, falta ? 'falta a quantidade' : quantos(item)), ' ', el('span', { class: 'mudar' }, 'Mudar')],
      () => tocar(id), { class: falta ? 'escolhida falta' : 'escolhida' });
  }

  function itemAberto(id, item) {
    const campo = el('input', {
      inputmode: 'numeric', autocomplete: 'off', maxlength: 4, 'aria-label': `Quantidade de ${item.nome}`, value: Number.isNaN(item.qtd) ? '' : item.qtd ?? '',
      aoDigitar: () => {
        const texto = campo.value.trim();
        item.sugerida = false;
        if (texto) item.qtd = /^\d+$/.test(texto) ? Number(texto) : NaN;
        else item.qtd = null;
        aoMudar();
      },
    });
    const somar = (n) => () => {
      const base = n === CAIXA && item.sugerida ? 0 : item.qtd || 0;
      item.qtd = Math.min(QTD_MAX, Math.max(1, base + n));
      item.sugerida = false;
      campo.value = item.qtd;
      aoMudar();
    };
    return el('div', { class: 'item' },
      el('b', {}, item.nome),
      botao('−', somar(-1), { 'aria-label': `Menos ${item.nome}` }), campo, botao('+', somar(1), { 'aria-label': `Mais ${item.nome}` }),
      el('div', { class: 'mais' },
        (ATALHOS[item.tipo] ?? []).map((n) => botao(n === CAIXA ? `Caixa ${n}` : `+${n}`, somar(n), { 'aria-label': `${item.nome}: mais ${n}` })),
        botao('Tirar', () => tirar(id), { class: 'texto', 'aria-label': `Tirar ${item.nome}` })));
  }

  function abrir(id) {
    ativo = id;
    desenharLista();
    aoMudar();
  }

  // Tocar escolhe e abre a quantidade; tocar de novo só reabre. Quem remove é o Tirar.
  function tocar(id) {
    if (!itens.has(id)) itens.set(id, itemNovo(novoId(), catalogo().find((i) => i.id === id)));
    abrir(id);
    // Em tela baixa, rola só o bastante para ver também o item escolhido antes deste.
    const aberto = lista.querySelector('.item');
    aberto.nextElementSibling?.scrollIntoView({ block: 'nearest' });
    aberto.scrollIntoView({ block: 'nearest' });
  }

  function tirar(id) {
    itens.delete(id);
    // Abrir outro item aqui poria o Tirar dele debaixo do segundo toque.
    abrir(null);
  }

  desenharLista();
  return {
    teclas,
    lista,
    itens,
    desenhar,
    emOrdem,

    // O que impede de enviar, nas palavras do botão. Sem nada faltando, devolve null.
    falta() {
      if (!itens.size) return { texto: 'Agora toque no que foi usado' };
      const [id, item] = [...itens].find(([, i]) => !validarQtd(i.qtd)) ?? [];
      if (!item) return null;
      return {
        texto: item.qtd === null ? `Falta a quantidade de ${item.nome}` : `A quantidade de ${item.nome} deve ser de 1 a ${QTD_MAX}`,
        campo: () => { abrir(id); return lista.querySelector('input'); },
      };
    },

    lancamentos: () => [...itens].map(([itemId, i]) => ({
      id: i.lancamentoId, itemId, itemNome: catalogo().find((x) => x.id === itemId)?.nome ?? i.nome, qtd: i.qtd,
    })),
  };
}
