export const NOME_MIN = 2;
export const NOME_MAX = 60;
export const QTD_MAX = 1000;
export const SEM_NOME = 'Carregando nome';

const arrumar = (texto) => String(texto ?? '').normalize('NFC').trim().replace(/\s+/g, ' ');

export function normalizarNome(texto) {
  return arrumar(texto).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

export function validarCliente(texto) {
  const valor = arrumar(texto);
  let erro = null;
  if (valor.length < NOME_MIN || !/[\p{L}\p{N}]/u.test(valor)) erro = 'Informe o nome do cliente.';
  else if (valor.length > NOME_MAX) erro = 'O nome pode ter até 60 letras.';
  return { ok: erro === null, valor, erro };
}

export const validarQtd = (n) => Number.isInteger(n) && n >= 1 && n <= QTD_MAX;

// Tiros numa caixa fechada de munição.
export const CAIXA = 50;

// Cartucho (12) varia demais para sugerir: começa vazio.
export function qtdInicial(tipo) {
  if (tipo === 'cartucho') return null;
  return tipo === 'alvo' ? 1 : 10;
}

// Quem está com a comanda aberta agora, para o outro lado saber por que espera.
export const ocupadaPor = ({ nome, papel }) => (papel === 'recepcao' ? `Aberta no caixa por ${nome}` : `${nome} está editando esta comanda`);

export function somarItens(lancamentos, itens) {
  const catalogo = new Map(itens.map((i) => [i.id, i]));
  const somas = new Map();
  for (const l of lancamentos) {
    const atual = somas.get(l.itemId)
      ?? { itemId: l.itemId, nome: catalogo.get(l.itemId)?.nome ?? l.itemNome, qtd: 0 };
    atual.qtd += l.qtd;
    somas.set(l.itemId, atual);
  }
  const ordem = (x) => catalogo.get(x.itemId)?.ordem ?? Infinity;
  return [...somas.values()].sort((a, b) => (ordem(a) === ordem(b) ? 0 : ordem(a) - ordem(b)));
}

// Para baixar o total de um item, mexe primeiro no lançamento mais novo. Cada um segue com quem lançou e a hora.
export function planejarReducao(lancamentos, quanto) {
  const ajustes = [];
  let falta = quanto;
  for (const l of [...lancamentos].sort((a, b) => horaDe(b) - horaDe(a))) {
    const tira = Math.min(falta, l.qtd);
    if (tira > 0) ajustes.push({ id: l.id, de: l.qtd, para: l.qtd - tira });
    falta -= tira;
  }
  return ajustes;
}

function agrupar(lista, chave) {
  const grupos = new Map();
  for (const x of lista) {
    if (!grupos.has(x[chave])) grupos.set(x[chave], []);
    grupos.get(x[chave]).push(x);
  }
  return grupos;
}

// O relógio do celular pode estar errado: a hora do servidor manda sempre que já chegou.
export const horaDe = (l) => l.recebidoEm ?? l.criadoEm;

export function montarAbertas(lancamentos, nomes) {
  const abertos = lancamentos.filter((l) => l.situacao === 'aberto');
  const comandas = [...agrupar(abertos, 'comandaId')].map(([comandaId, lista]) => ({
    comandaId,
    cliente: nomes[comandaId] ?? SEM_NOME,
    lancamentos: [...lista].sort((a, b) => horaDe(a) - horaDe(b)),
    ultimoEm: new Date(Math.max(...lista.map(horaDe))),
    repetida: false,
  })).sort((a, b) => a.ultimoEm - b.ultimoEm);

  const porNome = new Map();
  for (const c of comandas) {
    const chave = nomes[c.comandaId] ? normalizarNome(c.cliente) : `id:${c.comandaId}`;
    if (!porNome.has(chave)) porNome.set(chave, []);
    porNome.get(chave).push(c);
  }
  return [...porNome.values()].flatMap((grupo) => {
    for (const c of grupo) c.repetida = grupo.length > 1;
    return grupo;
  });
}

export function abertasComNome(nome, abertas) {
  const busca = normalizarNome(nome);
  return busca ? abertas.filter((a) => normalizarNome(a.cliente) === busca) : [];
}

// Sugestões enquanto a pessoa digita: nome inteiro primeiro, depois quem começa igual.
export function abertasParecidas(nome, abertas, maximo = 3) {
  const busca = normalizarNome(nome);
  if (busca.length < NOME_MIN) return [];
  const iguais = abertasComNome(nome, abertas);
  const comeco = abertas.filter((a) => a.cliente !== SEM_NOME && !iguais.includes(a) && normalizarNome(a.cliente).startsWith(busca));
  return [...iguais, ...comeco].slice(0, Math.max(maximo, iguais.length));
}

export function acharAberta(nome, abertas) {
  const busca = normalizarNome(nome);
  if (!busca) return null;
  const iguais = abertasComNome(nome, abertas);
  if (iguais.length) return { comandaId: iguais[0].comandaId, exata: true };
  const comeco = abertas.filter((a) => normalizarNome(a.cliente).startsWith(`${busca} `));
  return comeco.length === 1 ? { comandaId: comeco[0].comandaId, exata: false } : null;
}

export function montarCobrancas(lancamentos) {
  const cobrados = lancamentos.filter((l) => l.situacao === 'cobrado' && l.cobrancaId);
  return [...agrupar(cobrados, 'cobrancaId')].map(([cobrancaId, lista]) => ({
    cobrancaId,
    comandaId: lista[0].comandaId,
    cobradoEm: lista[0].cobradoEm,
    lancamentos: lista,
  })).sort((a, b) => b.cobradoEm - a.cobradoEm);
}

export const inicioDoDia = (data) => new Date(data.getFullYear(), data.getMonth(), data.getDate());
