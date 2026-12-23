// Caixa de saída: tudo o que foi enviado fica guardado no aparelho até o servidor confirmar.
const ehEnvio = (e) => Boolean(e) && typeof e.id === 'string' && typeof e.comandaId === 'string' && Array.isArray(e.lancamentos);

// Por aparelho e por pessoa, e não por instância: quem abriu a tela depois também precisa saber.
const ouvintesDe = new WeakMap();
function pegarOuvintes(storage, chave) {
  if (!ouvintesDe.has(storage)) ouvintesDe.set(storage, new Map());
  const porChave = ouvintesDe.get(storage);
  if (!porChave.has(chave)) porChave.set(chave, new Set());
  return porChave.get(chave);
}

export function criarSaida(storage, uid) {
  const chave = `comanda:saida:${uid}`;
  const ouvintes = pegarOuvintes(storage, chave);

  function listar() {
    try {
      const lista = JSON.parse(storage.getItem(chave) ?? '[]');
      return Array.isArray(lista) ? lista.filter(ehEnvio) : [];
    } catch {
      return [];
    }
  }

  function gravar(lista) {
    try {
      storage.setItem(chave, JSON.stringify(lista));
    } catch {
      throw new Error('Não foi possível guardar no aparelho.');
    }
    ouvintes.forEach((cb) => cb(lista));
  }

  const trocar = (envio) => {
    const lista = listar();
    const i = lista.findIndex((e) => e.id === envio.id);
    if (i < 0) lista.push(envio);
    else lista[i] = envio;
    gravar(lista);
  };

  return {
    listar,
    guardar: (envio) => trocar({ ...envio, estado: 'aguardando', motivo: null }),
    remover: (id) => gravar(listar().filter((e) => e.id !== id)),
    recusar(id, motivo) {
      const envio = listar().find((e) => e.id === id);
      if (envio) trocar({ ...envio, estado: 'recusado', motivo });
    },
    observar(cb) {
      ouvintes.add(cb);
      cb(listar());
      // Outra aba do mesmo aparelho.
      const deOutraAba = (e) => { if (e.key === chave) cb(listar()); };
      globalThis.addEventListener?.('storage', deOutraAba);
      return () => {
        ouvintes.delete(cb);
        globalThis.removeEventListener?.('storage', deOutraAba);
      };
    },
  };
}
