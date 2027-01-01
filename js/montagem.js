// Escolha dos itens: os botões dos calibres e, embaixo, a comanda que vai aparecendo. Serve ao celular e ao caixa.
import { CAIXA, planejarReducao, QTD_MAX, qtdInicial } from './dominio.js';
import { botao, el, plural, trocar } from './dom.js';

// Quanto cada botão soma. A caixa troca a quantidade sugerida, em vez de somar nela.
const ATALHOS = { municao: [5, 10, CAIXA], cartucho: [1, 5, 10] };

// "base" é quanto a comanda já tinha: a quantidade do item é sempre o total, e só a diferença é gravada.
const era = (i) => (i.base ? `, era ${i.base}` : '');
const mudou = (i) => !i.base || i.qtd !== i.base;
const maximo = (i) => Math.max(QTD_MAX, i.base ?? 0);
export const resumo = (itens) => itens.map((i) => `${i.nome} ${i.qtd}${era(i)}`).join(' · ');

export function quantos(item) {
  if (!Number.isInteger(item.qtd) || item.qtd < 1) return 'quantos?';
  return item.tipo === 'alvo' ? plural(item.qtd, 'alvo', 'alvos') : plural(item.qtd, 'tiro', 'tiros');
}

export const comEra = (item) => `${quantos(item)}${era(item)}`;

export const itemNovo = (lancamentoId, item, qtd = qtdInicial(item.tipo), sugerida = true, base = 0) => ({
  lancamentoId, nome: item.nome, tipo: item.tipo, qtd, sugerida, base,
});

// jaTem(itemId) diz o total na comanda e quanto dele esta pessoa não pode baixar; null enquanto a comanda não carregou.
export function criarMontagem({
  catalogo, novoId, titulo, marca = 'Falta enviar', aoMudar, itens = new Map(), ativo = null,
  jaTem = () => ({ total: 0, fixo: 0 }), podeBaixar = () => true,
}) {
  const teclas = el('div', { class: 'teclas' });
  const lista = el('div', { class: 'montando' });
  const cabeca = el('h3');
  const selo = el('span', { class: 'fraco' });
  let nota = null;

  const pendentes = () => [...itens].filter(([, i]) => mudou(i));
  const emOrdem = () => catalogo().filter((i) => itens.has(i.id) && mudou(itens.get(i.id))).map((i) => itens.get(i.id));
  const valido = (id, i) => Number.isInteger(i.qtd) && i.qtd >= Math.max(1, i.base ? jaTem(id)?.fixo ?? 0 : 1) && i.qtd <= maximo(i)
    && i.qtd - (i.base ?? 0) <= QTD_MAX;

  // A comanda mudou por baixo, ou é outra comanda: o que a pessoa pôs ou tirou continua valendo, em cima do total novo.
  function acertarBases() {
    let mexeu = false;
    for (const [id, i] of itens) {
      const total = jaTem(id)?.total ?? null;
      const base = i.base ?? 0;
      if (total !== null && total !== base) {
        if (Number.isInteger(i.qtd)) i.qtd += total - base;
        Object.assign(i, { base: total, sugerida: false });
        if (i.qtd < 1 && i.qtd !== null) itens.delete(id);
        mexeu = true;
      }
    }
    if (!mexeu) return;
    const digitando = lista.contains(document.activeElement) && document.activeElement.matches('input');
    desenharLista();
    if (digitando) lista.querySelector('input')?.focus({ preventScroll: true });
  }

  function textoDaNota(i) {
    if (!i.base) return '';
    if (!Number.isInteger(i.qtd) || i.qtd === i.base) return `Já tem ${i.base}. Mude para o total certo.`;
    return i.qtd > i.base ? `Tinha ${i.base}. Entram mais ${i.qtd - i.base}.` : `Tinha ${i.base}. Saem ${i.base - i.qtd}.`;
  }

  // Os botões e o título mudam a cada toque; a lista só quando entra, sai ou abre um item, para não tirar o foco de quem digita.
  function desenhar() {
    acertarBases();
    cabeca.textContent = titulo();
    selo.textContent = pendentes().length ? marca : '';
    if (nota && itens.has(ativo)) nota.textContent = textoDaNota(itens.get(ativo));
    trocar(teclas, catalogo().filter((i) => i.ativo).map((i) => {
      const escolhido = itens.get(i.id);
      const total = jaTem(i.id)?.total;
      const mostrar = escolhido ?? (total ? { tipo: i.tipo, qtd: total } : null);
      return botao(mostrar ? [i.nome, el('small', {}, quantos(mostrar))] : i.nome, () => tocar(i.id), {
        'aria-label': i.nome,
        'aria-pressed': Boolean(escolhido),
        'aria-description': mostrar ? quantos(mostrar) : '',
        class: escolhido && `${valido(i.id, escolhido) ? 'pronto' : 'falta'}${ativo === i.id ? ' ativo' : ''}`,
      });
    }));
  }

  // Do último item escolhido para o primeiro. Só um fica aberto por vez, para a tela não crescer.
  function desenharLista() {
    const linhas = [...itens].reverse().map(([id, item]) => (id === ativo ? itemAberto(id, item) : linhaEscolhida(id, item)));
    lista.replaceChildren(...(linhas.length
      ? [el('div', { class: 'topo' }, cabeca, selo), ...linhas]
      : []));
  }

  function linhaEscolhida(id, item) {
    const falta = !valido(id, item);
    return botao([el('b', {}, item.nome), ' ', el('span', {}, falta ? 'falta a quantidade' : comEra(item)), ' ', el('span', { class: 'mudar' }, 'Mudar')],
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
      const minimo = Math.max(1, item.base ? jaTem(id)?.fixo ?? 0 : 1);
      item.qtd = Math.min(maximo(item), Math.max(minimo, base + n));
      item.sugerida = false;
      campo.value = item.qtd;
      aoMudar();
    };
    nota = el('p', { class: 'fraco antes' }, textoDaNota(item));
    return el('div', { class: 'item' },
      el('b', {}, item.nome),
      botao('−', somar(-1), { 'aria-label': `Menos ${item.nome}` }), campo, botao('+', somar(1), { 'aria-label': `Mais ${item.nome}` }),
      nota,
      el('div', { class: 'mais' },
        (ATALHOS[item.tipo] ?? []).map((n) => botao(n === CAIXA ? `Caixa ${n}` : `+${n}`, somar(n), { 'aria-label': `${item.nome}: mais ${n}` })),
        botao(item.base ? 'Desfazer' : 'Tirar', () => tirar(id), { class: 'texto', 'aria-label': item.base ? `Desfazer a mudança em ${item.nome}` : `Tirar ${item.nome}` })));
  }

  function abrir(id) {
    // Olhou e não mudou nada: não fica na lista do que falta enviar.
    for (const [outro, i] of itens) if (outro !== id && !mudou(i)) itens.delete(outro);
    ativo = id;
    desenharLista();
    aoMudar();
  }

  // Tocar escolhe e abre a quantidade; tocar de novo só reabre. Quem remove é o Tirar.
  function tocar(id) {
    if (!itens.has(id)) {
      const item = catalogo().find((i) => i.id === id);
      const total = jaTem(id)?.total ?? 0;
      itens.set(id, total ? itemNovo(novoId(), item, total, false, total) : itemNovo(novoId(), item));
    }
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
    pendentes,
    mudaExistente: () => pendentes().some(([, i]) => i.base),

    // O que impede de enviar, nas palavras do botão. Sem nada faltando, devolve null.
    falta() {
      if (!itens.size) return { texto: 'Agora toque no que foi usado' };
      const campoDe = (id) => () => { abrir(id); return lista.querySelector('input'); };
      if (!pendentes().length) return { texto: `Mude a quantidade de ${[...itens.values()][0].nome}`, campo: campoDe([...itens.keys()][0]) };
      for (const [id, i] of pendentes()) {
        const campo = campoDe(id);
        if (i.qtd === null) return { texto: `Falta a quantidade de ${i.nome}`, campo };
        if (i.base && i.qtd === 0) return { texto: `Para tirar ${i.nome}, use Apagar`, campo };
        const { fixo = 0, dono } = jaTem(id) ?? {};
        if (i.base && i.qtd < fixo) return { texto: `${fixo} de ${i.nome} ${fixo === 1 ? 'é' : 'são'} de ${dono}. Só o caixa baixa`, campo };
        if (!valido(id, i)) return { texto: `A quantidade de ${i.nome} deve ser de 1 a ${maximo(i)}`, campo };
        if (i.qtd < i.base && !podeBaixar()) return { texto: `Sem sinal, não dá para baixar ${i.nome}`, campo };
      }
      return null;
    },

    // Só a diferença: o que aumentou é lançamento novo; o que baixou sai dos lançamentos que já existem.
    lancamentos: () => pendentes().filter(([, i]) => i.qtd > (i.base ?? 0)).map(([itemId, i]) => ({
      id: i.lancamentoId, itemId, itemNome: catalogo().find((x) => x.id === itemId)?.nome ?? i.nome, qtd: i.qtd - (i.base ?? 0),
    })),
    ajustes: (lancados) => pendentes().filter(([, i]) => i.qtd < i.base)
      .flatMap(([itemId, i]) => planejarReducao(lancados.filter((l) => l.itemId === itemId), i.base - i.qtd)),
  };
}
