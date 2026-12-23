// Quem está usando este aparelho e a chave dele, guardadas só no navegador.
import { normalizarNome, validarCliente } from './dominio.js';
import { criarArquivo } from './arquivo.js';

const ACESSO = 'comanda-teste:acesso';
const COPIA = 'comanda-teste:copia';
const PAPEIS = ['instrutor', 'recepcao'];
const CHAVE_VALIDA = /^github_pat_\w{20,}$/;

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
    if (fechado || !acessoGuardado()) return;
    try {
      storage.setItem(COPIA, JSON.stringify(estado));
    } catch { /* segue sem cópia */ }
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

    async entrar({ nome, papel, chave: digitada }) {
      const chave = digitada.trim();
      const v = validarCliente(nome);
      const uid = apelido(v.valor);
      if (!v.ok || !uid) throw new Error('Informe o seu nome.');
      if (!PAPEIS.includes(papel)) throw new Error('Escolha Instrutor ou Recepção.');
      if (/^gh[a-z]_/.test(chave)) throw new Error('Esta chave abre todos os seus repositórios. Crie uma "fine-grained", só para o das comandas.');
      if (!CHAVE_VALIDA.test(chave)) throw new Error('Isto não parece uma chave. Ela começa com github_pat_.');

      const arquivo = criarArquivo({ buscar, repo, chave });
      try {
        await arquivo.conferirRepositorio();
        // Gravar aqui prova que a chave também grava, antes do primeiro lançamento.
        await arquivo.criar((e) => {
          e.pessoas = { ...e.pessoas, [uid]: { nome: v.valor, papel, entrouEm: new Date().toISOString() } };
        });
      } catch (e) {
        if (e.code === 'sem-acesso') throw new Error('Esta chave não abre o repositório das comandas. Confira se ela foi criada para ele.');
        throw e;
      }
      storage.setItem(ACESSO, JSON.stringify({ uid, nome: v.valor, papel, chave }));
      guardarCopia(arquivo.estado());
    },

    esquecerCopia: () => storage.removeItem(COPIA),

    // O que ainda não subiu fica: volta a ser enviado quando a mesma pessoa entrar de novo.
    sair() {
      fechado = true;
      storage.removeItem(ACESSO);
      storage.removeItem(COPIA);
    },
  };
}
