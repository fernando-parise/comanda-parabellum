import { abertasComNome, abertasParecidas, acharAberta, CAIXA, horaDe, NOME_MAX, QTD_MAX, qtdInicial, somarItens, validarCliente, validarQtd } from './dominio.js';
import { botao, el, plural, quando, trocar } from './dom.js';
import { lerFrase } from './fala.js';
import { donoDoRascunho, itensDoRascunho } from './rascunho.js';
import { criarVoz } from './voz.js';

// Quanto cada botão soma. A caixa troca a quantidade sugerida, em vez de somar nela.
const ATALHOS = { municao: [5, 10, CAIXA], cartucho: [1, 5, 10] };

const contarItens = (envios) => envios.reduce((n, e) => n + e.lancamentos.length, 0);
// Espera antes de aceitar a confirmação, para um clique duplo não confirmar o que ninguém leu.
export const ESPERA_MS = 500;

function quantos(item) {
  if (!validarQtd(item.qtd)) return 'quantos?';
  return item.tipo === 'alvo' ? plural(item.qtd, 'alvo', 'alvos') : plural(item.qtd, 'tiro', 'tiros');
}

const resumo = (itens) => itens.map((i) => `${i.nome} ${i.qtd}`).join(' · ');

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

export function montarInstrutor(raiz, { banco, saida, rascunhos, usuario, aoSair, aoVoltar = null }) {
  const st = {
    abertas: [], itens: [], doCache: true, carregou: false, fila: saida.listar(),
    aviso: '', confirmando: null, paraApagar: new Set(), ed: null, voz: null, travado: false, prontoEm: 0, lista: null, enviado: null, semAcesso: false,
  };
  let encerrada = false;
  const ehRecepcao = usuario.papel === 'recepcao';
  const semSinal = () => st.doCache || !navigator.onLine;

  // ---------- Lista de comandas ----------

  function faixaDeEspera() {
    const presos = st.fila.filter((e) => e.estado === 'aguardando' && (semSinal() || Date.now() - new Date(e.criadoEm) > 3000));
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

  // Só diz que chegou quando o envio saiu da fila, que é quando o servidor confirmou.
  function avisoDeEnvio() {
    const e = st.enviado;
    if (!e) return null;
    const naFila = st.fila.some((x) => x.id === e.id);
    if (naFila && semSinal()) return null;
    return el('div', { class: naFila ? 'enviado indo' : 'enviado', role: 'status' },
      el('b', {}, naFila ? 'Enviando ao caixa' : 'Chegou no caixa'), el('span', {}, e.texto));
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
      raiz.replaceChildren(...st.lista);
    }
    const [barra, corpo, pe] = st.lista;
    trocar(barra,
      el('h2', {}, 'Comandas'),
      aoVoltar
        ? botao('Voltar ao caixa', () => history.back(), { class: 'texto' })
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
      st.abertas.map((a) => botao([
        el('b', {}, a.cliente), el('span', { class: 'consumo' }, resumo(somarItens(a.lancamentos, st.itens))),
        a.repetida && el('span', { class: 'fraco' }, 'Há outra comanda com este nome.'),
      ], () => abrirComanda(a.comandaId), { class: st.enviado?.comandaId === a.comandaId ? 'linha recente' : 'linha', 'data-id': a.comandaId })),
      listaVazia());
    trocar(pe,
      botao('Nova comanda', () => {
        abrirComanda(null);
        st.ed.partes.nome.querySelector('input').focus({ preventScroll: true });
      }, { class: 'acao', disabled: st.travado }),
      botao('Falar', abrirVoz, { disabled: st.travado }));
  }

  // ---------- Lançar itens numa comanda ----------

  // Sair da lista entra no histórico, para o botão voltar do Android não fechar o app.
  function sairDaLista() {
    if (!st.ed && !st.voz) history.pushState({ comanda: true }, '');
    st.voz?.mic?.parar();
    Object.assign(st, { lista: null, aviso: '', confirmando: null, voz: null, ed: null, enviado: null });
  }

  function abrirEdicao(dados) {
    sairDaLista();
    st.ed = { outra: false, itens: new Map(), ativo: null, erro: '', ouvido: null, partes: null, guardado: null, ...dados };
    montarEdicao();
  }

  function abrirComanda(comandaId) {
    const aberta = st.abertas.find((a) => a.comandaId === comandaId);
    abrirEdicao({ envioId: banco.novoId(), comandaId: comandaId ?? banco.novoId(), nova: !comandaId, cliente: aberta?.cliente ?? '' });
  }

  // Os códigos voltam junto: se a comanda já tinha sido enviada, enviar de novo não duplica.
  function continuarRascunho(r) {
    const itens = new Map(r.itens);
    const semQtd = r.itens.find(([, i]) => !validarQtd(i.qtd));
    abrirEdicao({ envioId: r.id, comandaId: r.comandaId, nova: r.nova, cliente: r.cliente, outra: r.outra, itens, ativo: semQtd?.[0] ?? null });
  }

  // A cada mudança, para sobreviver ao Voltar e à página recarregada.
  function guardarRascunho() {
    const { ed } = st;
    if (!ed.itens.size) {
      if (ed.guardado) rascunhos.apagar(ed.envioId);
      ed.guardado = null;
      return;
    }
    const rascunho = { id: ed.envioId, comandaId: ed.comandaId, nova: ed.nova, cliente: ed.cliente, outra: ed.outra, itens: [...ed.itens] };
    const texto = JSON.stringify(rascunho);
    if (texto === ed.guardado) return;
    rascunhos.guardar(rascunho);
    ed.guardado = texto;
  }

  function montarEdicao() {
    const { ed } = st;
    const partes = {
      titulo: el('h2'), ouvido: el('div'), pergunta: el('h3', { class: 'secao' }), teclas: el('div', { class: 'teclas' }), aviso: el('div'), tituloDaComanda: el('h3'), itens: el('div', { class: 'montando' }),
      lancados: el('div'), erro: el('p', { role: 'alert' }), enviar: botao('', enviar),
      nome: el('label', {}, 'Nome do cliente', el('input', {
        maxlength: 60, autocomplete: 'off', autocapitalize: 'words', value: ed.nova ? ed.cliente : '',
        aoDigitar: (e) => { ed.cliente = e.target.value; ed.erro = ''; desenharEdicao(); },
      })),
    };
    ed.partes = partes;
    raiz.replaceChildren(
      el('div', { class: 'barra' }, botao('Voltar', () => history.back(), { class: 'texto' }), partes.titulo),
      el('div', { class: 'corpo' }, partes.ouvido, partes.nome, partes.aviso, partes.pergunta, partes.teclas, partes.itens, partes.lancados),
      el('div', { class: 'pe' }, partes.erro, partes.enviar));
    desenharItens();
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
    guardarRascunho();
    const aberta = st.abertas.find((a) => a.comandaId === ed.comandaId);
    partes.titulo.textContent = ed.nova ? 'Nova comanda' : aberta?.cliente ?? ed.cliente;
    partes.nome.hidden = !ed.nova;
    trocar(partes.ouvido, ed.ouvido && notaDoOuvido(ed.ouvido));

    // Quem já disse que é outra pessoa só é avisado de nome igual.
    const buscar = ed.outra ? abertasComNome : abertasParecidas;
    const parecidas = ed.nova ? buscar(ed.cliente, st.abertas) : [];
    trocar(partes.aviso, parecidas.length > 0 && el('div', { class: 'nota alerta' },
      el('p', {}, parecidas.length > 1 ? 'Já tem comanda aberta. É uma destas?' : 'Já tem comanda aberta. É a mesma pessoa?'),
      parecidas.map((a) => botao([
        el('b', {}, `Somar em ${a.cliente}`), ' ', el('span', { class: 'consumo' }, resumo(somarItens(a.lancamentos, st.itens))),
      ], () => usarAberta(a.comandaId), { class: 'linha', 'data-id': a.comandaId }))));

    partes.tituloDaComanda.textContent = ed.nova && ed.cliente.trim() ? `Comanda de ${ed.cliente.trim()}` : 'Nesta comanda, agora';
    partes.pergunta.textContent = ed.nova ? 'O que foi usado' : 'O que mais foi usado?';
    trocar(partes.teclas, st.itens.filter((i) => i.ativo).map((i) => {
      const escolhido = ed.itens.get(i.id);
      return botao(escolhido ? [i.nome, el('small', {}, quantos(escolhido))] : i.nome, () => tocarItem(i.id), {
        'aria-label': i.nome,
        'aria-pressed': Boolean(escolhido),
        'aria-description': escolhido ? quantos(escolhido) : '',
        class: escolhido && `${validarQtd(escolhido.qtd) ? 'pronto' : 'falta'}${ed.ativo === i.id ? ' ativo' : ''}`,
      });
    }));
    trocar(partes.lancados, aberta && [
      el('h3', { class: 'secao' }, 'Já lançado'),
      el('p', { class: 'fraco' }, 'Lançou errado? Apague aqui.'),
      semSinal() && el('p', { class: 'fraco' }, 'Sem sinal, só dá para apagar item que ainda não foi enviado.'),
      ...aberta.lancamentos.map(linhaLancada),
      apagarTudo(aberta),
    ]);
    partes.erro.textContent = ed.erro;
    const falta = oQueFalta();
    partes.enviar.className = falta ? 'grande espera' : 'grande acao';
    trocar(partes.enviar, falta?.texto ?? ['Enviar ao caixa', ' ', el('small', {}, resumo(emOrdem()))]);
  }

  const emOrdem = () => st.itens.filter((i) => st.ed.itens.has(i.id)).map((i) => st.ed.itens.get(i.id));

  // O próximo passo, nas palavras do botão de baixo. Sem nada faltando, o botão envia.
  function oQueFalta() {
    const { ed } = st;
    if (ed.nova && !validarCliente(ed.cliente).ok) {
      return { texto: ed.cliente.trim().length > NOME_MAX ? 'O nome pode ter até 60 letras' : 'Escreva o nome do cliente', campo: () => ed.partes.nome.querySelector('input') };
    }
    if (!ed.itens.size) return { texto: 'Agora toque no que foi usado' };
    const [id, item] = [...ed.itens].find(([, i]) => !validarQtd(i.qtd)) ?? [];
    if (!item) return null;
    return {
      texto: item.qtd === null ? `Falta a quantidade de ${item.nome}` : `A quantidade de ${item.nome} deve ser de 1 a ${QTD_MAX}`,
      campo: () => { abrirQuantidade(id); return ed.partes.itens.querySelector('input'); },
    };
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

  function linhaLancada(l) {
    const semAcao = presoSemSinal(l);
    const acoes = st.confirmando === l.id
      ? [botao('Não', () => confirmar(null)), botao('Apagar mesmo', () => cancelar(l), { class: 'apagar mesmo', disabled: cedo() || semAcao })]
      : botao('Apagar', () => confirmar(l.id), { class: 'apagar', disabled: semAcao });
    return el('div', { class: 'lancado', 'data-id': l.id },
      el('span', {}, `${l.itemNome} ${l.qtd} `,
        el('span', { class: 'fraco' }, `${l.autorNome} ${quando(horaDe(l))} · ${l.recebidoEm ? 'enviado' : 'aguardando envio'}`)),
      podeApagar(l) && el('span', { class: 'botoes' }, acoes));
  }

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
    if (inteira && !ed.itens.size) {
      mostrarLista();
      history.back();
    } else desenharEdicao();
  }

  const itemNovo = (item, qtd = qtdInicial(item.tipo), sugerida = true) => ({
    lancamentoId: banco.novoId(), nome: item.nome, tipo: item.tipo, qtd, sugerida,
  });

  // Tocar escolhe e abre a quantidade; tocar de novo só reabre. Quem remove é o Tirar.
  function tocarItem(id) {
    const { ed } = st;
    if (!ed.itens.has(id)) ed.itens.set(id, itemNovo(st.itens.find((i) => i.id === id)));
    ed.erro = '';
    abrirQuantidade(id);
    // Em tela baixa, rola só o bastante para ver também o item escolhido antes deste.
    const aberto = ed.partes.itens.querySelector('.item');
    aberto.nextElementSibling?.scrollIntoView({ block: 'nearest' });
    aberto.scrollIntoView({ block: 'nearest' });
  }

  function tirarItem(id) {
    st.ed.itens.delete(id);
    // Abrir outro item aqui poria o Tirar dele debaixo do segundo toque.
    abrirQuantidade(null);
  }

  function abrirQuantidade(id) {
    st.ed.ativo = id;
    desenharItens();
    desenharEdicao();
  }

  // A comanda vai aparecendo aqui, do último item escolhido para o primeiro. Só um fica aberto por vez, para a tela não crescer.
  function linhaEscolhida(id, item) {
    const falta = !validarQtd(item.qtd);
    return botao([el('b', {}, item.nome), ' ', el('span', {}, falta ? 'falta a quantidade' : quantos(item)), ' ', el('span', { class: 'mudar' }, 'Mudar')],
      () => tocarItem(id), { class: falta ? 'escolhida falta' : 'escolhida' });
  }

  function desenharItens() {
    const { ed } = st;
    const linhas = [...ed.itens].reverse().map(([id, item]) => (id === ed.ativo ? itemAberto(id, item) : linhaEscolhida(id, item)));
    ed.partes.itens.replaceChildren(...(linhas.length
      ? [el('div', { class: 'topo' }, ed.partes.tituloDaComanda, el('span', { class: 'fraco' }, 'Falta enviar')), ...linhas]
      : []));
  }

  function itemAberto(id, item) {
    const campo = el('input', {
      inputmode: 'numeric', autocomplete: 'off', maxlength: 4, 'aria-label': `Quantidade de ${item.nome}`, value: Number.isNaN(item.qtd) ? '' : item.qtd ?? '',
      aoDigitar: () => {
        const texto = campo.value.trim();
        item.sugerida = false;
        if (texto) item.qtd = /^\d+$/.test(texto) ? Number(texto) : NaN;
        else item.qtd = null;
        desenharEdicao();
      },
    });
    const somar = (n) => () => {
      const base = n === CAIXA && item.sugerida ? 0 : item.qtd || 0;
      item.qtd = Math.min(QTD_MAX, Math.max(1, base + n));
      item.sugerida = false;
      campo.value = item.qtd;
      desenharEdicao();
    };
    return el('div', { class: 'item' },
      el('b', {}, item.nome),
      botao('−', somar(-1), { 'aria-label': `Menos ${item.nome}` }), campo, botao('+', somar(1), { 'aria-label': `Mais ${item.nome}` }),
      el('div', { class: 'mais' },
        (ATALHOS[item.tipo] ?? []).map((n) => botao(n === CAIXA ? `Caixa ${n}` : `+${n}`, somar(n), { 'aria-label': `${item.nome}: mais ${n}` })),
        botao('Tirar', () => tirarItem(id), { class: 'texto', 'aria-label': `Tirar ${item.nome}` })));
  }

  function enviar() {
    const { ed } = st;
    const falta = oQueFalta();
    if (falta) {
      falta.campo?.().focus();
      return;
    }
    const cliente = validarCliente(ed.cliente).valor;
    ed.erro = '';
    try {
      banco.enviar({
        id: ed.envioId, comandaId: ed.comandaId, cliente: ed.nova ? cliente : null, rotulo: cliente, criadoEm: new Date().toISOString(),
        lancamentos: [...ed.itens].map(([itemId, i]) => ({
          id: i.lancamentoId, itemId, itemNome: st.itens.find((x) => x.id === itemId)?.nome ?? i.nome, qtd: i.qtd,
        })),
      });
    } catch (e) {
      ed.erro = e.message;
      desenharEdicao();
      return;
    }
    rascunhos.apagar(ed.envioId);
    st.enviado = { id: ed.envioId, comandaId: ed.comandaId, texto: `${cliente}: ${resumo(emOrdem())}` };
    // O segundo toque de um toque duplo cai onde estava o Enviar: os botões do pé esperam um instante.
    st.travado = true;
    setTimeout(() => { st.travado = false; desenhar(); }, 400);
    mostrarLista();
    history.back();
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
      el('div', { class: 'barra' }, botao('Voltar', () => history.back(), { class: 'texto' }), el('h2', {}, 'Lançar por voz')),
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
    aprovar.disabled = voz.ouvindo;
    aprovar.className = temTexto && !voz.ouvindo ? 'grande acao' : 'grande espera';
    aprovar.textContent = temTexto ? 'Aprovar texto' : `${podeFalar ? 'Fale' : 'Digite a frase'} primeiro`;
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
    abrirComanda(achada?.comandaId ?? null);
    const { ed } = st;
    const foraDaLista = [];
    for (const i of lido.itens) {
      const item = st.itens.find((x) => x.ativo && x.nome === i.nome);
      if (item) ed.itens.set(item.id, itemNovo(item, i.qtd, i.semQtd && i.qtd === qtdInicial(item.tipo)));
      else foraDaLista.push(i.nome);
    }
    // Abre a quantidade do que ainda precisa dela.
    ed.ativo = ([...ed.itens].find(([, i]) => i.qtd === null) ?? [...ed.itens][0])?.[0] ?? null;
    if (ed.nova) ed.cliente = lido.nome;
    ed.partes.nome.querySelector('input').value = ed.cliente;
    ed.ouvido = {
      frase: frase.trim(), nome: lido.nome, duvida: lido.duvida, somou: Boolean(achada), vazio: !ed.itens.size,
      semQtd: lido.itens.filter((i) => i.semQtd && !foraDaLista.includes(i.nome)).map((i) => i.nome),
      sobra: [lido.sobra, ...foraDaLista].filter(Boolean).join(', '),
    };
    desenharItens();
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
    if (st.ed || st.voz) {
      mostrarLista();
    } else if (aoVoltar && !history.state?.lancar) {
      aoVoltar();
    }
  };

  const encerrar = [
    banco.observarItens((itens) => { st.itens = itens; desenhar(); }, aoFalhar),
    banco.observarAbertas(({ abertas, doCache }) => { Object.assign(st, { abertas, doCache, carregou: true, semAcesso: st.semAcesso && doCache }); desenhar(); }, aoFalhar),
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
    st.voz?.mic.parar();
    st.voz = null;
    encerrar.forEach((f) => f());
    clearInterval(relogio);
    window.removeEventListener('popstate', aoVoltarNoAparelho);
    window.removeEventListener('online', desenhar);
    window.removeEventListener('offline', desenhar);
  };
}
