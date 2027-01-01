// Quem está com cada comanda aberta. Instrutor e caixa não mexem na mesma comanda ao mesmo tempo.
// Fica no mesmo arquivo das comandas: o GitHub só aceita uma gravação por vez, então dois não pegam juntos.

// Sem notícia do outro aparelho por este tempo, a comanda se solta sozinha: app fechado, sem bateria ou sem sinal.
const VALIDADE_MS = 150000;
const RENOVAR_MS = 60000;
// Aparelho ligado com a comanda aberta e ninguém tocando: solta, e pega de novo no próximo toque.
const PARADO_MS = 180000;
// Sobra de outro dia, para quem acabou de abrir o app não esperar à toa.
const VELHA_MS = 15 * 60000;

export function criarEdicoes({ aparelho, anterior = null, usuario, agora = Date.now }) {
  const minhas = new Map();
  const sinais = new Map();
  let resto = anterior;

  const deTodos = (estado, comandaId) => Object.entries(estado?.edicoes?.[comandaId] ?? {});
  const querida = (comandaId) => { const m = minhas.get(comandaId); return m && !m.parada ? m : null; };

  // Conta o tempo desde que o sinal foi visto aqui: o relógio do outro aparelho pode estar errado.
  function vale(comandaId, id, e) {
    if (typeof e?.nome !== 'string' || !(Math.abs(agora() - Date.parse(e.em)) < VELHA_MS)) return false;
    const chave = `${comandaId} ${id}`;
    if (sinais.get(chave)?.em !== e.em) sinais.set(chave, { em: e.em, desde: agora() });
    return agora() - sinais.get(chave).desde < VALIDADE_MS;
  }

  function bloqueio(estado, comandaId) {
    const outro = deTodos(estado, comandaId).find(([id, e]) => id !== aparelho && id !== resto && e?.papel !== usuario.papel && vale(comandaId, id, e));
    return outro ? { nome: outro[1].nome, papel: outro[1].papel } : null;
  }

  const sobrando = (comandaId, id) => id === resto || (id === aparelho && !querida(comandaId));
  const possivel = (estado, comandaId) => Object.hasOwn(estado.comandas, comandaId) && querida(comandaId) && !bloqueio(estado, comandaId);

  return {
    bloqueio,
    bloqueios: (estado) => Object.keys(estado?.edicoes ?? {}).map((id) => [id, bloqueio(estado, id)]).filter(([, b]) => b),

    pegar: (comandaId) => minhas.set(comandaId, { em: new Date(agora()).toISOString(), toque: agora(), parada: false }),
    soltar: (comandaId) => minhas.delete(comandaId),
    soltarTudo: () => minhas.clear(),

    // Toda gravação deste aparelho passa por aqui: a marca sai junto com os itens enviados.
    gravar(estado) {
      estado.edicoes ??= {};
      for (const comandaId of Object.keys(estado.edicoes)) {
        for (const [id, e] of deTodos(estado, comandaId)) {
          if (sobrando(comandaId, id) || (id !== aparelho && !vale(comandaId, id, e))) delete estado.edicoes[comandaId][id];
        }
        if (!deTodos(estado, comandaId).length) delete estado.edicoes[comandaId];
      }
      for (const comandaId of minhas.keys()) {
        if (possivel(estado, comandaId)) (estado.edicoes[comandaId] ??= {})[aparelho] = { nome: usuario.nome, papel: usuario.papel, em: minhas.get(comandaId).em };
      }
      if (!Object.keys(estado.edicoes).length) delete estado.edicoes;
    },

    // Só na primeira vez: se a aba foi duplicada, a outra continua viva e pega de novo.
    gravou() { resto = null; },

    renovar() {
      for (const m of minhas.values()) {
        if (agora() - m.toque > PARADO_MS) m.parada = true;
        else if (agora() - Date.parse(m.em) > RENOVAR_MS) m.em = new Date(agora()).toISOString();
      }
    },
    tocar() {
      for (const m of minhas.values()) {
        if (m.parada) Object.assign(m, { parada: false, em: new Date(agora()).toISOString() });
        m.toque = agora();
      }
    },

    faltaGravar(estado) {
      if (!estado) return false;
      const sobra = Object.keys(estado.edicoes ?? {}).some((c) => deTodos(estado, c).some(([id]) => sobrando(c, id)));
      return sobra || [...minhas].some(([c, m]) => possivel(estado, c) && estado.edicoes?.[c]?.[aparelho]?.em !== m.em);
    },
  };
}
