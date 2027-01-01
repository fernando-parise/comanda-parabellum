// Escolha dos itens: os botões dos calibres, com a quantidade abrindo no meio deles, e embaixo a comanda que vai aparecendo. Serve ao celular e ao caixa.
import { CAIXA, planejarReducao, QTD_MAX, qtdInicial } from './dominio.js';
import { botao, el, plural, segurarToqueDuplo, trocar } from './dom.js';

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
  // Os botões e a quantidade aberta não são refeitos: refazer tiraria o foco de quem digita e fecharia o teclado do celular.
  let botoes = new Map();
  let painel = null;

  const pendentes = () => [...itens].filter(([, i]) => mudou(i));
  const emOrdem = () => catalogo().filter((i) => itens.has(i.id) && mudou(itens.get(i.id))).map((i) => itens.get(i.id));
  const valido = (id, i) => Number.isInteger(i.qtd) && i.qtd >= Math.max(1, i.base ? jaTem(id)?.fixo ?? 0 : 1) && i.qtd <= maximo(i)
    && i.qtd - (i.base ?? 0) <= QTD_MAX;

  // A comanda mudou por baixo, ou é outra comanda: o que a pessoa pôs ou tirou continua valendo, em cima do total novo.
  function acertarBases() {
    for (const [id, i] of itens) {
      const total = jaTem(id)?.total ?? null;
      const base = i.base ?? 0;
      if (total !== null && total !== base) {
        if (Number.isInteger(i.qtd)) i.qtd += total - base;
        Object.assign(i, { base: total, sugerida: false });
        if (i.qtd < 1 && i.qtd !== null) itens.delete(id);
        else if (painel?.item === i && Number.isInteger(i.qtd)) painel.campo.value = i.qtd;
      }
    }
  }

  function textoDaNota(i) {
    if (!i.base) return '';
    if (!Number.isInteger(i.qtd) || i.qtd === i.base) return `Já tem ${i.base}. Mude para o total certo.`;
    return i.qtd > i.base ? `Tinha ${i.base}. Entram mais ${i.qtd - i.base}.` : `Tinha ${i.base}. Saem ${i.base - i.qtd}.`;
  }

  function desenhar() {
    acertarBases();
    desenharTeclas();
    desenharPainel();
    desenharLista();
  }

  // O número vai grande no botão; "tiros" e "alvos" ficam só para o leitor de tela.
  function valorNoBotao(item) {
    const [n, unidade] = quantos(item).split(' ');
    return el('small', {}, n, unidade && el('span', { class: 'oculto' }, ` ${unidade}`));
  }

  function desenharTeclas() {
    const ativos = catalogo().filter((i) => i.ativo);
    if (ativos.map((i) => i.id).join() !== [...botoes.keys()].join()) {
      botoes = new Map(ativos.map(({ id }) => [id, botoes.get(id) ?? botao('', () => tocar(id))]));
      teclas.replaceChildren(...botoes.values());
      painel = null;
    }
    for (const i of ativos) {
      const tecla = botoes.get(i.id);
      const escolhido = itens.get(i.id);
      const total = jaTem(i.id)?.total;
      const mostrar = escolhido ?? (total ? { tipo: i.tipo, qtd: total } : null);
      const texto = `${i.nome}${mostrar ? quantos(mostrar) : ''}`;
      if (tecla.textContent !== texto) tecla.replaceChildren(...[el('span', {}, i.nome), mostrar && valorNoBotao(mostrar)].filter(Boolean));
      tecla.className = [
        escolhido && (valido(i.id, escolhido) ? 'pronto' : 'falta'), escolhido && ativo === i.id && 'ativo', !escolhido && total && 'tem',
      ].filter(Boolean).join(' ');
      const situacao = { label: i.nome, pressed: Boolean(escolhido), expanded: Boolean(escolhido) && ativo === i.id, description: mostrar ? quantos(mostrar) : '' };
      for (const [nome, valor] of Object.entries(situacao)) tecla.setAttribute(`aria-${nome}`, String(valor));
    }
  }

  function desenharPainel() {
    const item = itens.get(ativo);
    if (painel?.item !== item) {
      painel?.no.remove();
      painel = item ? criarPainel(ativo, item) : null;
      if (painel) (botoes.get(ativo) ?? teclas.lastElementChild)?.after(painel.no);
    }
    if (!item) return;
    painel.nota.textContent = textoDaNota(item);
    painel.tirar.textContent = item.base ? 'Desfazer' : 'Tirar';
    painel.tirar.setAttribute('aria-label', item.base ? `Desfazer a mudança em ${item.nome}` : `Tirar ${item.nome}`);
  }

  // Do último item escolhido para o primeiro.
  function desenharLista() {
    const linhas = pendentes().reverse().map(([id, item]) => linhaEscolhida(id, item));
    trocar(lista, linhas.length > 0 && [el('div', { class: 'topo' }, el('h3', {}, titulo()), el('span', { class: 'fraco' }, marca)), ...linhas]);
  }

  function linhaEscolhida(id, item) {
    const falta = !valido(id, item);
    const [n, ...resto] = comEra(item).split(' ');
    return botao([
      el('b', {}, item.nome), ' ',
      falta ? el('span', { class: 'qtd' }, 'falta a quantidade') : el('span', { class: 'qtd' }, el('strong', {}, n), ` ${resto.join(' ')}`), ' ',
      el('span', { class: 'mudar' }, 'Mudar'),
    ], () => tocar(id), { class: falta ? 'escolhida falta' : 'escolhida' });
  }

  function criarPainel(id, item) {
    const campo = el('input', {
      inputmode: 'numeric', autocomplete: 'off', maxlength: 4, placeholder: 'quantos?', 'aria-label': `Quantidade de ${item.nome}`, value: Number.isNaN(item.qtd) ? '' : item.qtd ?? '',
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
    const nota = el('p', { class: 'antes' });
    const tirarItem = botao('', () => tirar(id), { class: 'texto' });
    const no = el('div', { class: 'quantidade', role: 'group', 'aria-label': item.nome },
      el('div', { class: 'contador' },
        botao('−', somar(-1), { 'aria-label': `Menos ${item.nome}` }), campo, botao('+', somar(1), { 'aria-label': `Mais ${item.nome}` })),
      nota,
      el('div', { class: 'mais' },
        (ATALHOS[item.tipo] ?? []).map((n) => botao(n === CAIXA ? `Caixa ${n}` : `+${n}`, somar(n), { 'aria-label': `${item.nome}: mais ${n}` })),
        tirarItem));
    return { item, no, campo, nota, tirar: tirarItem };
  }

  function abrir(id) {
    // Olhou e não mudou nada: não fica na lista do que falta enviar.
    for (const [outro, i] of itens) if (outro !== id && !mudou(i)) itens.delete(outro);
    if (ativo !== id) segurarToqueDuplo();
    ativo = id;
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
    // Em tela baixa, a quantidade vem por último: se não couberem os dois, é ela que fica à vista.
    botoes.get(id)?.scrollIntoView({ block: 'nearest' });
    painel?.no.scrollIntoView({ block: 'nearest' });
  }

  function tirar(id) {
    itens.delete(id);
    // Abrir outro item aqui poria o Tirar dele debaixo do segundo toque.
    abrir(null);
  }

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
      const campoDe = (id) => () => { abrir(id); return painel.campo; };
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
