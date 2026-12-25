import { abertasComNome, acharAberta, CAIXA, horaDe, QTD_MAX, qtdInicial, somarItens, validarCliente, validarQtd } from './dominio.js';
import { botao, el, plural, quando, trocar } from './dom.js';
import { lerFrase } from './fala.js';
import { criarVoz } from './voz.js';

// Quanto cada botão soma. A caixa troca a quantidade sugerida, em vez de somar nela.
const ATALHOS = { municao: [5, 10, CAIXA], cartucho: [1, 5, 10] };

const contarItens = (envios) => envios.reduce((n, e) => n + e.lancamentos.length, 0);
// Espera antes de aceitar a confirmação, para um clique duplo não confirmar o que ninguém leu.
export const ESPERA_MS = 500;

const resumo = (itens) => itens.map((i) => `${i.nome} ${i.qtd}`).join(' · ');

export function avisoDeSaida(fila, aoFicar, aoSair) {
  const n = contarItens(fila);
  return el('div', { class: 'nota alerta', role: 'alert' },
    el('p', {}, n === 1
      ? '1 item ainda não foi enviado. Se sair agora, ele só será enviado quando você entrar de novo neste aparelho.'
      : `${n} itens ainda não foram enviados. Se sair agora, eles só serão enviados quando você entrar de novo neste aparelho.`),
    el('div', { class: 'botoes' }, botao('Ficar', aoFicar, { class: 'acao' }), botao('Sair mesmo assim', aoSair)));
}

export function montarInstrutor(raiz, { banco, saida, usuario, aoSair, aoVoltar = null }) {
  const st = {
    abertas: [], itens: [], doCache: true, carregou: false, fila: saida.listar(),
    aviso: '', confirmando: null, ed: null, voz: null, travado: false, prontoEm: 0, lista: null,
  };
  let encerrada = false;
  const ehRecepcao = usuario.papel === 'recepcao';
  const semSinal = () => st.doCache || !navigator.onLine;

  // ---------- Lista de comandas ----------

  function faixaDeEspera() {
    const presos = st.fila.filter((e) => e.estado === 'aguardando' && (semSinal() || Date.now() - new Date(e.criadoEm) > 3000));
    const n = contarItens(presos);
    return n ? el('p', { class: 'nota alerta' }, `${plural(n, 'item', 'itens')} aguardando envio. Mantenha o app aberto até o sinal voltar.`) : null;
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

  const cedo = () => Date.now() < st.prontoEm;
  function confirmar(oque) {
    st.confirmando = oque;
    st.prontoEm = oque ? Date.now() + ESPERA_MS : 0;
    if (oque) setTimeout(desenhar, ESPERA_MS + 10);
    desenhar();
  }

  function listaVazia() {
    if (st.abertas.length) return null;
    let texto = 'Nenhuma comanda aberta.';
    if (!st.carregou || st.doCache) texto = navigator.onLine ? 'Carregando comandas.' : 'Sem sinal. As comandas aparecem quando ele voltar.';
    return el('p', { class: 'vazio' }, texto);
  }

  function desenharLista() {
    // As três partes ficam: só o conteúdo muda, para a rolagem não voltar ao topo.
    if (!st.lista) {
      st.lista = [el('div', { class: 'barra' }), el('div', { class: 'corpo' }), el('div', { class: 'pe dois' })];
      raiz.replaceChildren(...st.lista);
    }
    const [barra, corpo, pe] = st.lista;
    trocar(barra,
      el('h2', {}, 'Comandas'),
      aoVoltar
        ? botao('Voltar ao caixa', () => history.back(), { class: 'texto' })
        : [el('span', {}, usuario.nome), botao('Sair', () => (st.fila.length ? confirmar('sair') : aoSair()), { class: 'texto' })]);
    trocar(corpo,
      st.confirmando === 'sair' && st.fila.length > 0 && avisoDeSaida(st.fila, () => confirmar(null), aoSair),
      st.aviso && el('p', { class: 'nota', role: 'status' }, st.aviso),
      faixaDeEspera(),
      st.fila.filter((e) => e.estado === 'recusado').map(cartaoRecusado),
      st.abertas.map((a) => botao([
        el('b', {}, a.cliente), el('span', { class: 'fraco' }, resumo(somarItens(a.lancamentos, st.itens))),
        a.repetida && el('span', { class: 'fraco' }, 'Há outra comanda com este nome.'),
        el('span', { class: 'fraco dica' }, 'Toque para somar ou apagar'),
      ], () => abrirComanda(a.comandaId), { class: 'linha', 'data-id': a.comandaId })),
      listaVazia());
    trocar(pe,
      botao('Nova comanda', () => abrirComanda(null), { disabled: st.travado }),
      botao('Falar', abrirVoz, { class: 'acao', disabled: st.travado }));
  }

  // ---------- Lançar itens numa comanda ----------

  // Sair da lista entra no histórico, para o botão voltar do Android não fechar o app.
  function sairDaLista() {
    if (!st.ed && !st.voz) history.pushState({ comanda: true }, '');
    st.voz?.mic?.parar();
    Object.assign(st, { lista: null, aviso: '', confirmando: null, voz: null, ed: null });
  }

  function abrirComanda(comandaId) {
    const aberta = st.abertas.find((a) => a.comandaId === comandaId);
    sairDaLista();
    st.ed = {
      envioId: banco.novoId(), comandaId: comandaId ?? banco.novoId(), nova: !comandaId, cliente: aberta?.cliente ?? '',
      itens: new Map(), erro: '', ouvido: null, partes: null,
    };
    montarEdicao();
  }

  function montarEdicao() {
    const { ed } = st;
    const partes = {
      titulo: el('h2'), ouvido: el('div'), teclas: el('div', { class: 'teclas' }), aviso: el('div'), itens: el('div', { class: 'corpo-itens' }),
      lancados: el('div'), erro: el('p', { role: 'alert' }), enviar: botao('Enviar', enviar, { class: 'acao' }),
      nome: el('label', {}, 'Cliente', el('input', {
        maxlength: 60, autocomplete: 'off', autocapitalize: 'words', value: ed.nova ? ed.cliente : '',
        aoDigitar: (e) => { ed.cliente = e.target.value; ed.erro = ''; desenharEdicao(); },
      })),
    };
    ed.partes = partes;
    raiz.replaceChildren(
      el('div', { class: 'barra' }, botao('Voltar', () => history.back(), { class: 'texto' }), partes.titulo),
      el('div', { class: 'corpo' }, partes.ouvido, partes.nome, partes.aviso, partes.teclas, partes.itens, partes.lancados),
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
    const aberta = st.abertas.find((a) => a.comandaId === ed.comandaId);
    partes.titulo.textContent = ed.nova ? 'Nova comanda' : aberta?.cliente ?? ed.cliente;
    partes.nome.hidden = !ed.nova;
    trocar(partes.ouvido, ed.ouvido && notaDoOuvido(ed.ouvido));

    const iguais = ed.nova ? abertasComNome(ed.cliente, st.abertas) : [];
    const varias = iguais.length > 1;
    trocar(partes.aviso, iguais.length > 0 && el('div', { class: 'nota alerta' },
      el('p', {}, varias ? 'Há mais de uma comanda aberta com esse nome.' : 'Já existe uma comanda aberta com esse nome.'),
      el('div', { class: 'botoes' }, iguais.map((a) => botao(
        varias ? `Usar a que tem ${resumo(somarItens(a.lancamentos, st.itens))}` : 'Usar a aberta',
        () => usarAberta(a.comandaId), { 'data-id': a.comandaId },
      )))));

    trocar(partes.teclas, st.itens.filter((i) => i.ativo).map((i) => botao(i.nome, () => alternarItem(i.id), { 'aria-pressed': ed.itens.has(i.id) })));
    trocar(partes.lancados, aberta && [
      el('b', {}, 'Já lançado'),
      semSinal() && el('p', { class: 'fraco' }, 'Sem sinal, só dá para apagar item que ainda não foi enviado.'),
      ...aberta.lancamentos.map(linhaLancada),
      apagarTudo(aberta),
    ]);
    partes.erro.textContent = ed.erro;
    partes.enviar.textContent = ed.itens.size ? `Enviar ${plural(ed.itens.size, 'item', 'itens')}` : 'Enviar';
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
    Object.assign(ed, { nova: true, comandaId: banco.novoId(), cliente: ed.ouvido.nome });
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

  function apagarTudo(aberta) {
    const meus = aberta.lancamentos.filter(podeApagar);
    if (!meus.length) return null;
    const inteira = meus.length === aberta.lancamentos.length;
    const semAcao = meus.some(presoSemSinal);
    const quantos = plural(meus.length, 'item', 'itens');
    if (st.confirmando !== 'comanda') {
      const texto = inteira ? 'Apagar comanda' : `Apagar ${meus.length === 1 ? 'meu' : 'meus'} ${quantos}`;
      return el('div', { class: 'botoes tudo' }, botao(texto, () => confirmar('comanda'), { class: 'apagar', disabled: semAcao }));
    }
    return el('div', { class: 'nota' },
      el('p', {}, `Apagar ${quantos} de ${aberta.cliente}?`),
      el('div', { class: 'botoes' },
        botao('Não', () => confirmar(null)),
        botao('Apagar tudo', () => cancelarTodos(aberta), { class: 'apagar mesmo', disabled: cedo() || semAcao })));
  }

  function cancelarTodos({ comandaId, cliente }) {
    const { ed } = st;
    // O botão pode ser de um desenho anterior: vale a lista de agora.
    const lancamentos = st.abertas.find((a) => a.comandaId === comandaId)?.lancamentos ?? [];
    const meus = lancamentos.filter(podeApagar);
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

  function alternarItem(id) {
    const { ed } = st;
    if (!ed.itens.delete(id)) ed.itens.set(id, itemNovo(st.itens.find((i) => i.id === id)));
    ed.erro = '';
    desenharItens();
    desenharEdicao();
  }

  function desenharItens() {
    const { ed } = st;
    ed.partes.itens.replaceChildren(...[...ed.itens.values()].map((item) => {
      const campo = el('input', {
        inputmode: 'numeric', autocomplete: 'off', maxlength: 4, 'aria-label': `Quantidade de ${item.nome}`, value: item.qtd ?? '',
        aoDigitar: () => { item.sugerida = false; item.qtd = /^\d+$/.test(campo.value.trim()) ? Number(campo.value) : NaN; },
      });
      const somar = (n) => () => {
        const base = n === CAIXA && item.sugerida ? 0 : item.qtd || 0;
        item.qtd = Math.min(QTD_MAX, Math.max(1, base + n));
        item.sugerida = false;
        campo.value = item.qtd;
      };
      return el('div', { class: 'item' },
        el('b', {}, item.nome),
        botao('−', somar(-1), { 'aria-label': `Menos ${item.nome}` }), campo, botao('+', somar(1), { 'aria-label': `Mais ${item.nome}` }),
        ATALHOS[item.tipo] && el('div', { class: 'mais' }, ATALHOS[item.tipo].map((n) => botao(
          n === CAIXA ? `Caixa ${n}` : `+${n}`, somar(n), { 'aria-label': `${item.nome}: mais ${n}` },
        ))));
    }));
  }

  function conferir() {
    const { ed } = st;
    const v = validarCliente(ed.cliente);
    if (ed.nova && !v.ok) return v.erro;
    if (!ed.itens.size) return 'Escolha pelo menos um item.';
    const errado = [...ed.itens.values()].find((i) => !validarQtd(i.qtd));
    if (errado && errado.qtd === null) return `Informe a quantidade de ${errado.nome}.`;
    return errado ? `A quantidade de ${errado.nome} deve ser de 1 a ${QTD_MAX}.` : null;
  }

  function enviar() {
    const { ed } = st;
    ed.erro = conferir() ?? '';
    if (!ed.erro) {
      const cliente = validarCliente(ed.cliente).valor;
      try {
        banco.enviar({
          id: ed.envioId, comandaId: ed.comandaId, cliente: ed.nova ? cliente : null, rotulo: cliente, criadoEm: new Date().toISOString(),
          lancamentos: [...ed.itens].map(([itemId, i]) => ({
            id: i.lancamentoId, itemId, itemNome: st.itens.find((x) => x.id === itemId)?.nome ?? i.nome, qtd: i.qtd,
          })),
        });
      } catch (e) {
        ed.erro = e.message;
      }
    }
    if (ed.erro) {
      desenharEdicao();
      return;
    }
    // O segundo toque de um toque duplo cai onde estava o Enviar: os botões do pé esperam um instante.
    st.travado = true;
    setTimeout(() => { st.travado = false; desenhar(); }, 400);
    mostrarLista();
    history.back();
  }

  // ---------- Lançar por voz ----------

  function abrirVoz() {
    sairDaLista();
    const campo = el('textarea', { rows: 4, maxlength: 600, aoDigitar: () => mudarVoz(voz, { erro: '' }) });
    const partes = { campo, microfone: el('div', { class: 'corpo-itens' }), limpar: el('div', { class: 'corpo-itens' }) };
    // "antes" guarda o que já foi dito: cada fala nova entra no fim.
    const voz = { ouvindo: false, erro: '', antes: '', partes, mic: null };
    partes.aprovar = botao('Aprovar texto', () => {
      if (campo.value.trim()) preencherComanda(campo.value);
      else mudarVoz(voz, { erro: 'Fale ou digite a frase.' });
    }, { class: 'acao' });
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
    let ajuda = 'Toque e diga nome, quantidade e calibre.';
    if (temTexto) ajuda = 'Pausado. Continue falando, corrija o texto ou aprove.';
    if (voz.ouvindo) ajuda = 'Ouvindo. Toque em Pausar para conversar ou conferir.';
    if (!voz.mic.disponivel) ajuda = 'O microfone não está disponível neste navegador. Digite a frase ou use o microfone do teclado.';
    else if (!navigator.onLine) ajuda = 'A voz precisa de internet. Digite a frase ou lance tocando.';
    let [nome, rotulo] = temTexto ? ['Continuar', 'Continuar a falar'] : ['Falar', 'Começar a falar'];
    if (voz.ouvindo) [nome, rotulo] = ['Pausar', 'Pausar'];
    // Ouvindo, o texto é da voz: corrigir ou aprovar no meio perderia o que ainda está chegando.
    campo.readOnly = voz.ouvindo;
    aprovar.disabled = voz.ouvindo;
    trocar(limpar, temTexto && !voz.ouvindo && el('div', { class: 'botoes' }, botao('Limpar', () => {
      campo.value = '';
      mudarVoz(voz, { erro: '' });
    })));
    trocar(microfone,
      podeFalar && botao(nome, () => {
        if (voz.ouvindo) {
          voz.mic.parar();
          return;
        }
        mudarVoz(voz, { ouvindo: true, erro: '', antes: campo.value.trim() });
        voz.mic.iniciar();
      }, { class: voz.ouvindo ? 'acao microfone ouvindo' : 'acao microfone', 'aria-label': rotulo }),
      el('p', { class: 'fraco centro' }, ajuda),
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
    if (e.code !== 'sem-acesso') st.aviso = 'Não foi possível atualizar as comandas. Feche e abra o app.';
    desenhar();
  };
  const aoVoltarNoAparelho = () => {
    if (st.ed || st.voz) {
      if (st.ed?.itens.size) st.aviso = `Os itens de ${st.ed.cliente.trim() || 'uma comanda sem nome'} não foram enviados.`;
      mostrarLista();
    } else if (aoVoltar && !history.state?.lancar) {
      aoVoltar();
    }
  };

  const encerrar = [
    banco.observarItens((itens) => { st.itens = itens; desenhar(); }, aoFalhar),
    banco.observarAbertas(({ abertas, doCache }) => { Object.assign(st, { abertas, doCache, carregou: true }); desenhar(); }, aoFalhar),
    saida.observar((fila) => { st.fila = fila; desenhar(); }),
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
