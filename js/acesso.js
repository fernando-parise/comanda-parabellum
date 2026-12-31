// Quem está usando este aparelho e a chave dele, guardadas só no navegador.
import { normalizarNome, validarCliente } from './dominio.js';
import { criarArquivo } from './arquivo.js';
import { dataLocal, lerValidade } from './validade.js';

const ACESSO = 'comanda-teste:acesso';
const COPIA = 'comanda-teste:copia';
const ADIADO = 'comanda-teste:aviso';
const PAPEIS = ['instrutor', 'recepcao'];
const CHAVE_VALIDA = /^github_pat_\w{20,}$/;

// Quem cola a mensagem inteira também acerta: só a chave interessa.
const acharChave = (texto) => String(texto ?? '').match(/github_pat_\w+/)?.[0] ?? String(texto ?? '').trim();

const RECUSADA = 'Esta chave não vale: venceu, foi apagada no GitHub ou foi copiada pela metade. Peça uma nova ao responsável.';
const SEM_ALCANCE = 'A chave existe, mas não abre as comandas. O responsável precisa criar uma para o repositório comanda-parabellum-dados.';

const apelido = (nome) => normalizarNome(nome).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export function criarAcesso({ storage, repo, buscar }) {
  let fechado = false;

  function ler(chave) {
    try {
      return JSON.parse(storage.getItem(chave));
    } catch {
      return null;
    }
  }
  function acessoGuardado() {
    const a = ler(ACESSO);
    const ok = CHAVE_VALIDA.test(a?.chave) && PAPEIS.includes(a.papel) && validarCliente(a.nome).ok && a.uid === apelido(a.nome);
    return ok ? a : null;
  }
  // A cópia só serve para abrir sem sinal: sem lugar para ela, o app segue.
  function guardarCopia(estado) {
    // Outra aba pode ter saído enquanto uma resposta estava a caminho.
    if (!estado || fechado || !acessoGuardado()) return;
    try {
      storage.setItem(COPIA, JSON.stringify(estado));
    } catch { /* segue sem cópia */ }
  }

  // A chave só fica guardada depois de abrir e gravar no repositório.
  async function adotarChave(pessoa, digitada, digitadaValidade) {
    const chave = acharChave(digitada);
    if (/^gh[a-z]_/.test(chave)) throw new Error('Esta chave abre todos os seus repositórios. Crie uma "fine-grained", só para o das comandas.');
    if (!CHAVE_VALIDA.test(chave)) throw new Error('Isto não parece uma chave. Ela começa com github_pat_.');
    const vence = lerValidade(digitadaValidade);

    const arquivo = criarArquivo({ buscar, repo, chave });
    try {
      await arquivo.conferirRepositorio();
      // Gravar aqui prova que a chave também grava, antes do primeiro lançamento.
      await arquivo.criar((e) => {
        e.pessoas = { ...e.pessoas, [pessoa.uid]: { nome: pessoa.nome, papel: pessoa.papel, entrouEm: new Date().toISOString() } };
      });
    } catch (e) {
      if (e.code === 'sem-acesso') throw new Error(e.status === 401 ? RECUSADA : SEM_ALCANCE);
      throw e;
    }
    storage.setItem(ACESSO, JSON.stringify({ ...pessoa, chave, vence }));
    guardarCopia(arquivo.estado());
  }

  return {
    usuario() {
      const a = acessoGuardado();
      return a && { uid: a.uid, nome: a.nome, papel: a.papel };
    },

    abrirArquivo() {
      const arquivo = criarArquivo({ buscar, repo, chave: acessoGuardado().chave, copia: ler(COPIA) });
      arquivo.observar(guardarCopia);
      return arquivo;
    },

    async entrar({ nome, papel, chave: digitada, vence }) {
      const v = validarCliente(nome);
      const uid = apelido(v.valor);
      if (!v.ok || !uid) throw new Error('Informe o seu nome.');
      if (!PAPEIS.includes(papel)) throw new Error('Escolha Instrutor ou Caixa.');
      await adotarChave({ uid, nome: v.valor, papel }, digitada, vence);
    },

    // Nome, função e fila ficam: só a chave é outra.
    async trocarChave({ chave, vence }) {
      const a = acessoGuardado();
      if (!a) throw new Error('Este aparelho saiu do app. Entre de novo.');
      await adotarChave({ uid: a.uid, nome: a.nome, papel: a.papel }, chave, vence);
      storage.removeItem(ADIADO);
    },

    validade: () => acessoGuardado()?.vence ?? null,
    avisoAdiado: () => storage.getItem(ADIADO) === dataLocal(),
    adiarAviso: () => storage.setItem(ADIADO, dataLocal()),
    ehDoAcesso: (chave) => chave === ACESSO,

    esquecerCopia: () => storage.removeItem(COPIA),

    // O que ainda não subiu fica: volta a ser enviado quando a mesma pessoa entrar de novo.
    sair() {
      fechado = true;
      storage.removeItem(ACESSO);
      storage.removeItem(COPIA);
      storage.removeItem(ADIADO);
    },
  };
}
