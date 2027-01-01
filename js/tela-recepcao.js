import { caixinha, icone } from './arte.js';
import { criarBusca } from './busca.js';
import { ABRINDO_MS, criarCadeados, linhaPresa, notaPresa } from './cadeado.js';
import { horaDe, inicioDoDia, somarItens, validarCliente } from './dominio.js';
import { botao, el, ESPERA_MS, plural, quando, segurarToqueDuplo, trocar, vigiarToques } from './dom.js';
import { listaDeLancados, mudancaDe } from './lancados.js';
import { comEra, criarMontagem, resumo } from './montagem.js';
import { quantosNoRascunho } from './rascunho.js';
import { avisoDeSaida } from './tela-instrutor.js';

const DESTAQUE_MS = 60000;
const RITMO_MS = 15000;
// Item preso num celular pode chegar dias depois da cobrança, e a recepção precisa saber que ela existiu.
const DIAS_DE_COBRADAS = 7;
// Tempo do aviso "Cobrança feita" com o Desfazer à mão; depois disso, ele continua em Cobradas hoje.
const AVISO_MS = 120000;
// Ninguém mexendo na comanda que este caixa segura: solta, para não prender os outros aparelhos.
const PARADA_MS = 180000;
// Sem largura para as duas coisas, a comanda aberta cobre a tela. Com largura, uma fica sempre à vista ao lado da lista.
const TELA_ESTREITA = '(max-width:1023px)';
const MUDOU = 'A comanda mudou. Confira de novo.';
const ESPERE = 'Espere terminar de gravar.';

const emFrase = (itens) => {
  const partes = itens.map((i) => `${i.nome} ${i.qtd}`);
  return partes.length > 1 ? `${partes.slice(0, -1).join(', ')} e ${partes.at(-1)}` : partes[0];
};

export function montarRecepcao(raiz, { banco, saida, rascunhos, usuario, agora = () => new Date(), aoLancar, aoVerPendentes, aoSair, destaque = null }) {
  const st = {
    abertas: [], cobradas: [], itens: [], doCache: true, carregou: false, fila: saida.listar(),
    aba: 'abertas', aviso: '', saindo: false, dia: inicioDoDia(agora()),
    prontoEm: 0, semAcesso: false, confirmando: null, cobrado: null, cancelando: null, desfazendo: null, corrigindo: null,
    recados: new Map(), vistos: new Map(), ampliada: null, ultima: destaque, trocada: false, fechadaPorTempo: '',
  };
  const inicio = agora().getTime();
  let encerrada = false;
  const estreita = window.matchMedia(TELA_ESTREITA);
  const semConexao = () => st.doCache || !navigator.onLine;

  const barra = el('div', { class: 'barra' });
  const avisos = el('div', { class: 'avisos' });
  const lista = el('div', { class: 'comandas' });
  const vazio = el('p', { class: 'vazio' });
  const busca = criarBusca(banco);
  const cadeados = criarCadeados();
  const alto = el('div', { class: 'alto' }, barra, busca.no);
  const corpo = el('div', { class: 'corpo' }, avisos, lista, vazio);
  const mesa = el('div', { class: 'mesa' }, corpo);
  raiz.replaceChildren(alto, mesa);
  vigiarToques(raiz);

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
  const largarPergunta = () => { if (!st.confirmando?.gravando) st.confirmando = null; };
  const cobradasHoje = () => st.cobradas.filter((c) => c.cobradoEm >= st.dia);

  const totais = (lancamentos, comCaixinha) => el('div', { class: 'totais' },
    somarItens(lancamentos, st.itens).map((i) => el('span', { class: 'total' }, comCaixinha && caixinha(i.itemId), `${i.nome} `, el('b', {}, String(i.qtd)))));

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
    if (st.semAcesso) {
      if (st.ampliada && !st.abertas.length) fecharAmpliada();
      return;
    }
    const abertas = new Set(st.abertas.map((a) => a.comandaId));
    for (const id of st.recados.keys()) if (!abertas.has(id)) st.recados.delete(id);
    const c = st.confirmando;
    if (st.ampliada && !abertas.has(st.ampliada.comandaId)) {
      // Quem cobrou ou apagou daqui já sabe; só avisa quando foi outro aparelho.
      if (!c?.gravando && !st.ampliada.apagando) st.aviso = `A comanda de ${st.ampliada.cliente} foi cobrada ou apagada em outro aparelho.`;
      fecharAmpliada();
      st.trocada = true;
    }
    if (!c) return;
    const atual = st.abertas.find((a) => a.comandaId === c.comandaId);
    // O nome pode chegar depois do toque, com a pergunta já aberta.
    if (atual) c.cliente = atual.cliente;
    if (!st.confirmando || c.gravando) return;
    if (atual?.ocupada) {
      st.confirmando = null;
      return;
    }
    const atuais = new Map(atual?.lancamentos.map((l) => [l.id, l.qtd]));
    if (c.lancamentos.every((l) => atuais.get(l.id) === l.qtd)) return;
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
      const cobrancaId = await banco.cobrar(c.lancamentos.map((l) => l.id), c.lancamentos.map((l) => l.qtd));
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
    if (gravando()) {
      agir(() => { st.ampliada.erro = ESPERE; });
      return;
    }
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
    return [
      el('p', { class: 'pergunta' }, apagar
        ? `Apagar ${plural(n, 'item', 'itens')} de ${c.cliente}? ${n === 1 ? 'Ele não será cobrado.' : 'Eles não serão cobrados.'}`
        : `Já cobrou de ${c.cliente}: ${emFrase(somarItens(c.lancamentos, st.itens))}?`),
      a.lancamentos.some((l) => !c.lancamentos.some((x) => x.id === l.id)) && el('p', {}, 'Chegou item novo, que continua aberto.'),
      el('div', { class: 'botoes' },
        botao(apagar ? 'Não' : 'Ainda não', () => agir(() => { st.confirmando = null; }), { disabled: c.gravando }),
        botao(apagar ? 'Apagar tudo' : 'Sim, está cobrado', () => (apagar ? apagarComanda(c) : cobrar(c)), {
          class: apagar ? 'apagar mesmo' : 'acao', disabled: c.gravando || cedo() || semConexao(),
        })),
    ];
  }

  function cancelar(l) {
    const { ampliada } = st;
    ampliada.apagando = true;
    banco.cancelar(l.id, { enviado: Boolean(l.recebidoEm) })
      .catch((e) => agir(() => st.recados.set(l.comandaId, e.message)))
      .finally(() => agir(() => { ampliada.apagando = false; }));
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

  function detalheDoLancamento(l) {
    const outroDia = l.recebidoEm && l.criadoEm.toDateString() !== l.recebidoEm.toDateString();
    return `${l.autorNome} ${quando(horaDe(l), agora())}${outroDia ? `, lançado em ${quando(l.criadoEm, l.recebidoEm)}` : ''}${l.recebidoEm ? '' : ' · aguardando envio'}${mudancaDe(l)}`;
  }

  const acoesDoLancamento = (l) => (st.cancelando === l.id
    ? [botao('Não', () => agir(() => { st.cancelando = null; })), botao('Apagar mesmo', () => cancelar(l), { class: 'apagar mesmo', disabled: cedo() || semConexao() })]
    : botao('Apagar', () => pedirConfirmacao(() => { st.cancelando = l.id; }), { class: 'apagar', disabled: semConexao() }));

  const perguntaAberta = (a) => (st.confirmando?.comandaId === a.comandaId ? st.confirmando : null);
  const temNovo = (a) => a.lancamentos.some((l) => st.vistos.get(l.id) > agora().getTime() - DESTAQUE_MS);
  const rascunhoDe = (comandaId) => rascunhos.listar().find((r) => !r.nova && r.comandaId === comandaId);

  function recadosDaComanda(a) {
    const jaCobrada = st.cobradas.find((x) => x.comandaId === a.comandaId);
    const recado = st.recados.get(a.comandaId);
    return [
      a.repetida && el('p', { class: 'nota' }, 'Há outra comanda com este nome.'),
      jaCobrada && el('p', { class: 'fraco' }, `Já cobrada ${jaCobrada.cobradoEm >= st.dia ? 'às' : 'em'} ${quando(jaCobrada.cobradoEm, agora())}. Estes itens chegaram depois.`),
      recado && el('p', { class: 'nota alerta', role: 'alert' }, recado),
    ];
  }

  // O cartão mostra o bastante para achar a comanda; tocar em qualquer parte dele abre a comanda maior.
  function montarAberta(cartao, a) {
    const novo = temNovo(a);
    const rascunho = rascunhoDe(a.comandaId);
    const preso = cadeados.de(a);
    cartao.setAttribute('aria-label', a.cliente);
    cartao.classList.add('abre');
    const escolhida = st.ampliada?.comandaId === a.comandaId;
    cartao.classList.toggle('aberta', escolhida);
    cartao.setAttribute('aria-current', String(escolhida));
    cartao.classList.toggle('nova', novo);
    cartao.classList.toggle('recente', a.comandaId === destaque && agora().getTime() - inicio < DESTAQUE_MS);
    trocar(cartao,
      el('h3', {}, botao(a.cliente, () => ampliar(a.comandaId), { class: 'abrir', 'aria-label': `Abrir comanda de ${a.cliente}` })),
      el('p', { class: 'fraco' }, novo && [el('span', { class: 'selo' }, 'Item novo'), ' '], `último item ${quando(a.ultimoEm, agora())}`),
      preso && linhaPresa('p', 'nota alerta', preso),
      recadosDaComanda(a),
      rascunho && el('p', { class: 'nota alerta' }, `${plural(quantosNoRascunho(rascunho), 'item mudado não foi salvo', 'itens mudados não foram salvos')}.`),
      totais(a.lancamentos));
  }

  // ---------- Comanda aberta ao lado ----------

  const gravando = () => Boolean(st.confirmando?.gravando || st.ampliada?.apagando);

  // Uma por vez: abrir outra fecha e solta a anterior.
  function ampliar(comandaId) {
    if (st.ampliada?.comandaId === comandaId) {
      segurar();
      st.ampliada.partes.sair.focus({ preventScroll: true });
      return;
    }
    const a = st.abertas.find((x) => x.comandaId === comandaId);
    if (!a) return;
    if (st.ampliada && gravando()) {
      agir(() => { st.ampliada.erro = ESPERE; });
      return;
    }
    if (st.ampliada) fecharAmpliada();
    segurarToqueDuplo();
    st.fechadaPorTempo = '';
    montarAmpliada(a);
    segurar();
    st.ampliada.dialogo.show();
    desenhar();
    // As colunas mudaram de lugar: a comanda escolhida continua à vista.
    cartoes.get(`abertas:${comandaId}`)?.scrollIntoView({ block: 'nearest' });
  }

  // Com largura, sempre há uma comanda à vista. Ela só aparece: não prende os outros aparelhos nem puxa o foco.
  function manterUmaAVista() {
    if (estreita.matches) {
      const digitando = st.corrigindo && st.corrigindo.campo.value !== st.ampliada?.cliente;
      if (st.ampliada && !st.ampliada.segurando && !digitando) fecharAmpliada();
      st.trocada = false;
      return;
    }
    if (st.ampliada || st.aba !== 'abertas' || !st.abertas.length) return;
    montarAmpliada(st.abertas.find((a) => a.comandaId === st.ultima) ?? st.abertas[0]);
    const { dialogo } = st.ampliada;
    dialogo.setAttribute('open', '');
    // Entrou no lugar de outra que sumiu: o toque que já vinha para a outra não pode cair nesta.
    if (!st.trocada) return;
    st.trocada = false;
    dialogo.inert = true;
    setTimeout(() => { dialogo.inert = false; }, ESPERA_MS);
  }

  function montarAmpliada(a) {
    const partes = {
      nome: el('h2'), hora: el('span', { class: 'fraco' }), conta: el('section', { class: 'conta' }), lancados: el('section', { class: 'lancados' }),
      incluir: el('section', { class: 'incluir', 'aria-label': 'Incluir ou mudar itens' }), incluido: el('div'), resto: el('div', { class: 'botoes resto' }),
      erro: el('p', { role: 'alert' }), acao: el('div', { class: 'passo' }), sair: botao('', sairDaComanda),
    };
    partes.pe = el('div', { class: 'pe' }, partes.erro, partes.acao);
    const dialogo = el('dialog', { class: 'comanda ampliada', closedby: 'closerequest' },
      el('div', { class: 'cabeca' }, partes.nome, partes.hora, partes.sair),
      el('div', { class: 'miolo' }, partes.conta, partes.lancados, partes.incluir, partes.resto),
      partes.pe);
    st.ampliada = { comandaId: a.comandaId, cliente: a.cliente, dialogo, partes, segurando: false, erro: '', incluido: '', apagando: false, soma: null, usadaEm: 0 };
    st.ultima = a.comandaId;
    montarInclusao();
    desenharSaida();

    const { ampliada } = st;
    // Rolagem não conta: o navegador também rola sozinho quando um aviso aparece.
    for (const tipo of ['pointerdown', 'keydown', 'input', 'wheel']) {
      dialogo.addEventListener(tipo, () => { ampliada.usadaEm = agora().getTime(); }, { capture: true, passive: true });
    }
    // Quem mexe segura a comanda. Rolar ou passar com o Tab é só olhar.
    for (const tipo of ['click', 'input']) dialogo.addEventListener(tipo, segurar, true);
    dialogo.addEventListener('close', () => {
      if (st.ampliada?.dialogo === dialogo) agir(fecharAmpliada);
    });
    mesa.append(dialogo);
  }

  function segurar() {
    const { ampliada } = st;
    ampliada.usadaEm = agora().getTime();
    if (ampliada.segurando) return;
    ampliada.segurando = true;
    banco.ocupar?.(ampliada.comandaId);
    desenharSaida();
  }

  // Em tela larga a comanda continua à vista, e sair dela é liberar para os outros aparelhos.
  function desenharSaida() {
    const { comandaId, segurando, dialogo, partes: { sair } } = st.ampliada;
    trocar(sair, estreita.matches ? [icone('fecha'), 'Fechar'] : 'Liberar');
    sair.className = estreita.matches ? 'texto' : 'liberar';
    // Presa por outro aparelho, a comanda não está com este caixa: não há o que liberar.
    const presa = st.abertas.find((x) => x.comandaId === comandaId)?.ocupada;
    sair.classList.toggle('guardado', !estreita.matches && !(segurando && banco.soltar && !presa));
    // Com largura, o Esc do navegador não fecha: quem trata é o aoTeclar.
    dialogo.setAttribute('closedby', estreita.matches ? 'closerequest' : 'none');
  }

  // Fechar em tela larga é liberar: a mesma comanda volta logo em seguida, só à vista e sem pergunta aberta.
  function sairDaComanda() {
    const { dialogo, comandaId } = st.ampliada;
    if (!estreita.matches && gravando()) {
      agir(() => { st.ampliada.erro = ESPERE; });
      return;
    }
    const tinhaFoco = dialogo.contains(document.activeElement);
    agir(fecharAmpliada);
    if (tinhaFoco) cartoes.get(`abertas:${comandaId}`)?.querySelector('.abrir')?.focus({ preventScroll: true });
  }

  function fecharAmpliada() {
    const { dialogo, comandaId, segurando } = st.ampliada;
    st.ampliada = null;
    segurarToqueDuplo();
    if (segurando) banco.soltar?.(comandaId);
    largarPergunta();
    Object.assign(st, { cancelando: null, corrigindo: null });
    // Parte inerte não recebe o foco de volta.
    taparFundo(false);
    dialogo.close();
    dialogo.remove();
  }

  function aoTeclar(e) {
    if (e.key === 'Escape' && st.ampliada?.segurando) sairDaComanda();
  }

  // O que foi escolhido e não salvo fica guardado, como ao fechar na mão. Nome sendo corrigido não fica: aí espera.
  function fecharSeParada() {
    const { ampliada } = st;
    if (!ampliada?.segurando || gravando() || agora() - ampliada.usadaEm < PARADA_MS) return;
    if (st.corrigindo && st.corrigindo.campo.value !== ampliada.cliente) {
      if (!estreita.matches) {
        ampliada.segurando = false;
        banco.soltar?.(ampliada.comandaId);
      }
      return;
    }
    if (estreita.matches) st.fechadaPorTempo = `A comanda de ${ampliada.cliente} foi fechada por falta de uso.`;
    fecharAmpliada();
  }

  // Os mesmos botões de quem lança. O que foi escolhido e não incluído volta quando a comanda é aberta de novo.
  function montarInclusao() {
    const { ampliada } = st;
    const rascunho = rascunhoDe(ampliada.comandaId);
    const itens = new Map(rascunho?.itens);
    const escolhas = new Map(rascunho?.escolhas);
    ampliada.envioId = rascunho?.id ?? banco.novoId();
    ampliada.montagem = criarMontagem({
      catalogo: () => st.itens,
      novoId: banco.novoId,
      titulo: () => 'Escolhido agora',
      marca: 'Falta salvar',
      jaTem: (itemId) => {
        const aberta = st.abertas.find((x) => x.comandaId === ampliada.comandaId);
        if (!banco.ajustar) return { total: 0, fixo: 0 };
        // O próprio envio já aparece no total: contar de novo dobraria a mudança.
        if (ampliada.enviando) return null;
        return aberta ? { total: aberta.lancamentos.filter((l) => l.itemId === itemId).reduce((s, l) => s + l.qtd, 0), fixo: 0 } : null;
      },
      podeBaixar: () => !semConexao(),
      aoMudar: () => {
        rascunhos.acompanhar({ id: ampliada.envioId, comandaId: ampliada.comandaId, nova: false, cliente: ampliada.cliente, outra: false, itens: ampliada.montagem.pendentes(), escolhas: ampliada.montagem.soltas() });
        Object.assign(ampliada, { erro: '', incluido: '' });
        desenhar();
      },
      itens,
      escolhas,
    });
    const { incluir: secao, incluido } = ampliada.partes;
    secao.replaceChildren(el('h3', {}, 'Incluir ou mudar itens'), ampliada.montagem.teclas, incluido, ampliada.montagem.lista);
  }

  function incluir() {
    const { ampliada } = st;
    const { montagem, envioId, comandaId, cliente } = ampliada;
    const falta = montagem.falta();
    if (falta) {
      falta.campo?.().focus();
      return;
    }
    ampliada.enviando = true;
    const ajustes = montagem.ajustes(st.abertas.find((a) => a.comandaId === comandaId)?.lancamentos ?? []);
    try {
      const envio = { id: envioId, comandaId, cliente: null, rotulo: cliente, criadoEm: new Date().toISOString(), lancamentos: montagem.lancamentos() };
      if (ajustes.length) {
        banco.ajustar(envio, ajustes).catch((e) => agir(() => {
          ampliada.incluido = '';
          avisarFalha({ comandaId, cliente }, `A quantidade não foi baixada. ${e.message}`);
        }));
      } else banco.enviar(envio);
    } catch (e) {
      agir(() => Object.assign(ampliada, { erro: e.message, enviando: false }));
      return;
    }
    rascunhos.apagar(envioId);
    Object.assign(ampliada, { erro: '', incluido: `${montagem.mudaExistente() ? 'Salvo' : 'Incluído'}: ${montagem.emOrdem().map((i) => `${i.nome} ${comEra(i)}`).join(' · ')}` });
    ampliada.enviando = false;
    // O Cobrar aparece no lugar deste botão.
    segurarToqueDuplo();
    const noBotao = ampliada.partes.acao.contains(document.activeElement);
    montarInclusao();
    desenhar();
    if (noBotao) ampliada.partes.acao.querySelector('button')?.focus();
  }

  function desenharAmpliada() {
    const { ampliada } = st;
    const a = ampliada && st.abertas.find((x) => x.comandaId === ampliada.comandaId);
    if (!a) return;
    const { dialogo, partes, montagem } = ampliada;
    const c = perguntaAberta(a);
    const corrigindo = st.corrigindo?.comandaId === a.comandaId ? st.corrigindo : null;
    ampliada.cliente = a.cliente;
    desenharSaida();
    dialogo.setAttribute('aria-label', a.cliente);
    partes.nome.textContent = a.cliente;
    partes.hora.textContent = `último item ${quando(a.ultimoEm, agora())}`;
    // Com uma pergunta aberta, só ela responde.
    const preso = cadeados.de(a);
    const parada = Boolean(c || corrigindo || preso);
    for (const parte of [partes.incluir, partes.lancados, partes.resto]) parte.inert = parada;
    for (const parte of [partes.incluir, partes.resto]) parte.hidden = parada;
    partes.lancados.hidden = Boolean(c || corrigindo);

    if (corrigindo) {
      if (!partes.conta.contains(corrigindo.form)) {
        partes.conta.replaceChildren(corrigindo.form);
        corrigindo.campo.focus();
      }
    } else {
      trocar(partes.conta,
        semConexao() && el('p', { class: 'nota alerta' }, 'Sem conexão. Dá para incluir itens, mas não para cobrar, baixar nem apagar.'),
        preso && notaPresa(preso, 'Dá para cobrar assim que ela for liberada.'),
        !c && recadosDaComanda(a),
        c && totais(c.lancamentos, true));
    }
    trocar(partes.lancados,
      el('h3', {}, 'Já lançado'), listaDeLancados(a.lancamentos, {
        aberto: ampliada.soma,
        aoAbrir: (itemId) => agir(() => { ampliada.soma = itemId; st.cancelando = null; }),
        detalhe: detalheDoLancamento,
        acoes: acoesDoLancamento,
      }));
    trocar(partes.resto,
      botao('Corrigir nome', () => agir(() => { st.corrigindo = { comandaId: a.comandaId, ...formularioDeNome(a) }; }), { class: 'texto' }),
      botao('Apagar comanda', () => confirmarComanda(a.comandaId, 'apagar'), { class: 'apagar', disabled: semConexao() }));

    montagem.desenhar();
    if (ampliada.erro === ESPERE && !gravando()) ampliada.erro = '';
    partes.erro.textContent = ampliada.erro;
    trocar(partes.incluido, ampliada.incluido && el('p', { class: 'enviado', role: 'status' }, ampliada.incluido));
    partes.pe.hidden = Boolean(corrigindo);
    trocar(partes.acao, c ? perguntaDaComanda(a, c) : proximoPasso(a, montagem));
  }

  // Um botão só: o que foi mudado se salva primeiro, e então ele vira o Cobrar.
  function proximoPasso(a, montagem) {
    if (!montagem.temMudanca() || a.ocupada) {
      return botao('Cobrar', () => confirmarComanda(a.comandaId, 'cobrar'), { class: 'grande acao', disabled: semConexao() || Boolean(a.ocupada) });
    }
    const falta = montagem.falta();
    return botao(falta?.texto ?? [montagem.mudaExistente() ? 'Salvar na comanda' : 'Incluir na comanda', ' ', el('small', {}, resumo(montagem.emOrdem()))],
      incluir, { class: falta ? 'grande espera' : 'grande acao' });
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
    : botao([icone('desfaz'), 'Desfazer'], () => pedirConfirmacao(() => { st.desfazendo = id; }), { disabled: semConexao() }));

  function avisoDeCobrado() {
    const c = st.cobrado;
    if (!c) return null;
    if (st.cobradas.some((x) => x.cobrancaId === c.cobrancaId)) c.visto = true;
    // Sumiu das cobradas: outro aparelho desfez.
    else if (c.visto) st.cobrado = null;
    if (agora() - c.em > AVISO_MS && st.desfazendo !== c.cobrancaId) st.cobrado = null;
    return st.cobrado && el('div', { class: 'enviado', role: 'status' },
      el('b', {}, icone('certo'), `Cobrança de ${c.cliente} feita às ${quando(c.em, agora())}`), botoesDeDesfazer(c.cobrancaId));
  }

  // ---------- Tela ----------

  // Em tela estreita a comanda cobre tudo: o que ficou atrás não pode receber toque nem foco.
  function taparFundo(sim) {
    const vizinhos = [...raiz.parentElement.children].filter((n) => n !== raiz);
    for (const parte of [alto, corpo, ...vizinhos]) parte.inert = sim;
  }

  function desenhar() {
    if (encerrada) return;
    conferirCongelada();
    manterUmaAVista();
    const abertas = st.aba === 'abertas';
    const hoje = cobradasHoje();
    const naTela = abertas ? st.abertas : hoje;
    const aba = (nome, texto) => botao(texto, () => agir(() => {
      if (st.aba !== nome && st.ampliada) fecharAmpliada();
      Object.assign(st, { aba: nome, desfazendo: null, cancelando: null });
      largarPergunta();
    }), { 'aria-pressed': st.aba === nome });
    trocar(barra,
      el('h2', {}, 'Caixa'),
      aba('abertas', `Para cobrar ${st.abertas.length}`), aba('cobradas', `Cobradas hoje ${hoje.length}`),
      botao([icone('mais'), 'Lançar comanda'], aoLancar, { class: 'lancar' }),
      botao('Sair', () => (st.fila.length || rascunhos.listar().length ? agir(() => { st.saindo = true; }) : aoSair()), { class: 'texto' }));

    const recusados = st.fila.filter((e) => e.estado === 'recusado').length;
    const comecadas = rascunhos.listar();
    // O que foi escolhido numa comanda aberta aparece no cartão dela.
    const soltas = comecadas.filter((r) => r.nova || !st.abertas.some((a) => a.comandaId === r.comandaId));
    trocar(avisos,
      st.saindo && st.fila.length + comecadas.length > 0 && avisoDeSaida(st.fila, comecadas, () => agir(() => { st.saindo = false; }), aoSair),
      (!navigator.onLine || (st.carregou && st.doCache)) && el('p', { class: 'nota alerta', role: 'status' }, 'Sem conexão. A tela pode estar desatualizada.'),
      st.aviso && el('p', { class: 'nota alerta', role: 'alert' }, st.aviso),
      st.fechadaPorTempo && el('p', { class: 'nota', role: 'status' }, st.fechadaPorTempo),
      abertas && avisoDeCobrado(),
      st.carregou && soltas.length > 0 && pendente(`${plural(soltas.length, 'comanda começada não foi enviada', 'comandas começadas não foram enviadas')}.`, 'Continuar'),
      recusados > 0 && pendente(`${plural(recusados, 'envio recusado', 'envios recusados')}.`, 'Resolver'));

    desenharCartoes(naTela, abertas ? 'comandaId' : 'cobrancaId', abertas ? montarAberta : montarCobrada);
    desenharAmpliada();
    taparFundo(Boolean(st.ampliada) && estreita.matches);
    vazio.hidden = naTela.length > 0;
    if (st.semAcesso) vazio.textContent = 'As comandas voltam a aparecer quando o acesso voltar.';
    else if (!st.carregou) vazio.textContent = navigator.onLine ? 'Carregando comandas.' : 'As comandas aparecem quando a conexão voltar.';
    else vazio.textContent = abertas ? 'Nada para cobrar.' : 'Nenhuma cobrança hoje.';
  }

  const pendente = (texto, acao) => el('div', { class: 'nota alerta pendente' }, el('p', {}, texto), botao(acao, aoVerPendentes));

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
      if (cadeados.acompanhar(abertas, !semConexao())) setTimeout(desenhar, ABRINDO_MS + 10);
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
    fecharSeParada();
    desenhar();
  }, RITMO_MS);
  window.addEventListener('online', desenhar);
  window.addEventListener('offline', desenhar);
  estreita.addEventListener('change', desenhar);
  document.addEventListener('keydown', aoTeclar);

  return () => {
    encerrada = true;
    if (st.ampliada) {
      taparFundo(false);
      st.ampliada.dialogo.remove();
      if (st.ampliada.segurando) banco.soltar?.(st.ampliada.comandaId);
    }
    encerrar.forEach((f) => f());
    busca.encerrar();
    encerrarDia();
    clearInterval(relogio);
    window.removeEventListener('online', desenhar);
    window.removeEventListener('offline', desenhar);
    estreita.removeEventListener('change', desenhar);
    document.removeEventListener('keydown', aoTeclar);
  };
}
