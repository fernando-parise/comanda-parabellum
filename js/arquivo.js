// O "banco" do teste: um arquivo JSON num repositório privado do GitHub, lido e gravado pela API.
const API = 'https://api.github.com/repos/';
const TENTATIVAS = 10;
const TEMPO_MAXIMO = 15000;
const ESPERA_DO_LIMITE = 60000;
const LEITURAS_VELHAS = 3;

const MENSAGENS = {
  'sem-conexao': 'Sem conexão. Tente de novo quando o sinal voltar.',
  'sem-acesso': 'A chave não vale mais. Troque por uma nova.',
  'sem-gravar': 'A chave não deixa gravar. Fale com o responsável.',
  ocupado: 'O servidor pediu para esperar um pouco. Tente de novo em instantes.',
  publico: 'O repositório das comandas está público. Deixe como privado antes de usar.',
  falha: 'Não foi possível ler as comandas. Avise o responsável.',
};
export const erroDe = (code) => Object.assign(new Error(MENSAGENS[code]), { code });
const CONFLITO = Symbol('conflito');

const ehMapa = (x) => typeof x === 'object' && x !== null && !Array.isArray(x);
const ehEstado = (e) => ehMapa(e) && e.versao === 1 && typeof e.id === 'string' && Number.isInteger(e.rev) && ehMapa(e.comandas) && ehMapa(e.lancamentos);
const estadoNovo = () => ({ versao: 1, id: crypto.randomUUID(), rev: 0, pessoas: {}, comandas: {}, lancamentos: {} });

function paraBase64(texto) {
  let binario = '';
  for (const b of new TextEncoder().encode(texto)) binario += String.fromCharCode(b);
  return btoa(binario);
}
const deBase64 = (b64) => new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\s/g, '')), (c) => c.charCodeAt(0)));

// Arquivo ilegível é erro, nunca "vazio": tratar como vazio apagaria as comandas na gravação seguinte.
function abrirConteudo(corpo) {
  try {
    const estado = corpo.encoding === 'base64' ? JSON.parse(deBase64(corpo.content)) : null;
    if (ehEstado(estado) && typeof corpo.sha === 'string') return estado;
  } catch { /* cai no erro abaixo */ }
  throw erroDe('falha');
}

export function criarArquivo({
  buscar = (...a) => fetch(...a), repo, chave, copia = null,
  esperar = (ms) => new Promise((r) => { setTimeout(r, ms); }), agora = Date.now,
}) {
  let atual = ehEstado(copia) ? { estado: copia, sha: null, etag: null } : null;
  let paradoAte = 0;
  let velha = { sha: null, vezes: 0 };
  let gravando = false;
  let esquecidas = 0;
  const fila = [];
  const ouvintes = new Set();

  const adotar = (novo) => {
    const mudou = !atual || atual.estado.id !== novo.estado.id || atual.estado.rev !== novo.estado.rev;
    atual = novo;
    if (mudou) ouvintes.forEach((cb) => cb(atual.estado));
  };

  async function pedir(caminho, { method = 'GET', body, etag } = {}) {
    if (agora() < paradoAte) throw erroDe('ocupado');
    let r;
    let corpo = null;
    try {
      r = await buscar(`${API}${repo}${caminho}`, {
        method,
        body,
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: `Bearer ${chave}`,
          ...(etag && { 'If-None-Match': etag }),
        },
        cache: 'no-store',
        credentials: 'omit',
        redirect: 'error',
        referrerPolicy: 'no-referrer',
        signal: AbortSignal.timeout(TEMPO_MAXIMO),
      });
      if (r.status !== 304) corpo = await r.json();
    } catch {
      throw erroDe('sem-conexao');
    }
    if (r.ok || r.status === 304) return { status: r.status, corpo, etag: r.headers.get('etag') };
    if (r.status >= 500) throw erroDe('sem-conexao');
    if (r.status === 429 || (r.status === 403 && (r.headers.get('x-ratelimit-remaining') === '0' || /rate limit/i.test(corpo?.message)))) {
      const volta = r.headers.get('x-ratelimit-remaining') === '0' ? Number(r.headers.get('x-ratelimit-reset')) * 1000 : 0;
      paradoAte = Math.max(volta, agora() + ESPERA_DO_LIMITE);
      throw erroDe('ocupado');
    }
    if (method === 'PUT' && r.status === 403) throw erroDe('sem-gravar');
    if (method === 'PUT' && [409, 422].includes(r.status)) throw CONFLITO;
    if ([401, 403, 404].includes(r.status)) throw Object.assign(erroDe('sem-acesso'), { status: r.status });
    throw erroDe('falha');
  }

  async function conferirRepositorio() {
    const { corpo } = await pedir('');
    if (corpo.private !== true) throw erroDe('publico');
  }

  async function ler() {
    const antes = esquecidas;
    const r = await pedir('/contents/comandas.json', { etag: atual?.etag });
    if (r.status === 304) return;
    // Acima de 1 MB o GitHub manda só o sha, e o conteúdo vem por outra rota.
    const corpo = r.corpo.encoding !== 'none' ? r.corpo : (await pedir(`/git/blobs/${r.corpo.sha}`).catch((e) => {
      throw e.status === 404 ? erroDe('falha') : e;
    })).corpo;
    const novo = { estado: abrirConteudo(corpo), sha: r.corpo.sha, etag: r.etag };
    // Uma resposta que saiu antes da última gravação chega velha. Se insiste, o arquivo é que voltou atrás no GitHub.
    if (atual?.estado.id === novo.estado.id && novo.estado.rev < atual.estado.rev) {
      velha = { sha: novo.sha, vezes: velha.sha === novo.sha ? velha.vezes + 1 : 1 };
      if (velha.vezes < LEITURAS_VELHAS) return;
    }
    // Saiu antes de a chave ser recusada: não traz os nomes de volta.
    if (antes !== esquecidas) throw erroDe('sem-conexao');
    adotar(novo);
  }

  async function lerOuComecar(criar) {
    try {
      await ler();
      return atual;
    } catch (e) {
      if (criar && e.status === 404) return { estado: estadoNovo(), sha: undefined };
      throw e;
    }
  }

  // Uma recusa não pode deixar resto nem derrubar as outras mudanças do lote.
  function aplicar(lote, base) {
    let estado = base;
    const recusas = new Map();
    for (const m of lote) {
      const tentativa = structuredClone(estado);
      try {
        m.mudanca(tentativa);
        estado = tentativa;
      } catch (e) {
        recusas.set(m, e);
      }
    }
    return { estado, recusas };
  }

  async function gravarLote(lote) {
    for (let i = 0; i < TENTATIVAS; i += 1) {
      // Confere de novo a cada gravação: se o repositório virar público, nenhum nome a mais sai daqui.
      const [base] = await Promise.all([lerOuComecar(lote.some((m) => m.criar)), conferirRepositorio()]);
      const { estado, recusas } = aplicar(lote, base.estado);
      const comecou = base.sha !== undefined;
      if (comecou && JSON.stringify(estado) === JSON.stringify(base.estado)) return recusas;
      estado.rev += 1;
      try {
        const r = await pedir('/contents/comandas.json', {
          method: 'PUT',
          body: JSON.stringify({ message: 'Comandas', content: paraBase64(JSON.stringify(estado)), sha: base.sha ?? undefined }),
        });
        adotar({ estado, sha: r.corpo.content.sha, etag: null });
        return recusas;
      } catch (e) {
        if (e !== CONFLITO) throw e;
        // Outro aparelho gravou no meio: lê de novo e refaz em cima do que ele deixou.
        await esperar(Math.random() * Math.min(3000, 250 * 2 ** i));
      }
    }
    throw erroDe('ocupado');
  }

  async function esvaziar() {
    if (gravando) return;
    gravando = true;
    while (fila.length) {
      const lote = fila.splice(0);
      try {
        const recusas = await gravarLote(lote);
        lote.forEach((m) => (recusas.has(m) ? m.falhou(recusas.get(m)) : m.pronto()));
      } catch (e) {
        lote.forEach((m) => m.falhou(e));
      }
    }
    gravando = false;
  }

  const enfileirar = (mudanca, criar) => new Promise((pronto, falhou) => {
    fila.push({ mudanca, criar, pronto, falhou });
    esvaziar();
  });

  return {
    estado: () => atual?.estado ?? null,
    ler,
    // A mudança pode rodar mais de uma vez, sempre sobre o estado mais novo.
    mudar: (mudanca) => enfileirar(mudanca, false),
    criar: (mudanca) => enfileirar(mudanca, true),
    conferirRepositorio,
    // Chave cancelada: os nomes saem da memória. Se o acesso voltar, a próxima leitura traz de novo.
    esquecer() {
      esquecidas += 1;
      if (!atual) return;
      atual = null;
      ouvintes.forEach((cb) => cb(null));
    },
    observar(cb) {
      ouvintes.add(cb);
      return () => ouvintes.delete(cb);
    },
  };
}
