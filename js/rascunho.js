// Comanda começada e ainda não enviada: fica no aparelho para a pessoa continuar depois.
import { validarQtd } from './dominio.js';

const ehRascunho = (r) => typeof r?.id === 'string' && typeof r.comandaId === 'string' && typeof r.cliente === 'string'
  && Array.isArray(r.itens) && r.itens.every((i) => Array.isArray(i) && typeof i[1]?.lancamentoId === 'string');

export function criarRascunhos(storage, uid) {
  const chave = `comanda:rascunho:${uid}`;

  function listar() {
    try {
      const lista = JSON.parse(storage.getItem(chave) ?? '[]');
      return Array.isArray(lista) ? lista.filter(ehRascunho) : [];
    } catch {
      return [];
    }
  }
  function gravar(lista) {
    try {
      if (lista.length) storage.setItem(chave, JSON.stringify(lista));
      else storage.removeItem(chave);
    } catch { /* sem lugar no aparelho, a comanda segue só na tela */ }
  }
  const semEste = (id) => listar().filter((r) => r.id !== id);

  return {
    listar,
    guardar: (rascunho) => gravar([...semEste(rascunho.id), rascunho]),
    apagar(id) {
      if (listar().some((r) => r.id === id)) gravar(semEste(id));
    },
    limpar: () => gravar([]),
  };
}

export const donoDoRascunho = (r) => r.cliente.trim() || 'uma comanda sem nome';
export const itensDoRascunho = (r) => r.itens.map(([, i]) => `${i.nome} ${validarQtd(i.qtd) ? i.qtd : 'sem quantidade'}`).join(' · ');
