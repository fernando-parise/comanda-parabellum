// Escolha dos itens: os botões dos calibres, com a quantidade abrindo no meio deles, e embaixo a comanda que vai aparecendo. Serve ao celular e ao caixa.
import { caixinha, icone, noBotao } from './arte.js';
import { CAIXA, planejarReducao, QTD_MAX } from './dominio.js';
import { botao, el, plural, segurarToqueDuplo, trocar } from './dom.js';

// Quanto cada botão soma.
const ATALHOS = { municao: [5, 10, CAIXA], cartucho: [1, 5, 10] };
// Quase sempre é um alvo só. Munição varia demais para sugerir.
const SUGESTAO = { alvo: 1 };
// Tempo para se arrepender de um Tirar.
const DESFAZER_MS = 7000;

// "base" é quanto a comanda já tinha: a quantidade do item é sempre o total, e só a diferença é gravada.
const era = (i) => (i.base ? `, era ${i.base}` : '');
const mudou = (i) => !i.saiu && (!i.base || i.qtd !== i.base);
const maximo = (i) => Math.max(QTD_MAX, i.base ?? 0);
export const resumo = (itens) => itens.map((i) => `${i.nome} ${i.qtd}${era(i)}`).join(' · ');

export function quantos(item) {
  if (!Number.isInteger(item.qtd) || item.qtd < 1) return 'quantos?';
  return item.tipo === 'alvo' ? plural(item.qtd, 'alvo', 'alvos') : plural(item.qtd, 'tiro', 'tiros');
}

export const comEra = (item) => `${quantos(item)}${era(item)}`;

export const itemNovo = (lancamentoId, item, qtd = null, base = 0) => ({ lancamentoId, nome: item.nome, tipo: item.tipo, qtd, base });

// "itens" já estão na comanda. "escolhas" são quantidades abertas ou deixadas pela metade: só entram na comanda no Colocar.
// "sugerida" é quantidade que ninguém confirmou: some quando a pessoa fecha ou vai para outro item.
// jaTem(itemId) diz o total na comanda e quanto dele esta pessoa não pode baixar; null enquanto a comanda não carregou.
export function criarMontagem({
  catalogo, novoId, titulo, marca = 'Falta enviar', aoMudar, itens = new Map(), escolhas = new Map(), ativo = null,
  jaTem = () => ({ total: 0, fixo: 0 }), podeBaixar = () => true,
}) {
  const teclas = el('div', { class: 'teclas' });
  const lista = el('div', { class: 'montando' });
  // Os botões e a quantidade aberta não são refeitos: refazer tiraria o foco de quem digita e fecharia o teclado do celular.
  let botoes = new Map();
  let painel = null;

  const colocado = (id) => (itens.get(id)?.saiu ? undefined : itens.get(id));
  const pendentes = () => [...itens].filter(([, i]) => mudou(i));
  // Quanto a comanda tem hoje na tela, contando o que já foi colocado.
  const antes = (id) => { const i = colocado(id); return i ? i.qtd : escolhas.get(id)?.base || null; };
  const sugerida = (id) => Boolean(escolhas.get(id)?.sugerida);
  const solta = (id) => escolhas.has(id) && !sugerida(id) && escolhas.get(id).qtd !== antes(id);
  const soltas = () => [...escolhas].filter(([id]) => solta(id));
  const emOrdem = () => catalogo().filter((i) => itens.has(i.id) && mudou(itens.get(i.id))).map((i) => itens.get(i.id));
  const minimo = (id, i) => Math.max(1, i.base ? jaTem(id)?.fixo ?? 0 : 1);
  const valido = (id, i) => Number.isInteger(i.qtd) && i.qtd >= minimo(id, i) && i.qtd <= maximo(i) && i.qtd - (i.base ?? 0) <= QTD_MAX;

  function escolhaDe(id) {
    if (colocado(id)) return { ...itens.get(id) };
    const item = catalogo().find((i) => i.id === id);
    const total = jaTem(id)?.total ?? 0;
    const nova = itemNovo(itens.get(id)?.lancamentoId ?? novoId(), item, total || null, total);
    return !total && SUGESTAO[item.tipo] ? { ...nova, qtd: SUGESTAO[item.tipo], sugerida: true } : nova;
  }
  if (ativo) escolhas.set(ativo, escolhas.get(ativo) ?? escolhaDe(ativo));

  // A comanda mudou por baixo, ou é outra comanda: o que a pessoa pôs ou tirou continua valendo, em cima do total novo.
  function acertarBases() {
    const intocadas = [...escolhas.keys()].filter((id) => !solta(id));
    for (const grupo of [itens, escolhas]) {
      for (const [id, i] of grupo) {
        const total = jaTem(id)?.total ?? null;
        const base = i.base ?? 0;
        if (total !== null && total !== base) {
          if (Number.isInteger(i.qtd)) i.qtd += total - base;
          i.base = total;
          if (i.qtd < 1 && i.qtd !== null) grupo.delete(id);
        }
      }
    }
    // Só olhava: acompanha o que a comanda tem agora.
    for (const id of intocadas) {
      if (!escolhas.has(id) || (sugerida(id) && !antes(id))) continue;
      escolhas.get(id).qtd = antes(id);
      delete escolhas.get(id).sugerida;
    }
    if (painel && escolhas.get(ativo) === painel.item && Number.isInteger(painel.item.qtd) && painel.campo.value.trim() !== String(painel.item.qtd)) {
      painel.campo.value = painel.item.qtd;
    }
  }

  function textoDaNota(i) {
    if (!i.base) return '';
    if (!Number.isInteger(i.qtd) || i.qtd === i.base) return `Já tem ${i.base}. Mude para o total certo.`;
    return i.qtd > i.base ? `Tinha ${i.base}. Entram mais ${i.qtd - i.base}.` : `Tinha ${i.base}. Saem ${i.base - i.qtd}.`;
  }

  // O que impede esta quantidade de valer. Sem nada, devolve null.
  function impedimento(id, i) {
    if (i.qtd === null) return `Falta a quantidade de ${i.nome}`;
    if (i.base && i.qtd === 0) return `Para tirar ${i.nome}, use Apagar`;
    const { fixo = 0, dono } = jaTem(id) ?? {};
    if (i.base && i.qtd < fixo) return `${fixo} de ${i.nome} ${fixo === 1 ? 'é' : 'são'} de ${dono}. Só o caixa baixa`;
    if (!valido(id, i)) return `A quantidade de ${i.nome} deve ser de 1 a ${maximo(i)}`;
    if (i.qtd < i.base && !podeBaixar()) return `Sem sinal, não dá para baixar ${i.nome}`;
    return null;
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
      const posto = colocado(i.id);
      const falta = solta(i.id);
      const total = jaTem(i.id)?.total;
      const mostrar = (falta ? escolhas.get(i.id) : posto) ?? (total ? { tipo: i.tipo, qtd: total } : null);
      const texto = `${i.nome}${mostrar ? quantos(mostrar) : ''}`;
      if (tecla.textContent !== texto) tecla.replaceChildren(...[el('span', {}, i.nome), mostrar && valorNoBotao(mostrar), noBotao(i.id)].filter(Boolean));
      tecla.className = [
        posto && 'pronto', falta && 'solto', mostrar && quantos(mostrar) === 'quantos?' && 'falta', ativo === i.id && 'ativo', !posto && !falta && total && 'tem',
      ].filter(Boolean).join(' ');
      const situacao = {
        label: i.nome, pressed: Boolean(posto), expanded: ativo === i.id, description: mostrar ? `${quantos(mostrar)}${falta ? ', falta colocar' : ''}` : '',
      };
      for (const [nome, valor] of Object.entries(situacao)) tecla.setAttribute(`aria-${nome}`, String(valor));
    }
  }

  function desenharPainel() {
    const item = escolhas.get(ativo);
    if (!item) ativo = null;
    if (painel?.item !== item) {
      painel?.no.remove();
      painel = item ? criarPainel(ativo, item) : null;
      if (painel) (botoes.get(ativo) ?? teclas.lastElementChild)?.after(painel.no);
    }
    if (!item) return;
    const tinha = antes(ativo);
    const pronto = podeColocar(ativo);
    painel.nota.textContent = textoDaNota(item);
    painel.menos.disabled = !item.qtd;
    painel.colocar.className = pronto ? 'acao' : 'espera';
    painel.colocar.textContent = tinha ? 'Mude a quantidade' : 'Escolha a quantidade';
    if (pronto) painel.colocar.textContent = tinha ? `Mudar para ${item.qtd}` : `Colocar ${item.qtd} de ${item.nome}`;
  }

  // Do último item escolhido para o primeiro.
  function desenharLista() {
    const linhas = [...itens].filter(([, i]) => i.saiu || mudou(i)).reverse().map(([id, item]) => (item.saiu ? linhaQueSaiu(id, item) : linhaEscolhida(id, item)));
    trocar(lista, linhas.length > 0 && [el('div', { class: 'topo' }, el('h3', {}, titulo()), el('span', { class: 'fraco' }, marca)), ...linhas]);
  }

  function linhaEscolhida(id, item) {
    const falta = !valido(id, item);
    const [n, ...resto] = comEra(item).split(' ');
    return el('div', { class: falta ? 'escolhida falta' : 'escolhida', 'data-item': id },
      botao([
        caixinha(id), el('b', {}, item.nome), ' ',
        falta ? el('span', { class: 'qtd' }, 'falta a quantidade') : el('span', { class: 'qtd' }, el('strong', {}, n), ` ${resto.join(' ')}`),
      ], () => mudarItem(id), { class: 'mudar' }),
      botao(item.base ? 'Voltar' : [icone('lixo'), 'Tirar'], () => tirar(id), { class: 'tirar', 'aria-label': item.base ? `Voltar ${item.nome} para ${item.base}` : `Tirar ${item.nome}` }));
  }

  const linhaQueSaiu = (id, item) => el('div', { class: 'escolhida saiu', role: 'status', 'data-item': id },
    caixinha(id), el('span', { class: 'qtd' }, el('b', {}, item.nome), item.base ? ` voltou para ${item.base}` : ' saiu da comanda'),
    botao([icone('desfaz'), 'Desfazer'], () => devolver(id), { class: 'devolver', 'aria-label': `Desfazer, ${item.nome}` }));

  function criarPainel(id, item) {
    const campo = el('input', {
      inputmode: 'numeric', autocomplete: 'off', enterkeyhint: 'done', maxlength: 4, placeholder: 'quantos?', 'aria-label': `Quantidade de ${item.nome}`,
      value: Number.isNaN(item.qtd) ? '' : item.qtd ?? '',
      aoDigitar: () => {
        delete item.sugerida;
        const texto = campo.value.trim();
        if (texto) item.qtd = /^\d+$/.test(texto) ? Number(texto) : NaN;
        else item.qtd = null;
        aoMudar();
      },
    });
    // Digitar troca a sugestão, em vez de virar 13.
    campo.addEventListener('click', () => { if (item.sugerida) campo.select(); });
    campo.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || !podeColocar(id)) return;
      // Sem isto o mesmo Enter cai na tecla, que acabou de receber o foco, e reabre a quantidade.
      e.preventDefault();
      colocar(id);
    });
    const somar = (n) => () => {
      delete item.sugerida;
      // Sem número no campo, soma em cima do que a comanda já tem.
      const atual = Number.isInteger(item.qtd) ? item.qtd : item.base || 0;
      item.qtd = Math.min(maximo(item), Math.max(minimo(id, item), atual + n));
      campo.value = item.qtd;
      aoMudar();
    };
    const nota = el('p', { class: 'antes' });
    const menos = botao('−', somar(-1), { 'aria-label': `Menos ${item.nome}` });
    const confirmar = botao('', () => colocar(id));
    const no = el('div', { class: `quantidade coluna-${[...botoes.keys()].indexOf(id) % 3 + 1}`, role: 'group', 'aria-label': item.nome },
      el('div', { class: 'contador' }, menos, campo, botao('+', somar(1), { 'aria-label': `Mais ${item.nome}` })),
      nota,
      ATALHOS[item.tipo] && el('div', { class: 'mais' },
        ATALHOS[item.tipo].map((n) => botao(n === CAIXA ? `Caixa ${n}` : `+${n}`, somar(n), { 'aria-label': `${item.nome}: mais ${n}` }))),
      el('div', { class: 'decide' }, botao('Cancelar', () => { escolhas.delete(id); fechar(id); }, { class: 'texto' }), confirmar));
    return { item, no, campo, nota, menos, colocar: confirmar };
  }

  function abrir(id) {
    // Olhou e não mudou nada: não fica para trás.
    for (const outro of [...escolhas.keys()]) if (outro !== id && !solta(outro)) escolhas.delete(outro);
    if (id && !escolhas.has(id)) escolhas.set(id, escolhaDe(id));
    if (ativo !== id) segurarToqueDuplo();
    ativo = id;
    aoMudar();
  }

  function fechar(id) {
    const tinhaFoco = painel?.no.contains(document.activeElement);
    abrir(null);
    if (tinhaFoco) botoes.get(id)?.focus({ preventScroll: true });
  }

  function mudarItem(id) {
    abrir(id);
    // Em tela baixa, a quantidade vem por último: se não couberem os dois, é ela que fica à vista.
    botoes.get(id)?.scrollIntoView({ block: 'nearest' });
    painel?.no.scrollIntoView({ block: 'nearest' });
  }

  // Tocar só abre e fecha a quantidade. Quem põe na comanda é o Colocar, para um toque errado não lançar nada.
  const tocar = (id) => (ativo === id ? fechar(id) : mudarItem(id));

  const podeColocar = (id) => (solta(id) || sugerida(id)) && !impedimento(id, escolhas.get(id));

  function colocar(id) {
    if (!podeColocar(id)) {
      painel.campo.focus();
      return;
    }
    const item = escolhas.get(id);
    delete item.sugerida;
    escolhas.delete(id);
    itens.delete(id);
    // Voltou ao que a comanda já tinha: não há o que gravar.
    if (mudou(item)) itens.set(id, item);
    fechar(id);
  }

  // A linha continua no lugar por uns segundos, com o Desfazer: tirar o item errado também acontece.
  function tirar(id) {
    const item = itens.get(id);
    // Cada Tirar tem o próprio prazo: o de um que foi desfeito não leva o item embora.
    const vez = {};
    item.saiu = vez;
    escolhas.delete(id);
    if (ativo === id) ativo = null;
    setTimeout(() => {
      if (itens.get(id) !== item || item.saiu !== vez) return;
      const tinhaFoco = lista.querySelector(`[data-item="${CSS.escape(id)}"]`)?.contains(document.activeElement);
      itens.delete(id);
      desenharLista();
      // O Desfazer sumiu com a linha: o foco vai para a tecla do item, e não para o começo da página.
      if (tinhaFoco) botoes.get(id)?.focus({ preventScroll: true });
    }, DESFAZER_MS);
    mexerNaLista(id);
  }

  function devolver(id) {
    delete itens.get(id)?.saiu;
    escolhas.delete(id);
    mexerNaLista(id);
  }

  function mexerNaLista(id) {
    segurarToqueDuplo();
    const tinhaFoco = lista.contains(document.activeElement);
    aoMudar();
    if (tinhaFoco) lista.querySelector(`[data-item="${CSS.escape(id)}"] button:last-child`)?.focus({ preventScroll: true });
  }

  return {
    teclas,
    lista,
    desenhar,
    emOrdem,
    pendentes,
    soltas,
    temMudanca: () => pendentes().length > 0 || soltas().length > 0 || sugerida(ativo),
    mudaExistente: () => pendentes().some(([, i]) => i.base),

    // O que impede de enviar, nas palavras do botão. Sem nada faltando, devolve null.
    falta() {
      const campoDe = (id) => () => { abrir(id); return painel.campo; };
      const [deixada] = sugerida(ativo) ? [[ativo, escolhas.get(ativo)]] : soltas();
      if (deixada) {
        const [id, i] = deixada;
        const texto = impedimento(id, i);
        if (texto) return { texto, campo: campoDe(id) };
        return {
          texto: antes(id) ? `Falta mudar ${i.nome} para ${i.qtd}` : `Falta colocar ${i.qtd} de ${i.nome}`,
          campo: () => { mudarItem(id); return painel.colocar; },
        };
      }
      for (const [id, i] of pendentes()) {
        const texto = impedimento(id, i);
        if (texto) return { texto, campo: campoDe(id) };
      }
      if (pendentes().length) return null;
      const aberta = escolhas.get(ativo);
      if (!aberta) return { texto: 'Agora toque no que foi usado' };
      return { texto: aberta.base ? `Mude a quantidade de ${aberta.nome}` : `Falta a quantidade de ${aberta.nome}`, campo: campoDe(ativo) };
    },

    // Só a diferença: o que aumentou é lançamento novo; o que baixou sai dos lançamentos que já existem.
    lancamentos: () => pendentes().filter(([, i]) => i.qtd > (i.base ?? 0)).map(([itemId, i]) => ({
      id: i.lancamentoId, itemId, itemNome: catalogo().find((x) => x.id === itemId)?.nome ?? i.nome, qtd: i.qtd - (i.base ?? 0),
    })),
    ajustes: (lancados) => pendentes().filter(([, i]) => i.qtd < i.base)
      .flatMap(([itemId, i]) => planejarReducao(lancados.filter((l) => l.itemId === itemId), i.base - i.qtd)),
  };
}
