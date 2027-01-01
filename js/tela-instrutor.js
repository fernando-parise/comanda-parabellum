import { daComanda, icone } from './arte.js';
import { abertasComNome, abertasParecidas, acharAberta, horaDe, NOME_MAX, somarItens, validarCliente, validarQtd } from './dominio.js';
import { criarBusca } from './busca.js';
import { ABRINDO_MS, criarCadeados, linhaPresa, notaPresa } from './cadeado.js';
import { botao, el, ESPERA_MS, plural, quando, trocar, vigiarToques } from './dom.js';
import { lerFrase } from './fala.js';
import { listaDeLancados, mudancaDe } from './lancados.js';
import { criarMontagem, itemNovo, resumo } from './montagem.js';
import { donoDoRascunho, itensDoRascunho } from './rascunho.js';
import { criarVoz } from './voz.js';

// Envio que passa disso está esperando, não enviando: a faixa avisa e o círculo para de girar.
const DEMORA_MS = 3000;

const contarItens = (envios) => envios.reduce((n, e) => n + e.lancamentos.length, 0);

function perdaAoSair(rascunhos) {
  if (rascunhos.length === 1) return `Os itens de ${donoDoRascunho(rascunhos[0])} não foram enviados. Se sair agora, eles serão apagados deste aparelho.`;
  return `${rascunhos.length} comandas começadas não foram enviadas. Se sair agora, elas serão apagadas deste aparelho.`;
}

export function avisoDeSaida(fila, rascunhos, aoFicar, aoSair) {
  const n = contarItens(fila);
  return el('div', { class: 'nota alerta', role: 'alert' },
    rascunhos.length > 0 && el('p', {}, perdaAoSair(rascunhos)),
    n > 0 && el('p', {}, n === 1
      ? '1 item ainda não foi enviado. Se sair agora, ele só será enviado quando você entrar de novo neste aparelho.'
      : `${n} itens ainda não foram enviados. Se sair agora, eles só serão enviados quando você entrar de novo neste aparelho.`),
    el('div', { class: 'botoes' }, botao('Ficar', aoFicar, { class: 'acao' }), botao('Sair mesmo assim', aoSair)));
}

export function montarInstrutor(raiz, { banco, saida, rascunhos, usuario, aoSair, aoVoltar = null, direta = false }) {
  const st = {
    abertas: [], itens: [], doCache: true, carregou: false, fila: saida.listar(),
    aviso: '', confirmando: null, paraApagar: new Set(), ed: null, voz: null, travado: false, prontoEm: 0, lista: null, enviado: null, semAcesso: false,
  };
  let encerrada = false;
  vigiarToques(raiz);
  const busca = criarBusca(banco);
  const cadeados = criarCadeados();
  const ehRecepcao = usuario.papel === 'recepcao';
  // A comanda que este aparelho está segurando. Uma nova ainda não existe para os outros.
  let segurando = null;
  function segurar(comandaId) {
    if (segurando === comandaId) return;
    if (segurando) banco.soltar?.(segurando);
    segurando = comandaId;
    if (comandaId) banco.ocupar?.(comandaId);
  }
  const aEditar = () => (st.ed && !st.ed.nova && !st.ed.enviada ? st.ed.comandaId : null);
  const semSinal = () => st.doCache || !navigator.onLine;

  // ---------- Lista de comandas ----------

  function faixaDeEspera() {
    const presos = st.fila.filter((e) => e.estado === 'aguardando' && (semSinal() || Date.now() - new Date(e.criadoEm) >= DEMORA_MS));
    const n = contarItens(presos);
    const dica = st.semAcesso ? '' : ' Mantenha o app aberto até o sinal voltar.';
    return n ? el('p', { class: 'nota alerta' }, `${plural(n, 'item', 'itens')} aguardando envio.${dica}`) : null;
  }

  function cartaoRecusado(envio) {
    const confirmando = st.confirmando === envio.id;
    return el('section', { class: 'nota alerta', 'aria-label': 'Envio recusado', 'data-id': envio.id },
      el('b', {}, envio.rotulo ?? 'Comanda'),
      el('p', {}, resumo(envio.lancamentos.map((l) => ({ nome: l.itemNome, qtd: l.qtd })))),
      el('p', {}, envio.motivo),
      el('div', { class: 'botoes' },
        confirmando
          ? [botao('Não descartar', () => confirmar(null)), botao('Descartar mesmo', () => { st.confirmando = null; banco.descartar(envio.id); }, { disabled: cedo() })]
          : [botao('Descartar', () => confirmar(envio.id)), botao('Tentar de novo', () => banco.reenviar(envio.id), { class: 'acao' })]));
  }

  function cartaoRascunho(r) {
    return el('section', { class: 'nota alerta', 'aria-label': 'Comanda não enviada', 'data-id': r.id },
      el('p', {}, `Os itens de ${donoDoRascunho(r)} não foram enviados.`),
      el('p', {}, itensDoRascunho(r)),
      el('div', { class: 'botoes' },
        st.confirmando === r.id
          ? [botao('Não descartar', () => confirmar(null)), botao('Descartar mesmo', () => { rascunhos.apagar(r.id); confirmar(null); }, { disabled: cedo() })]
          : [botao('Descartar', () => confirmar(r.id)), botao('Continuar', () => continuarRascunho(r), { class: 'acao', disabled: st.travado })]));
  }

  const cedo = () => Date.now() < st.prontoEm;
  function confirmar(oque) {
    st.confirmando = oque;
    st.prontoEm = oque ? Date.now() + ESPERA_MS : 0;
    if (oque) setTimeout(desenhar, ESPERA_MS + 10);
    desenhar();
  }

  // O calibre também é número: a quantidade vai em destaque para os dois não se confundirem.
  const consumoDe = (totais) => el('span', { class: 'consumo' },
    totais.map((i, n) => [
      n > 0 && el('span', { class: 'separa' }, ' · '),
      el('span', { class: 'par' }, `${i.nome} `, el('strong', {}, String(i.qtd))),
    ]));

  // Só diz que chegou quando o envio saiu da fila, que é quando o servidor confirmou.
  function avisoDeEnvio() {
    const e = st.enviado;
    if (!e) return null;
    const naFila = e.ajustando || st.fila.some((x) => x.id === e.id);
    if (naFila && semSinal()) return null;
    const sinal = Date.now() - e.em < DEMORA_MS ? icone('giro', 'girando') : icone('relogio');
    return el('div', { class: naFila ? 'enviado indo' : 'enviado', role: 'status' },
      el('b', {}, naFila ? sinal : icone('certo', 'chegou'), naFila ? 'Enviando ao caixa' : 'Chegou no caixa'), el('span', {}, e.texto));
  }

  function listaVazia() {
    if (st.abertas.length) return null;
    let texto = 'Nenhuma comanda aberta.';
    let dica = 'Toque em Nova comanda e escreva o nome do cliente.';
    if (!st.carregou || st.doCache) {
      texto = navigator.onLine ? 'Carregando comandas.' : 'Sem sinal. As comandas aparecem quando ele voltar.';
      dica = null;
      if (st.semAcesso) texto = 'As comandas voltam a aparecer quando o acesso voltar.';
    }
    return el('div', { class: 'vazio' }, el('p', {}, texto), dica && el('p', { class: 'fraco' }, dica));
  }

  function desenharLista() {
    // As três partes ficam: só o conteúdo muda, para a rolagem não voltar ao topo.
    if (!st.lista) {
      st.lista = [el('div', { class: 'barra' }), el('div', { class: 'corpo' }), el('div', { class: 'pe principal' })];
      raiz.replaceChildren(...[st.lista[0], busca.no, st.lista[1], st.lista[2]].filter(Boolean));
    }
    const [barra, corpo, pe] = st.lista;
    trocar(barra,
      el('h2', {}, 'Comandas'),
      aoVoltar
        ? botao([icone('volta'), 'Voltar ao caixa'], () => history.back(), { class: 'texto' })
        : [el('span', {}, usuario.nome), botao('Sair', () => (st.fila.length || rascunhos.listar().length ? confirmar('sair') : aoSair()), { class: 'texto' })]);
    const comecadas = rascunhos.listar();
    trocar(corpo,
      st.confirmando === 'sair' && st.fila.length + comecadas.length > 0 && avisoDeSaida(st.fila, comecadas, () => confirmar(null), aoSair),
      st.aviso && el('p', { class: 'nota', role: 'status' }, st.aviso),
      avisoDeEnvio(),
      faixaDeEspera(),
      comecadas.map(cartaoRascunho),
      st.fila.filter((e) => e.estado === 'recusado').map(cartaoRecusado),
      st.abertas.length > 0 && el('h3', { class: 'secao' }, 'Abertas'),
      st.abertas.length > 0 && el('p', { class: 'fraco' }, 'Toque no nome para somar ou apagar.'),
      st.abertas.map((a) => [a, somarItens(a.lancamentos, st.itens), cadeados.de(a)]).map(([a, totais, preso]) => botao([
        el('b', {}, a.cliente), consumoDe(totais),
        // Com muitos itens, o texto ocupa o lugar da figura.
        totais.length < 4 && daComanda(totais, 1.75, 'na-linha'),
        preso && linhaPresa('span', 'fraco', preso),
        a.repetida && el('span', { class: 'fraco' }, 'Há outra comanda com este nome.'),
      ], () => abrirComanda(a.comandaId), { class: st.enviado?.comandaId === a.comandaId ? 'linha recente' : 'linha', 'data-id': a.comandaId })),
      listaVazia());
    trocar(pe,
      botao([icone('mais'), 'Nova comanda'], comecarNova, { class: 'acao', disabled: st.travado }),
      botao([icone('mic'), 'Falar'], abrirVoz, { disabled: st.travado }));
  }

  // ---------- Lançar itens numa comanda ----------

  // Sair da lista entra no histórico, para o botão voltar do Android não fechar o app.
  function sairDaLista() {
    if (!direta && !st.ed && !st.voz) history.pushState({ comanda: true }, '');
    st.voz?.mic?.parar();
    Object.assign(st, { lista: null, aviso: '', confirmando: null, voz: null, ed: null, enviado: null });
  }

  function abrirEdicao(dados) {
    sairDaLista();
    const { itens, escolhas, ativo, ...resto } = dados;
    const ed = { outra: false, erro: '', ouvido: null, partes: null, enviada: false, soma: null, ...resto };
    ed.montagem = criarMontagem({
      catalogo: () => st.itens,
      novoId: banco.novoId,
      titulo: () => (ed.nova && ed.cliente.trim() ? `Comanda de ${ed.cliente.trim()}` : 'Nesta comanda, agora'),
      aoMudar: () => { ed.erro = ''; desenharEdicao(); },
      itens,
      escolhas,
      ativo,
      jaTem: (itemId) => jaTem(ed, itemId),
      podeBaixar: () => !semSinal(),
    });
    st.ed = ed;
    montarEdicao();
  }

  // O total que a comanda já tem e quanto dele é de outra pessoa. Sem "ajustar" no banco, só dá para somar.
  function jaTem(ed, itemId) {
    const aberta = st.abertas.find((a) => a.comandaId === ed.comandaId);
    if (ed.nova || !banco.ajustar) return { total: 0, fixo: 0 };
    if (!aberta) return st.carregou && !st.doCache ? { total: 0, fixo: 0 } : null;
    const doItem = aberta.lancamentos.filter((l) => l.itemId === itemId);
    const alheios = doItem.filter((l) => !podeApagar(l));
    const somar = (lista) => lista.reduce((s, l) => s + l.qtd, 0);
    return { total: somar(doItem), fixo: somar(alheios), dono: [...new Set(alheios.map((l) => l.autorNome))].join(' e ') };
  }

  function abrirComanda(comandaId, extras = {}) {
    const aberta = st.abertas.find((a) => a.comandaId === comandaId);
    abrirEdicao({ envioId: banco.novoId(), comandaId: comandaId ?? banco.novoId(), nova: !comandaId, cliente: aberta?.cliente ?? '', ...extras });
  }

  function comecarNova() {
    abrirComanda(null);
    st.ed.partes.nome.querySelector('input').focus({ preventScroll: true });
  }

  function sairDaEdicao() {
    if (!direta) mostrarLista();
    history.back();
  }

  // Os códigos voltam junto: se a comanda já tinha sido enviada, enviar de novo não duplica.
  function continuarRascunho(r) {
    const itens = new Map(r.itens);
    const semQtd = r.escolhas?.[0] ?? r.itens.find(([, i]) => !validarQtd(i.qtd));
    abrirEdicao({ envioId: r.id, comandaId: r.comandaId, nova: r.nova, cliente: r.cliente, outra: r.outra, itens, escolhas: new Map(r.escolhas), ativo: semQtd?.[0] ?? null });
  }

  // A cada mudança, para sobreviver ao Voltar e à página recarregada.
  function guardarRascunho() {
    const { ed } = st;
    if (ed.enviada) return;
    rascunhos.acompanhar({ id: ed.envioId, comandaId: ed.comandaId, nova: ed.nova, cliente: ed.cliente, outra: ed.outra, itens: ed.montagem.pendentes(), escolhas: ed.montagem.soltas() });
  }

  function montarEdicao() {
    const { ed } = st;
    const partes = {
      titulo: el('h2'), ouvido: el('div'), pergunta: el('h3', { class: 'secao' }), aviso: el('div'),
      lancados: el('div'), erro: el('p', { role: 'alert' }), enviar: botao('', enviar),
      nome: el('label', { class: 'nome' }, el('span', { class: 'oculto' }, 'Nome do cliente'), el('input', {
        maxlength: 60, autocomplete: 'off', autocapitalize: 'words', placeholder: 'Nome do cliente', value: ed.nova ? ed.cliente : '',
        aoDigitar: (e) => { ed.cliente = e.target.value; ed.erro = ''; desenharEdicao(); },
      })),
    };
    ed.partes = partes;
    raiz.replaceChildren(
      el('div', { class: 'barra' }, botao([icone('volta'), 'Voltar'], () => history.back(), { class: 'texto' }), partes.titulo, direta && botao([icone('mic'), 'Falar'], abrirVoz)),
      el('div', { class: 'corpo' }, partes.ouvido, partes.nome, partes.aviso, partes.pergunta, ed.montagem.teclas, ed.montagem.lista, partes.lancados),
      el('div', { class: 'pe' }, partes.erro, partes.enviar));
    desenharEdicao();
  }

  function usarAberta(comandaId) {
    st.ed.comandaId = comandaId;
    st.ed.nova = false;
    st.ed.cliente = st.abertas.find((a) => a.comandaId === comandaId)?.cliente ?? st.ed.cliente;
    desenharEdicao();
  }

  function desenharEdicao() {
    const { ed } = st;
    const { partes } = ed;
    segurar(aEditar());
    if (ed.enviada) return;
    const aberta = st.abertas.find((a) => a.comandaId === ed.comandaId);
    const preso = !ed.nova && aberta ? cadeados.de(aberta) : null;
    partes.titulo.textContent = ed.nova ? 'Nova comanda' : aberta?.cliente ?? ed.cliente;
    partes.nome.hidden = !ed.nova;
    trocar(partes.ouvido, ed.ouvido && notaDoOuvido(ed.ouvido));

    // Quem já disse que é outra pessoa só é avisado de nome igual.
    const buscar = ed.outra ? abertasComNome : abertasParecidas;
    const parecidas = ed.nova ? buscar(ed.cliente, st.abertas) : [];
    for (const parte of [ed.montagem.teclas, ed.montagem.lista, partes.lancados]) parte.inert = Boolean(preso);
    trocar(partes.aviso, preso && notaPresa(preso, 'Dá para mexer assim que ela for liberada. O que você já escolheu fica guardado.'),
    parecidas.length > 0 && el('div', { class: 'nota alerta' },
      el('p', {}, parecidas.length > 1 ? 'Já tem comanda aberta. É uma destas?' : 'Já tem comanda aberta. É a mesma pessoa?'),
      parecidas.map((a) => botao([
        el('b', {}, `Somar em ${a.cliente}`), ' ', consumoDe(somarItens(a.lancamentos, st.itens)),
      ], () => usarAberta(a.comandaId), { class: 'linha', 'data-id': a.comandaId }))));

    partes.pergunta.textContent = ed.nova ? 'O que foi usado' : 'O que mais foi usado?';
    ed.montagem.desenhar();
    guardarRascunho();
    trocar(partes.lancados, aberta && [
      el('h3', { class: 'secao' }, 'Já lançado'),
      el('p', { class: 'fraco' }, 'Lançou errado? Apague aqui.'),
      semSinal() && el('p', { class: 'fraco' }, 'Sem sinal, só dá para apagar item que ainda não foi enviado.'),
      listaDeLancados(aberta.lancamentos, {
        aberto: ed.soma,
        aoAbrir: (itemId) => { ed.soma = itemId; confirmar(null); },
        detalhe: (l) => `${l.autorNome} ${quando(horaDe(l))} · ${l.recebidoEm ? 'enviado' : 'aguardando envio'}${mudancaDe(l)}`,
        podeApagar,
        acoes: acoesDoLancamento,
      }),
      apagarTudo(aberta),
    ]);
    partes.erro.textContent = ed.erro;
    const falta = oQueFalta();
    partes.enviar.className = falta ? 'grande espera' : 'grande acao';
    trocar(partes.enviar, falta?.texto ?? ['Enviar ao caixa', ' ', el('small', {}, resumo(ed.montagem.emOrdem()))]);
  }

  // O próximo passo, nas palavras do botão de baixo. Sem nada faltando, o botão envia.
  function oQueFalta() {
    const { ed } = st;
    if (!ed.nova && st.abertas.find((a) => a.comandaId === ed.comandaId)?.ocupada) return { texto: 'Esperando a comanda ser liberada' };
    if (ed.nova && !validarCliente(ed.cliente).ok) {
      return { texto: ed.cliente.trim().length > NOME_MAX ? 'O nome pode ter até 60 letras' : 'Escreva o nome do cliente', campo: () => ed.partes.nome.querySelector('input') };
    }
    return ed.montagem.falta();
  }

  function notaDoOuvido(o) {
    return el('div', { class: 'nota' },
      el('p', {}, `Entendi: ${o.frase}`),
      o.duvida && el('p', {}, 'A frase pode ser lida de dois jeitos. Confira calibres e quantidades.'),
      o.semQtd.length > 0 && el('p', {}, `Confira a quantidade de ${o.semQtd.join(', ')}.`),
      o.sobra && el('p', {}, `Não entendi: ${o.sobra}`),
      o.vazio && el('p', {}, 'Nenhum item reconhecido. Toque nos itens ou fale de novo.'),
      o.somou && el('p', {}, 'Vai somar na comanda aberta.'),
      el('div', { class: 'botoes' },
        o.somou && botao('É outra pessoa', separarPessoa),
        botao('Falar de novo', abrirVoz)));
  }

  function separarPessoa() {
    const { ed } = st;
    Object.assign(ed, { nova: true, outra: true, comandaId: banco.novoId(), cliente: ed.ouvido.nome });
    ed.ouvido.somou = false;
    ed.partes.nome.querySelector('input').value = ed.cliente;
    desenharEdicao();
  }

  const podeApagar = (l) => ehRecepcao || l.autorUid === usuario.uid;
  const presoSemSinal = (l) => Boolean(l.recebidoEm) && semSinal();

  const acoesDoLancamento = (l) => (st.confirmando === l.id
    ? [botao('Não', () => confirmar(null)), botao('Apagar mesmo', () => cancelar(l), { class: 'apagar mesmo', disabled: cedo() || presoSemSinal(l) })]
    : botao('Apagar', () => confirmar(l.id), { class: 'apagar', disabled: presoSemSinal(l) }));

  function cancelar(l) {
    st.confirmando = null;
    const { ed } = st;
    banco.cancelar(l.id, { enviado: Boolean(l.recebidoEm) }).catch((e) => {
      const erro = `${l.itemNome} ${l.qtd} não foi apagado. ${e.message}`;
      if (st.ed === ed) ed.erro = erro;
      else st.aviso = `${ed.cliente}: ${erro}`;
      desenhar();
    });
    desenharEdicao();
  }

  // Vale o que estava na tela quando a pergunta abriu; o que chega depois fica.
  function perguntarApagarTudo(comandaId) {
    const lancamentos = st.abertas.find((a) => a.comandaId === comandaId)?.lancamentos ?? [];
    st.paraApagar = new Set(lancamentos.filter(podeApagar).map((l) => l.id));
    confirmar('comanda');
  }

  function apagarTudo(aberta) {
    const perguntando = st.confirmando === 'comanda';
    const meus = aberta.lancamentos.filter((l) => podeApagar(l) && (!perguntando || st.paraApagar.has(l.id)));
    if (!meus.length) return null;
    const inteira = meus.length === aberta.lancamentos.length;
    const semAcao = meus.some(presoSemSinal);
    const quantos = plural(meus.length, 'item', 'itens');
    if (!perguntando) {
      const texto = inteira ? 'Apagar comanda' : `Apagar ${meus.length === 1 ? 'meu' : 'meus'} ${quantos}`;
      return el('div', { class: 'botoes tudo' }, botao(texto, () => perguntarApagarTudo(aberta.comandaId), { class: 'apagar', disabled: semAcao }));
    }
    return el('div', { class: 'nota' },
      el('p', {}, `Apagar ${quantos} de ${aberta.cliente}?`),
      aberta.lancamentos.some((l) => podeApagar(l) && !st.paraApagar.has(l.id)) && el('p', {}, 'Chegou item novo, que continua aberto.'),
      el('div', { class: 'botoes' },
        botao('Não', () => confirmar(null)),
        botao('Apagar tudo', () => cancelarTodos(aberta), { class: 'apagar mesmo', disabled: cedo() || semAcao })));
  }

  function cancelarTodos({ comandaId, cliente }) {
    const { ed } = st;
    // O botão pode ser de um desenho anterior: vale a lista de agora.
    const lancamentos = st.abertas.find((a) => a.comandaId === comandaId)?.lancamentos ?? [];
    const meus = lancamentos.filter((l) => podeApagar(l) && st.paraApagar.has(l.id));
    const inteira = meus.length === lancamentos.length;
    Promise.allSettled(meus.map((l) => banco.cancelar(l.id, { enviado: Boolean(l.recebidoEm) }))).then((r) => {
      const falha = r.find((x) => x.status === 'rejected');
      if (!falha) return;
      const erro = `Nem tudo foi apagado. ${falha.reason.message}`;
      if (st.ed === ed) ed.erro = erro;
      else st.aviso = `${cliente}: ${erro}`;
      desenhar();
    });
    st.confirmando = null;
    if (inteira && !ed.montagem.pendentes().length && !ed.montagem.soltas().length) sairDaEdicao();
    else desenharEdicao();
  }

  function enviar() {
    const { ed } = st;
    if (ed.enviada) return;
    const falta = oQueFalta();
    if (falta) {
      falta.campo?.().focus();
      return;
    }
    const cliente = validarCliente(ed.cliente).valor;
    ed.erro = '';
    // Solta antes de enviar, para a marca sair na mesma gravação dos itens.
    ed.enviada = true;
    segurar(null);
    const { comandaId } = ed;
    const ajustes = ed.montagem.ajustes(st.abertas.find((a) => a.comandaId === comandaId)?.lancamentos.filter(podeApagar) ?? []);
    const agora = new Date();
    const enviado = { id: ed.envioId, comandaId, em: agora.getTime(), texto: `${cliente}: ${resumo(ed.montagem.emOrdem())}`, ajustando: ajustes.length > 0 };
    try {
      const envio = {
        id: ed.envioId, comandaId: ed.comandaId, cliente: ed.nova ? cliente : null, rotulo: cliente, criadoEm: agora.toISOString(),
        lancamentos: ed.montagem.lancamentos(),
      };
      if (ajustes.length) {
        banco.ajustar(envio, ajustes)
          .then(() => { enviado.ajustando = false; })
          .catch((e) => {
            if (st.enviado === enviado) st.enviado = null;
            st.aviso = `${cliente}: a quantidade não foi baixada. ${e.message}`;
          })
          .finally(desenhar);
      } else banco.enviar(envio);
    } catch (e) {
      Object.assign(ed, { enviada: false, erro: e.message });
      desenharEdicao();
      return;
    }
    rascunhos.apagar(ed.envioId);
    st.enviado = enviado;
    setTimeout(desenhar, DEMORA_MS + 10);
    // O segundo toque de um toque duplo cai onde estava o Enviar: os botões do pé esperam um instante.
    st.travado = true;
    setTimeout(() => { st.travado = false; desenhar(); }, 400);
    sairDaEdicao();
  }

  // ---------- Lançar por voz ----------

  function abrirVoz() {
    // "Falar de novo" troca a comanda que estava na tela, mas só quando o texto novo for aprovado.
    const trocada = st.ed?.envioId ?? null;
    sairDaLista();
    const campo = el('textarea', { rows: 4, maxlength: 600, aoDigitar: () => mudarVoz(voz, { erro: '' }) });
    const partes = { campo, microfone: el('div', { class: 'corpo-itens' }), limpar: el('div', { class: 'corpo-itens' }) };
    // "antes" guarda o que já foi dito: cada fala nova entra no fim.
    const voz = { ouvindo: false, erro: '', antes: '', partes, mic: null };
    partes.aprovar = botao('Aprovar texto', () => {
      if (campo.value.trim()) {
        if (trocada) rascunhos.apagar(trocada);
        preencherComanda(campo.value);
      } else mudarVoz(voz, { erro: 'Fale ou digite a frase.' });
    });
    const escrever = (t) => { campo.value = `${voz.antes} ${t}`.trim(); };
    voz.mic = criarVoz({
      Reconhecimento: window.SpeechRecognition ?? window.webkitSpeechRecognition,
      aoParcial: escrever,
      // O texto fica na tela: a pessoa pode pausar, continuar e só então aprovar.
      aoFim: (t) => { escrever(t); mudarVoz(voz, { ouvindo: false }); },
      aoErro: (erro) => mudarVoz(voz, { ouvindo: false, erro }),
    });
    st.voz = voz;
    raiz.replaceChildren(
      el('div', { class: 'barra' }, botao([icone('volta'), 'Voltar'], () => history.back(), { class: 'texto' }), el('h2', {}, 'Lançar por voz')),
      el('div', { class: 'corpo' },
        partes.microfone,
        el('label', {}, 'Frase', campo),
        partes.limpar,
        el('p', { class: 'fraco' }, 'Exemplo: João Silva, cinquenta tiros de nove milímetros e dois alvos.')),
      el('div', { class: 'pe' }, partes.aprovar));
    desenharVoz();
  }

  function mudarVoz(voz, mudanca) {
    Object.assign(voz, mudanca);
    if (st.voz === voz) desenharVoz();
  }

  function desenharVoz() {
    const { voz } = st;
    const { campo, microfone, limpar, aprovar } = voz.partes;
    const temTexto = Boolean(campo.value.trim());
    const podeFalar = voz.mic.disponivel && navigator.onLine;
    let titulo = 'Toque e diga nome, quantidade e calibre';
    let ajuda = null;
    if (temTexto) [titulo, ajuda] = ['Confira o texto. Está certo?', 'Dá para continuar falando ou corrigir antes de aprovar.'];
    if (voz.ouvindo) [titulo, ajuda] = ['Ouvindo', 'Toque em Pausar para conversar ou conferir.'];
    if (!podeFalar) titulo = temTexto ? 'Confira o texto. Está certo?' : 'Digite a frase';
    if (!voz.mic.disponivel) ajuda = 'O microfone não está disponível neste navegador. Digite a frase ou use o microfone do teclado.';
    else if (!navigator.onLine) ajuda = 'A voz precisa de internet. Digite a frase ou lance tocando.';
    let [nome, rotulo] = temTexto ? ['Continuar', 'Continuar a falar'] : ['Falar', 'Começar a falar'];
    if (voz.ouvindo) [nome, rotulo] = ['Pausar', 'Pausar'];
    // Ouvindo, o texto é da voz: corrigir ou aprovar no meio perderia o que ainda está chegando.
    campo.readOnly = voz.ouvindo;
    // Sem a lista de calibres, a frase certa viraria "Não entendi".
    const semCalibres = temTexto && !st.itens.length;
    aprovar.disabled = voz.ouvindo || semCalibres;
    aprovar.className = temTexto && !aprovar.disabled ? 'grande acao' : 'grande espera';
    aprovar.textContent = temTexto ? 'Aprovar texto' : `${podeFalar ? 'Fale' : 'Digite a frase'} primeiro`;
    if (semCalibres) aprovar.textContent = 'Carregando calibres';
    if (voz.ouvindo) aprovar.textContent = 'Pause para aprovar';
    trocar(limpar, temTexto && !voz.ouvindo && el('div', { class: 'botoes' }, botao('Limpar', () => {
      campo.value = '';
      mudarVoz(voz, { erro: '' });
    })));
    trocar(microfone,
      el('h3', { class: 'secao centro' }, titulo),
      podeFalar && botao(nome, () => {
        if (voz.ouvindo) {
          voz.mic.parar();
          return;
        }
        mudarVoz(voz, { ouvindo: true, erro: '', antes: campo.value.trim() });
        voz.mic.iniciar();
      }, { class: `microfone${voz.ouvindo ? ' ouvindo' : ''}${temTexto && !voz.ouvindo ? '' : ' acao'}`, 'aria-label': rotulo }),
      ajuda && el('p', { class: 'fraco centro' }, ajuda),
      voz.erro && el('p', { class: 'nota alerta', role: 'alert' }, voz.erro));
  }

  // Só preenche a tela: quem confere e envia é a pessoa.
  function preencherComanda(frase) {
    const lido = lerFrase(frase);
    // Com homônimos abertos, quem escolhe em qual somar é a pessoa.
    const achada = abertasComNome(lido.nome, st.abertas).length > 1 ? null : acharAberta(lido.nome, st.abertas);
    const itens = new Map();
    const foraDaLista = [];
    for (const i of lido.itens) {
      const item = st.itens.find((x) => x.ativo && x.nome === i.nome);
      // Munição sem número falado não ganha quantidade sozinha: quem sabe quantos foram é a pessoa.
      const semNumero = item?.tipo === 'municao' && lido.semNumero.includes(i.nome);
      if (item) itens.set(item.id, itemNovo(banco.novoId(), item, semNumero ? null : i.qtd));
      else foraDaLista.push(i.nome);
    }
    // Abre a quantidade do que ainda precisa dela.
    const ativo = ([...itens].find(([, i]) => i.qtd === null) ?? [...itens][0])?.[0] ?? null;
    abrirComanda(achada?.comandaId ?? null, { itens, ativo });
    const { ed } = st;
    if (ed.nova) ed.cliente = lido.nome;
    ed.partes.nome.querySelector('input').value = ed.cliente;
    ed.ouvido = {
      frase: frase.trim(), nome: lido.nome, duvida: lido.duvida, somou: Boolean(achada), vazio: !itens.size,
      semQtd: lido.itens.filter((i) => i.semQtd && !foraDaLista.includes(i.nome)).map((i) => i.nome),
      sobra: [lido.sobra, ...foraDaLista].filter(Boolean).join(', '),
    };
    desenharEdicao();
  }

  // ---------- Ligação com os dados ----------

  function mostrarLista() {
    st.voz?.mic.parar();
    Object.assign(st, { ed: null, voz: null, confirmando: null });
    desenhar();
  }

  function desenhar() {
    if (encerrada) return;
    segurar(aEditar());
    if (st.ed) desenharEdicao();
    else if (st.voz) desenharVoz();
    else desenharLista();
  }

  const aoFalhar = (e) => {
    if (e.code === 'sem-acesso') st.semAcesso = true;
    else st.aviso = 'Não foi possível atualizar as comandas. Feche e abra o app.';
    desenhar();
  };
  const aoVoltarNoAparelho = () => {
    if (direta) {
      aoVoltar(st.enviado?.comandaId);
      return;
    }
    if (st.ed || st.voz) {
      mostrarLista();
    } else if (aoVoltar && !history.state?.lancar) {
      aoVoltar();
    }
  };

  // Veio do caixa para uma comanda do zero: a lista não aparece nem na ida nem na volta.
  if (direta) comecarNova();

  const encerrar = [
    banco.observarItens((itens) => { st.itens = itens; desenhar(); }, aoFalhar),
    banco.observarAbertas(({ abertas, doCache }) => {
      Object.assign(st, { abertas, doCache, carregou: true, semAcesso: st.semAcesso && doCache });
      if (cadeados.acompanhar(abertas, !semSinal())) setTimeout(desenhar, ABRINDO_MS + 10);
      desenhar();
    }, aoFalhar),
    saida.observar((fila) => {
      st.fila = fila;
      // Recusado sai da fila ao descartar: sem isto, pareceria que chegou.
      if (fila.some((e) => e.id === st.enviado?.id && e.estado === 'recusado')) st.enviado = null;
      desenhar();
    }),
  ];
  const relogio = setInterval(() => { if (!st.ed && !st.voz && st.fila.length) desenhar(); }, 1000);
  window.addEventListener('popstate', aoVoltarNoAparelho);
  window.addEventListener('online', desenhar);
  window.addEventListener('offline', desenhar);

  return () => {
    encerrada = true;
    segurar(null);
    st.voz?.mic.parar();
    st.voz = null;
    encerrar.forEach((f) => f());
    busca.encerrar();
    clearInterval(relogio);
    window.removeEventListener('popstate', aoVoltarNoAparelho);
    window.removeEventListener('online', desenhar);
    window.removeEventListener('offline', desenhar);
  };
}
