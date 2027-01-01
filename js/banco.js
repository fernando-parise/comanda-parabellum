// Mesma interface do banco do Firebase, para as telas não saberem a diferença.
import { montarAbertas, montarCobrancas, ocupadaPor, SEM_NOME, validarCliente, validarQtd } from './dominio.js';
import { criarEdicoes } from './edicoes.js';

const MOTIVO_RECUSA = 'O envio não foi aceito. Tente de novo; se continuar, avise o responsável.';
const JA_COBRADO = 'Este item já foi cobrado e não foi apagado. Avise o caixa.';
const FALHAS_ATE_AVISAR = 2;
// A recepção olha até 7 dias para trás. O que sai do arquivo continua no histórico do repositório.
const GUARDAR_MS = 9 * 86400000;

const erroCom = (code, mensagem) => Object.assign(new Error(mensagem), { code });
const mudou = () => erroCom('mudou', 'A comanda mudou. Confira de novo.');
const ocupada = (quem) => erroCom('ocupada', `${ocupadaPor(quem)}. Espere terminar.`);
const recusado = () => erroCom('recusado', MOTIVO_RECUSA);

const idValido = (id) => typeof id === 'string' && /^[A-Za-z0-9][\w-]{0,63}$/.test(id);
const pegar = (mapa, id) => (Object.hasOwn(mapa, id) ? mapa[id] : null);
const data = (x) => (x ? new Date(x) : null);

const legivel = (l) => idValido(l?.comandaId) && validarQtd(l.qtd) && typeof l.itemId === 'string' && typeof l.itemNome === 'string' && !Number.isNaN(Date.parse(l.criadoEm));
function podar(estado) {
  const limite = Date.now() - GUARDAR_MS;
  const emUso = new Set();
  for (const [id, l] of Object.entries(estado.lancamentos)) {
    if (Date.parse(l?.cobradoEm ?? l?.canceladoEm) < limite) delete estado.lancamentos[id];
    else emUso.add(l?.comandaId);
  }
  for (const id of Object.keys(estado.comandas)) if (!emUso.has(id)) delete estado.comandas[id];
}
const paraTela = ([id, l]) => ({
  ...l, id, criadoEm: data(l.criadoEm), recebidoEm: data(l.recebidoEm), cobradoEm: data(l.cobradoEm), canceladoEm: data(l.canceladoEm),
});

export function criarBanco({ arquivo, usuario, saida, itens, ritmo = 4000, aoMudarAcesso = () => {}, edicoes = criarEdicoes({ aparelho: crypto.randomUUID(), usuario }) }) {
  const ehRecepcao = usuario.papel === 'recepcao';
  const emCurso = new Map();
  // Quantidades baixadas que ainda estão sendo gravadas: a tela já mostra o total novo.
  const ajustando = new Map();
  const telas = new Set();
  const parar = [];
  let falhas = FALHAS_ATE_AVISAR;
  let relogio = null;
  let encerrado = false;
  let travado = false;
  let busca = { em: null, falhou: false };
  let lidas = 0;
  let terminadas = 0;
  const vendoBusca = new Set();

  const agora = () => new Date().toISOString();
  // Envio que outra pessoa deixou neste aparelho sobe com o nome de quem lançou.
  const autorDe = ({ autor }) => (typeof autor?.uid === 'string' && typeof autor.nome === 'string' ? autor : usuario);
  const mudar = (mudanca) => arquivo.mudar((estado) => { mudanca(estado); podar(estado); edicoes.gravar(estado); }).then(edicoes.gravou);
  const buscarEnvio = (id) => saida.listar().find((e) => e.id === id);
  const lancamento = (envio, l, recebidoEm) => ({
    comandaId: envio.comandaId, itemId: l.itemId, itemNome: l.itemNome, qtd: l.qtd,
    autorUid: autorDe(envio).uid, autorNome: autorDe(envio).nome, criadoEm: envio.criadoEm, recebidoEm, situacao: 'aberto',
  });
  const cancelado = (l) => Object.assign(l, { situacao: 'cancelado', canceladoPor: usuario.uid, canceladoEm: agora() });

  // O que está no servidor mais o que este aparelho ainda não conseguiu enviar.
  function ver() {
    const estado = arquivo.estado() ?? { comandas: {}, lancamentos: {} };
    const nomes = Object.fromEntries(Object.entries(estado.comandas).map(([id, c]) => [id, c?.cliente]).filter(([, n]) => typeof n === 'string'));
    const lista = Object.entries(estado.lancamentos).filter(([, l]) => legivel(l)).map(paraTela);
    const cancelando = new Set();
    for (const envio of saida.listar().filter((e) => e.estado === 'aguardando')) {
      if (envio.cliente !== null) nomes[envio.comandaId] ??= envio.cliente;
      for (const l of envio.lancamentos) {
        if (l.cancelado) cancelando.add(l.id);
        else if (!pegar(estado.lancamentos, l.id)) lista.push(paraTela([l.id, lancamento(envio, l, null)]));
      }
    }
    for (const { id, para } of [...ajustando.values()].flat()) {
      const l = lista.find((x) => x.id === id);
      if (l && para) l.qtd = para;
      else cancelando.add(id);
    }
    return { nomes, lancamentos: lista.filter((l) => !cancelando.has(l.id)) };
  }

  let bloqueadas = '[]';
  const verBloqueadas = () => JSON.stringify(edicoes.bloqueios(arquivo.estado()));
  const avisarTelas = () => {
    bloqueadas = verBloqueadas();
    telas.forEach((t) => t.emitir());
  };

  // Falhou, fica para a próxima consulta. A espera curta deixa a marca sair na mesma gravação dos itens.
  let acertando = null;
  function acertarEdicoes() {
    acertando ??= new Promise((r) => { setTimeout(r, 50); })
      .then(() => edicoes.faltaGravar(arquivo.estado()) && mudar(() => {}))
      .catch(() => {})
      .then(() => { acertando = null; });
  }

  function avisarErro(e) {
    // 401 pode ser celular perdido com a chave cancelada: os nomes saem da tela.
    const recusada = e.status === 401;
    if (recusada) falhas = Math.max(falhas, FALHAS_ATE_AVISAR);
    if (e.code !== 'falha') aoMudarAcesso(e);
    // A tela precisa saber da recusa antes de ver a lista vazia.
    telas.forEach((t) => t.erro(e));
    if (recusada) arquivo.esquecer();
  }

  function observar(emitir, erro) {
    const tela = { emitir, erro };
    telas.add(tela);
    emitir();
    return () => telas.delete(tela);
  }

  // Envio repetido não duplica: o que já está lá fica como está.
  function aplicarEnvio(estado, envio) {
    const comanda = pegar(estado.comandas, envio.comandaId);
    if (!comanda) {
      // Somou numa comanda que ainda não subiu: o rótulo traz o nome.
      const v = validarCliente(envio.cliente ?? envio.rotulo);
      if (!v.ok || !idValido(envio.comandaId)) throw recusado();
      estado.comandas[envio.comandaId] = { cliente: v.valor, criadoPor: autorDe(envio).uid, criadoEm: envio.criadoEm };
    }
    for (const l of envio.lancamentos) {
      let guardado = pegar(estado.lancamentos, l.id);
      if (!guardado) {
        if (!idValido(l.id) || !validarQtd(l.qtd) || !Object.hasOwn(itens, l.itemId)) throw recusado();
        guardado = lancamento(envio, l, agora());
        estado.lancamentos[l.id] = guardado;
      }
      if (l.cancelado && guardado.situacao === 'aberto' && guardado.autorUid === autorDe(envio).uid) cancelado(guardado);
    }
  }

  // Baixar a quantidade não apaga quem lançou: fica escrito quanto era, quem mudou e quando.
  function aplicarAjuste(estado, { id, de, para }) {
    const l = pegar(estado.lancamentos, id);
    if (!l || l.situacao !== 'aberto' || l.qtd !== de || !(ehRecepcao || l.autorUid === usuario.uid)) throw mudou();
    const preso = edicoes.bloqueio(estado, l.comandaId);
    if (preso) throw ocupada(preso);
    if (!para) cancelado(l);
    else Object.assign(l, { qtd: para, ajustes: [...(Array.isArray(l.ajustes) ? l.ajustes : []), { de, para, uid: usuario.uid, nome: usuario.nome, em: agora() }] });
  }

  async function tentar(id) {
    for (;;) {
      const envio = buscarEnvio(id);
      if (!envio) return 'enviado';
      try {
        await mudar((estado) => aplicarEnvio(estado, envio));
        travado = false;
      } catch (e) {
        if (e.code === 'recusado') {
          saida.recusar(id, MOTIVO_RECUSA);
          return 'recusado';
        }
        travado = e.code === 'sem-gravar' || e.code === 'publico';
        if (e.code === 'sem-acesso' || travado) avisarErro(e);
        return 'aguardando';
      }
      const noServidor = arquivo.estado().lancamentos;
      if (envio.lancamentos.some((l) => l.cancelado && pegar(noServidor, l.id)?.situacao === 'cobrado')) {
        saida.recusar(id, JA_COBRADO);
        return 'recusado';
      }
      // Cancelado enquanto subia: volta para gravar o cancelamento.
      const depois = buscarEnvio(id);
      if (!depois || JSON.stringify(depois.lancamentos) === JSON.stringify(envio.lancamentos)) {
        saida.remover(id);
        return 'enviado';
      }
    }
  }

  function tentarUmaVez(id) {
    if (!emCurso.has(id)) emCurso.set(id, tentar(id).finally(() => emCurso.delete(id)));
    return emCurso.get(id);
  }

  function contarBusca(mudanca) {
    busca = { ...busca, ...mudanca };
    vendoBusca.forEach((cb) => cb(busca));
  }

  const retomar = () => Promise.all(saida.listar().filter((e) => e.estado === 'aguardando').map((e) => tentarUmaVez(e.id)));

  async function consultar() {
    clearTimeout(relogio);
    const jaTerminadas = terminadas;
    const antes = falhas >= FALHAS_ATE_AVISAR;
    try {
      await arquivo.ler();
      lidas += 1;
      falhas = 0;
      contarBusca({ em: new Date(), falhou: false });
      if (!travado) aoMudarAcesso(null);
      if (!encerrado) {
        retomar();
        edicoes.renovar();
        if (edicoes.faltaGravar(arquivo.estado())) acertarEdicoes();
      }
    } catch (e) {
      // Outra busca terminou durante esta: a mesma queda não conta duas vezes.
      if (terminadas === jaTerminadas) falhas += 1;
      if (falhas >= FALHAS_ATE_AVISAR) contarBusca({ falhou: true });
      if (e.code === 'sem-acesso' || e.code === 'falha') avisarErro(e);
    }
    terminadas += 1;
    if (encerrado) return;
    if (antes !== (falhas >= FALHAS_ATE_AVISAR) || bloqueadas !== verBloqueadas()) avisarTelas();
    clearTimeout(relogio);
    relogio = setTimeout(consultar, ritmo);
  }

  parar.push(arquivo.observar(avisarTelas), saida.observar(avisarTelas));
  consultar();

  function mudarTodos(ids, serve, mudanca) {
    return mudar((estado) => {
      const alvos = ids.map((id) => pegar(estado.lancamentos, id));
      if (!alvos.length || !alvos.every((l, i) => l && serve(l, i))) throw mudou();
      const preso = alvos.map((l) => edicoes.bloqueio(estado, l.comandaId)).find(Boolean);
      if (preso) throw ocupada(preso);
      alvos.forEach(mudanca);
    });
  }

  return {
    novoId: () => crypto.randomUUID(),
    consultar,

    // Quem tocou em Atualizar sabe na hora se não deu, mesmo que seja a primeira falha.
    async atualizar() {
      const jaLidas = lidas;
      await consultar();
      if (lidas === jaLidas) contarBusca({ falhou: true });
    },
    observarBusca(cb) {
      vendoBusca.add(cb);
      cb(busca);
      return () => vendoBusca.delete(cb);
    },

    observarItens(cb) {
      cb(Object.entries(itens).map(([id, i]) => ({ id, ...i })).sort((a, b) => a.ordem - b.ordem));
      return () => {};
    },

    observarAbertas: (cb, erro) => observar(() => {
      const { nomes, lancamentos } = ver();
      const abertas = montarAbertas(lancamentos, nomes).map((a) => ({ ...a, ocupada: edicoes.bloqueio(arquivo.estado(), a.comandaId) }));
      cb({ abertas, doCache: falhas >= FALHAS_ATE_AVISAR });
    }, erro),

    observarCobradas: (desde, cb, erro) => observar(() => {
      const { nomes, lancamentos } = ver();
      cb(montarCobrancas(lancamentos.filter((l) => l.cobradoEm >= desde)).map((c) => ({ ...c, cliente: nomes[c.comandaId] ?? SEM_NOME })));
    }, erro),

    // Marca a comanda como aberta neste aparelho, para o outro lado esperar.
    ocupar(comandaId) {
      edicoes.pegar(comandaId);
      acertarEdicoes();
    },
    soltar(comandaId) {
      edicoes.soltar(comandaId);
      acertarEdicoes();
    },
    tocar() {
      edicoes.tocar();
      if (edicoes.faltaGravar(arquivo.estado())) acertarEdicoes();
    },

    enviar(envio) {
      if (!emCurso.has(envio.id)) saida.guardar({ autor: { uid: usuario.uid, nome: usuario.nome }, ...envio });
      return tentarUmaVez(envio.id);
    },
    // O que aumentou e o que baixou sobem na mesma gravação. Se baixar falhar, o que aumentou segue pela fila.
    async ajustar(envio, ajustes) {
      const comAutor = { autor: { uid: usuario.uid, nome: usuario.nome }, ...envio };
      const temNovo = envio.lancamentos.length > 0;
      ajustando.set(envio.id, ajustes);
      if (temNovo) saida.guardar(comAutor);
      avisarTelas();
      try {
        await Promise.all(emCurso.values());
        await mudar((estado) => {
          if (temNovo) aplicarEnvio(estado, comAutor);
          ajustes.forEach((a) => aplicarAjuste(estado, a));
        });
      } finally {
        ajustando.delete(envio.id);
        avisarTelas();
        if (temNovo) tentarUmaVez(envio.id);
      }
    },
    retomar,
    async reenviar(id) {
      const envio = buscarEnvio(id);
      if (!envio) return 'enviado';
      if (!emCurso.has(id)) saida.guardar(envio);
      return tentarUmaVez(id);
    },
    descartar(id) {
      if (buscarEnvio(id)?.estado === 'recusado') saida.remover(id);
    },

    async cancelar(id, { enviado = true } = {}) {
      const envio = enviado ? null : saida.listar().find((e) => e.lancamentos.some((l) => l.id === id));
      if (envio) {
        saida.guardar({ ...envio, lancamentos: envio.lancamentos.map((l) => (l.id === id ? { ...l, cancelado: true } : l)) });
        tentarUmaVez(envio.id);
        return;
      }
      await mudarTodos([id], (l) => l.situacao === 'aberto' && (ehRecepcao || l.autorUid === usuario.uid), cancelado);
    },

    // As quantidades são as que o caixa leu na pergunta: se uma mudou no caminho, ele confere de novo.
    async cobrar(ids, qtds) {
      const cobrancaId = crypto.randomUUID();
      const cobradoEm = agora();
      await mudarTodos(ids, (l, i) => ehRecepcao && l.situacao === 'aberto' && (!qtds || l.qtd === qtds[i]), (l) => {
        Object.assign(l, { situacao: 'cobrado', cobrancaId, cobradoPor: usuario.uid, cobradoEm });
      });
      return cobrancaId;
    },

    desfazer: (cobrancaId) => mudar((estado) => {
      const alvos = Object.values(estado.lancamentos).filter((l) => l?.situacao === 'cobrado' && l.cobrancaId === cobrancaId);
      if (!alvos.length || !ehRecepcao) throw mudou();
      for (const l of alvos) {
        l.situacao = 'aberto';
        for (const campo of ['cobrancaId', 'cobradoPor', 'cobradoEm']) delete l[campo];
      }
    }),

    async corrigirNome(comandaId, nome) {
      const v = validarCliente(nome);
      if (!v.ok) throw new Error(v.erro);
      await mudar((estado) => {
        const comanda = pegar(estado.comandas, comandaId);
        if (!comanda) throw mudou();
        comanda.cliente = v.valor;
      });
    },

    encerrar() {
      encerrado = true;
      edicoes.soltarTudo();
      acertarEdicoes();
      clearTimeout(relogio);
      telas.clear();
      vendoBusca.clear();
      parar.forEach((f) => f());
    },
  };
}
