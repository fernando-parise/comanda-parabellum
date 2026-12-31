import { horaDe, inicioDoDia, somarItens, validarCliente } from './dominio.js';
import { botao, el, plural, quando, trocar } from './dom.js';
import { avisoDeSaida, ESPERA_MS } from './tela-instrutor.js';

const DESTAQUE_MS = 60000;
const RITMO_MS = 15000;
// Item preso num celular pode chegar dias depois da cobrança, e a recepção precisa saber que ela existiu.
const DIAS_DE_COBRADAS = 7;
// Tempo do aviso "Cobrança feita" com o Desfazer à mão; depois disso, ele continua em Cobradas hoje.
const AVISO_MS = 120000;
const MUDOU = 'A comanda mudou. Confira de novo.';

const emFrase = (itens) => {
  const partes = itens.map((i) => `${i.nome} ${i.qtd}`);
  return partes.length > 1 ? `${partes.slice(0, -1).join(', ')} e ${partes.at(-1)}` : partes[0];
};

export function montarRecepcao(raiz, { banco, saida, rascunhos, usuario, agora = () => new Date(), aoLancar, aoSair }) {
  const st = {
    abertas: [], cobradas: [], itens: [], doCache: true, carregou: false, fila: saida.listar(),
    aba: 'abertas', aviso: '', saindo: false, dia: inicioDoDia(agora()),
    prontoEm: 0, semAcesso: false, confirmando: null, cobrado: null, cancelando: null, desfazendo: null, corrigindo: null,
    recados: new Map(), recolhidos: new Set(), vistos: new Map(),
  };
  let encerrada = false;
  const semConexao = () => st.doCache || !navigator.onLine;

  const barra = el('div', { class: 'barra' });
  const avisos = el('div', { class: 'avisos' });
  const lista = el('div', { class: 'comandas' });
  const vazio = el('p', { class: 'vazio' });
  raiz.replaceChildren(barra, el('div', { class: 'corpo' }, avisos, lista, vazio));

  // ---------- Partes comuns ----------

  function agir(mudanca) {
    mudanca();
    desenhar();
  }

  // A confirmação nasce travada por um instante: um clique duplo não confirma o que ninguém leu.
  function pedirConfirmacao(mudanca) {
    st.prontoEm = Date.now() + ESPERA_MS;
    setTimeout(desenhar, ESPERA_MS + 10);
    agir(mudanca);
  }
  const cedo = () => Date.now() < st.prontoEm;
  const cobradasHoje = () => st.cobradas.filter((c) => c.cobradoEm >= st.dia);

  const totais = (lancamentos) => el('div', { class: 'totais' },
    somarItens(lancamentos, st.itens).map((i) => el('span', { class: 'total' }, `${i.nome} `, el('b', {}, String(i.qtd)))));

  // Um cartão por comanda, mantido entre atualizações, para não perder foco nem o toque em andamento.
  const cartoes = new Map();
  function desenharCartoes(dados, chave, montar) {
    const usados = new Set();
    let cursor = lista.firstChild;
    for (const d of dados) {
      const id = `${st.aba}:${d[chave]}`;
      usados.add(id);
      if (!cartoes.has(id)) cartoes.set(id, el('article', { class: 'comanda' }));
      const cartao = cartoes.get(id);
      montar(cartao, d);
      if (cartao === cursor) cursor = cursor.nextSibling;
      else lista.insertBefore(cartao, cursor);
    }
    for (const [id, cartao] of cartoes) {
      if (!usados.has(id)) {
        cartao.remove();
        cartoes.delete(id);
      }
    }
  }

  // ---------- Abertas ----------

  function conferirCongelada() {
    // Sem acesso, a lista some da tela: isso não quer dizer que cobraram ou apagaram.
    if (st.semAcesso) return;
    const abertas = new Set(st.abertas.map((a) => a.comandaId));
    for (const id of st.recados.keys()) if (!abertas.has(id)) st.recados.delete(id);
    const c = st.confirmando;
    if (!c || c.gravando) return;
    if (!abertas.has(c.comandaId)) {
      st.aviso = `A comanda de ${c.cliente} foi cobrada ou apagada em outro aparelho.`;
      st.confirmando = null;
      return;
    }
    const atuais = new Set(st.abertas.find((a) => a.comandaId === c.comandaId)?.lancamentos.map((l) => l.id));
    if (c.lancamentos.every((l) => atuais.has(l.id))) return;
    st.recados.set(c.comandaId, MUDOU);
    st.confirmando = null;
  }

  // Sem o cartão na tela, o recado iria junto: aí o erro vai para o topo.
  function avisarFalha(c, texto) {
    if (st.abertas.some((a) => a.comandaId === c.comandaId)) st.recados.set(c.comandaId, texto);
    else st.aviso = `${c.cliente}: ${texto}`;
  }

  async function cobrar(c) {
    agir(() => { c.gravando = true; });
    try {
      const cobrancaId = await banco.cobrar(c.lancamentos.map((l) => l.id));
      st.cobrado = { cobrancaId, cliente: c.cliente, em: agora() };
    } catch (e) {
      avisarFalha(c, e.message);
    }
    agir(() => { if (st.confirmando === c) st.confirmando = null; });
  }

  // Só o que estava na tela quando a confirmação abriu; o que chega depois fica.
  async function apagarComanda(c) {
    agir(() => { c.gravando = true; });
    const r = await Promise.allSettled(c.lancamentos.map((l) => banco.cancelar(l.id, { enviado: Boolean(l.recebidoEm) })));
    const falhas = r.filter((x) => x.status === 'rejected');
    if (falhas.length) avisarFalha(c, `${falhas.length === r.length ? 'Nada' : 'Nem tudo'} foi apagado. ${falhas[0].reason.message}`);
    agir(() => { if (st.confirmando === c) st.confirmando = null; });
  }

  function confirmarComanda(comandaId, acao) {
    pedirConfirmacao(() => {
      const atual = st.abertas.find((x) => x.comandaId === comandaId);
      st.recados.delete(comandaId);
      Object.assign(st, { aviso: '', cancelando: null });
      if (atual) st.confirmando = { acao, comandaId, cliente: atual.cliente, lancamentos: atual.lancamentos, gravando: false };
    });
  }

  function perguntaDaComanda(a, c) {
    const apagar = c.acao === 'apagar';
    const n = c.lancamentos.length;
    return el('div', { class: 'nota' },
      el('p', { class: 'pergunta' }, apagar
        ? `Apagar ${plural(n, 'item', 'itens')} de ${c.cliente}? ${n === 1 ? 'Ele não será cobrado.' : 'Eles não serão cobrados.'}`
        : `Já cobrou de ${c.cliente}: ${emFrase(somarItens(c.lancamentos, st.itens))}?`),
      a.lancamentos.some((l) => !c.lancamentos.some((x) => x.id === l.id)) && el('p', {}, 'Chegou item novo, que continua aberto.'),
      el('div', { class: 'botoes' },
        botao(apagar ? 'Não' : 'Ainda não', () => agir(() => { st.confirmando = null; }), { disabled: c.gravando }),
        botao(apagar ? 'Apagar tudo' : 'Sim, está cobrado', () => (apagar ? apagarComanda(c) : cobrar(c)), {
          class: apagar ? 'apagar mesmo' : 'acao', disabled: c.gravando || cedo() || semConexao(),
        })));
  }

  function cancelar(l) {
    banco.cancelar(l.id, { enviado: Boolean(l.recebidoEm) }).catch((e) => agir(() => st.recados.set(l.comandaId, e.message)));
    agir(() => { st.cancelando = null; });
  }

  function formularioDeNome(a) {
    const campo = el('input', { maxlength: 60, autocomplete: 'off', value: a.cliente });
    const erro = el('p', { role: 'alert' });
    const form = el('form', { class: 'nota', novalidate: true },
      el('label', {}, 'Nome do cliente', campo), erro,
      el('div', { class: 'botoes' },
        botao('Voltar', () => agir(() => { st.corrigindo = null; })),
        el('button', { type: 'submit', class: 'acao' }, 'Salvar')));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const v = validarCliente(campo.value);
      if (!v.ok) {
        erro.textContent = v.erro;
        return;
      }
      banco.corrigirNome(a.comandaId, v.valor).catch((x) => agir(() => st.recados.set(a.comandaId, x.message)));
      agir(() => { st.corrigindo = null; });
    });
    return { form, campo };
  }

  function linhaDeLancamento(l) {
    const outroDia = l.recebidoEm && l.criadoEm.toDateString() !== l.recebidoEm.toDateString();
    return el('li', { class: 'lancado', 'data-id': l.id },
      el('span', {}, `${l.itemNome} ${l.qtd} `, el('span', { class: 'fraco' }, `${l.autorNome} ${quando(horaDe(l), agora())}${outroDia ? `, lançado em ${quando(l.criadoEm, l.recebidoEm)}` : ''}`)),
      el('span', { class: 'botoes' }, st.cancelando === l.id
        ? [botao('Não', () => agir(() => { st.cancelando = null; })), botao('Apagar mesmo', () => cancelar(l), { class: 'apagar mesmo', disabled: cedo() || semConexao() })]
        : botao('Apagar', () => pedirConfirmacao(() => { st.cancelando = l.id; }), { class: 'apagar', disabled: semConexao() })));
  }

  function detalhesDe(a) {
    const d = el('details', { open: !st.recolhidos.has(a.comandaId) },
      el('summary', {}, 'Lançamentos'), el('ul', {}, a.lancamentos.map(linhaDeLancamento)));
    d.addEventListener('toggle', () => (d.open ? st.recolhidos.delete(a.comandaId) : st.recolhidos.add(a.comandaId)));
    return d;
  }

  function montarAberta(cartao, a) {
    cartao.setAttribute('aria-label', a.cliente);
    const limite = agora().getTime() - DESTAQUE_MS;
    const nova = a.lancamentos.some((l) => st.vistos.get(l.id) > limite);
    cartao.classList.toggle('nova', nova);
    cartao.classList.toggle('confirmando', st.confirmando?.comandaId === a.comandaId);
    if (st.corrigindo?.comandaId === a.comandaId) {
      if (!cartao.contains(st.corrigindo.form)) {
        cartao.replaceChildren(st.corrigindo.form);
        st.corrigindo.campo.focus();
      }
      return;
    }

    const c = st.confirmando?.comandaId === a.comandaId ? st.confirmando : null;
    const jaCobrada = st.cobradas.find((x) => x.comandaId === a.comandaId);
    const recado = st.recados.get(a.comandaId);
    trocar(cartao,
      el('div', { class: 'topo' },
        el('h3', {}, a.cliente), nova && !c && el('span', { class: 'selo' }, 'Item novo'),
        el('span', { class: 'fraco' }, `último item ${quando(a.ultimoEm, agora())}`)),
      a.repetida && el('p', { class: 'nota' }, 'Há outra comanda com este nome.'),
      jaCobrada && !c && el('p', { class: 'fraco' }, `Já cobrada ${jaCobrada.cobradoEm >= st.dia ? 'às' : 'em'} ${quando(jaCobrada.cobradoEm, agora())}. Estes itens chegaram depois.`),
      recado && el('p', { class: 'nota alerta', role: 'alert' }, recado),
      el('div', { class: 'valor' }, totais(c ? c.lancamentos : a.lancamentos),
        !c && botao('Cobrar', () => confirmarComanda(a.comandaId, 'cobrar'), { class: 'acao cobrar', disabled: semConexao() })),
      c
        ? perguntaDaComanda(a, c)
        : [detalhesDe(a), el('div', { class: 'botoes' },
            botao('Corrigir nome', () => agir(() => { st.corrigindo = { comandaId: a.comandaId, ...formularioDeNome(a) }; }), { class: 'texto' }),
            botao('Apagar comanda', () => confirmarComanda(a.comandaId, 'apagar'), { class: 'apagar', disabled: semConexao() }))]);
  }

  // ---------- Cobradas hoje ----------

  async function desfazer(cobrancaId) {
    agir(() => {
      Object.assign(st, { desfazendo: null, aviso: '' });
      if (st.cobrado?.cobrancaId === cobrancaId) st.cobrado = null;
    });
    try {
      await banco.desfazer(cobrancaId);
    } catch (e) {
      agir(() => { st.aviso = e.message; });
    }
  }

  function montarCobrada(cartao, c) {
    cartao.setAttribute('aria-label', c.cliente);
    trocar(cartao,
      el('div', { class: 'topo' }, el('h3', {}, c.cliente), el('span', { class: 'fraco' }, `Cobrada às ${quando(c.cobradoEm, agora())}`)),
      totais(c.lancamentos),
      botoesDeDesfazer(c.cobrancaId));
  }

  const botoesDeDesfazer = (id) => el('div', { class: 'botoes', 'data-id': id }, st.desfazendo === id
    ? [botao('Não', () => agir(() => { st.desfazendo = null; })), botao('Desfazer mesmo', () => desfazer(id), { disabled: cedo() || semConexao() })]
    : botao('Desfazer', () => pedirConfirmacao(() => { st.desfazendo = id; }), { disabled: semConexao() }));

  function avisoDeCobrado() {
    const c = st.cobrado;
    if (!c) return null;
    if (st.cobradas.some((x) => x.cobrancaId === c.cobrancaId)) c.visto = true;
    // Sumiu das cobradas: outro aparelho desfez.
    else if (c.visto) st.cobrado = null;
    if (agora() - c.em > AVISO_MS && st.desfazendo !== c.cobrancaId) st.cobrado = null;
    return st.cobrado && el('div', { class: 'enviado', role: 'status' },
      el('b', {}, `Cobrança de ${c.cliente} feita às ${quando(c.em, agora())}`), botoesDeDesfazer(c.cobrancaId));
  }

  // ---------- Tela ----------

  function desenhar() {
    if (encerrada) return;
    conferirCongelada();
    const abertas = st.aba === 'abertas';
    const hoje = cobradasHoje();
    const naTela = abertas ? st.abertas : hoje;
    const aba = (nome, texto) => botao(texto, () => agir(() => {
      Object.assign(st, { aba: nome, desfazendo: null, cancelando: null });
      if (!st.confirmando?.gravando) st.confirmando = null;
    }), { 'aria-pressed': st.aba === nome });
    trocar(barra,
      el('h2', {}, 'Caixa'),
      aba('abertas', `Para cobrar ${st.abertas.length}`), aba('cobradas', `Cobradas hoje ${hoje.length}`),
      botao('Lançar item', aoLancar),
      botao('Sair', () => (st.fila.length || rascunhos.listar().length ? agir(() => { st.saindo = true; }) : aoSair()), { class: 'texto' }));

    const recusados = st.fila.filter((e) => e.estado === 'recusado').length;
    const comecadas = rascunhos.listar();
    trocar(avisos,
      st.saindo && st.fila.length + comecadas.length > 0 && avisoDeSaida(st.fila, comecadas, () => agir(() => { st.saindo = false; }), aoSair),
      (!navigator.onLine || (st.carregou && st.doCache)) && el('p', { class: 'nota alerta', role: 'status' }, 'Sem conexão. A tela pode estar desatualizada.'),
      st.aviso && el('p', { class: 'nota alerta', role: 'alert' }, st.aviso),
      abertas && avisoDeCobrado(),
      comecadas.length > 0 && el('p', { class: 'nota alerta' }, `${plural(comecadas.length, 'comanda começada não foi enviada', 'comandas começadas não foram enviadas')}. Abra Lançar item para continuar.`),
      recusados > 0 && el('p', { class: 'nota alerta' }, `${plural(recusados, 'envio recusado', 'envios recusados')}. Abra Lançar item para resolver.`));

    desenharCartoes(naTela, abertas ? 'comandaId' : 'cobrancaId', abertas ? montarAberta : montarCobrada);
    vazio.hidden = naTela.length > 0;
    if (st.semAcesso) vazio.textContent = 'As comandas voltam a aparecer quando o acesso voltar.';
    else if (!st.carregou) vazio.textContent = navigator.onLine ? 'Carregando comandas.' : 'As comandas aparecem quando a conexão voltar.';
    else vazio.textContent = abertas ? 'Nada para cobrar.' : 'Nenhuma cobrança hoje.';
  }

  function anotarNovos(abertas, doCache) {
    const ids = new Set(abertas.flatMap((a) => a.lancamentos.map((l) => l.id)));
    for (const id of ids) if (!st.vistos.has(id)) st.vistos.set(id, st.carregou ? agora().getTime() : 0);
    for (const id of st.vistos.keys()) if (!ids.has(id)) st.vistos.delete(id);
    if (!doCache) st.carregou = true;
  }

  const aoFalhar = (e) => agir(() => {
    if (e.code === 'sem-acesso') st.semAcesso = true;
    else st.aviso = 'Não foi possível atualizar as comandas. Recarregue a página.';
  });
  function observarDia() {
    const desde = new Date(st.dia);
    desde.setDate(desde.getDate() - DIAS_DE_COBRADAS);
    return banco.observarCobradas(desde, (cobradas) => agir(() => { st.cobradas = cobradas; }), aoFalhar, st.dia);
  }

  let encerrarDia = observarDia();
  const encerrar = [
    banco.observarItens((itens) => agir(() => { st.itens = itens; }), aoFalhar),
    banco.observarAbertas(({ abertas, doCache }) => agir(() => {
      anotarNovos(abertas, doCache);
      Object.assign(st, { abertas, doCache, semAcesso: st.semAcesso && doCache });
    }), aoFalhar),
    saida.observar((fila) => agir(() => { st.fila = fila; })),
  ];
  const relogio = setInterval(() => {
    const hoje = inicioDoDia(agora());
    if (hoje.getTime() !== st.dia.getTime()) {
      encerrarDia();
      Object.assign(st, { dia: hoje, desfazendo: null });
      encerrarDia = observarDia();
    }
    desenhar();
  }, RITMO_MS);
  window.addEventListener('online', desenhar);
  window.addEventListener('offline', desenhar);

  return () => {
    encerrada = true;
    encerrar.forEach((f) => f());
    encerrarDia();
    clearInterval(relogio);
    window.removeEventListener('online', desenhar);
    window.removeEventListener('offline', desenhar);
  };
}
