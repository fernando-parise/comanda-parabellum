import { CAIXA, NOME_MAX, QTD_MAX, qtdInicial, validarQtd } from './dominio.js';

const UNIDADES = {
  __proto__: null,
  um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10,
  onze: 11, doze: 12, treze: 13, quatorze: 14, catorze: 14, quinze: 15, dezesseis: 16, dezessete: 17, dezoito: 18, dezenove: 19,
};
const DEZENAS = { __proto__: null, vinte: 20, trinta: 30, quarenta: 40, cinquenta: 50, sessenta: 60, setenta: 70, oitenta: 80, noventa: 90 };
const CENTENAS = {
  __proto__: null,
  cem: 100, cento: 100, duzentos: 200, duzentas: 200, trezentos: 300, trezentas: 300, quatrocentos: 400, quatrocentas: 400,
  quinhentos: 500, quinhentas: 500, mil: 1000,
};

const JEITOS_DE_FALAR = {
  '.22': ['22 lr', '22lr', 'vinte e dois', 'vinte dois', '22'],
  '.38 TPC': ['38 tpc', '38tpc', 'trinta e oito tpc', '38 t p c'],
  '.380': ['380 acp', 'trezentos e oitenta', 'trezentos oitenta', 'tres oitenta', '380'],
  '.38': ['38 spl', '38 special', 'tres oitao', 'trinta e oito', 'trinta oito', '38'],
  '9mm': ['9 milimetros', '9 milimetro', 'nove milimetros', 'nove milimetro', 'nove mm', '9 mm', '9mm', 'nove', '9'],
  '.40': ['quarenta', '40'],
  '.45': ['45 acp', 'quarenta e cinco', 'quarenta cinco', '45'],
  '12 GA': ['12 ga', '12ga', 'calibre 12', 'calibre doze', 'doze', '12'],
  Alvo: ['alvos', 'alvo'],
};

const ehNumero = (p) => /^\d+$/.test(p) || p === 'e' || p in UNIDADES || p in DEZENAS || p in CENTENAS;

// Do jeito mais longo para o mais curto, para "trinta e oito tpc" vencer "trinta e oito".
const APELIDOS = Object.entries(JEITOS_DE_FALAR)
  .flatMap(([nome, jeitos]) => jeitos.map((j) => {
    const palavras = j.split(' ');
    return { nome, palavras, soNumero: palavras.every(ehNumero) };
  }))
  .sort((a, b) => b.palavras.length - a.palavras.length || b.palavras[0].length - a.palavras[0].length);

const NO_MEIO = new Set('tiro tiros municao municoes disparo disparos cartucho cartuchos bala balas de do da com ponto calibre'.split(' '));
const UNIDADE_DE_TIRO = new Set('tiro tiros municao municoes disparo disparos cartucho cartuchos bala balas'.split(' '));
const NA_BORDA = new Set(('comanda cliente do da de o a para pra pro lanca lancar anota anotar coloca colocar bota botar '
  + 'gastou usou deu atirou consumiu foi foram com e mais ele ela').split(' '));
const MINUSCULAS = new Set(['da', 'de', 'do', 'dos', 'das', 'e']);

const limpar = (palavra) => palavra.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, '');

// Todas as leituras possíveis: em "cinquenta e dois alvos", o número pode ser 52 ou 50.
function lerNumeros(palavras, inicio) {
  if (/^\d+$/.test(palavras[inicio] ?? '')) return [{ valor: Number(palavras[inicio]), fim: inicio + 1 }];
  const lidos = [];
  let i = inicio;
  let valor = 0;
  const anotar = (mais, usadas) => {
    valor += mais;
    i += usadas;
    lidos.unshift({ valor, fim: i });
  };
  const depoisDoE = () => (lidos.length && palavras[i] === 'e' ? i + 1 : i);
  if (palavras[i] in CENTENAS) anotar(CENTENAS[palavras[i]], 1);
  let k = depoisDoE();
  if (palavras[k] in DEZENAS) {
    anotar(DEZENAS[palavras[k]], k - i + 1);
    k = depoisDoE();
    if (k > i && UNIDADES[palavras[k]] < 10) anotar(UNIDADES[palavras[k]], k - i + 1);
  } else if (palavras[k] in UNIDADES && (k > i || !lidos.length)) {
    anotar(UNIDADES[palavras[k]], k - i + 1);
  }
  return lidos;
}

// Quantidade falada: número, "meia dúzia", "duas dúzias", "2 caixas de 50". Caixa sem tamanho espera o item: ver valorDe.
function lerQuantidades(palavras, inicio) {
  if (palavras[inicio] === 'meia' && palavras[inicio + 1] === 'duzia') return [{ valor: 6, fim: inicio + 2 }];
  let numeros = lerNumeros(palavras, inicio);
  if (palavras[inicio] === 'caixa') numeros = [{ valor: 1, fim: inicio }];
  if (palavras[inicio] === 'meia' && palavras[inicio + 1] === 'caixa') numeros = [{ valor: 0.5, fim: inicio + 1 }];
  return numeros.flatMap((n) => {
    if (/^duzias?$/.test(palavras[n.fim] ?? '')) return [{ valor: n.valor * 12, fim: n.fim + 1 }];
    if (!/^caixas?$/.test(palavras[n.fim] ?? '')) return [n];
    const cada = palavras[n.fim + 1] === 'de' ? lerNumeros(palavras, n.fim + 2) : [];
    return [...cada.map((c) => ({ valor: n.valor * c.valor, fim: c.fim })), { valor: null, caixas: n.valor, fim: n.fim + 1 }];
  });
}

const lerCalibres = (palavras, inicio) => APELIDOS.filter((a) => a.palavras.every((p, j) => palavras[inicio + j] === p));

function pularMeio(palavras, inicio) {
  let i = inicio;
  while (NO_MEIO.has(palavras[i])) i += 1;
  return i;
}

const tipoDe = (nome) => ({ Alvo: 'alvo', '12 GA': 'cartucho' })[nome] ?? 'municao';
const inicial = (nome) => qtdInicial(tipoDe(nome));
const valorDe = (n, nome) => (n.caixas && tipoDe(nome) === 'municao' ? n.caixas * CAIXA : n.valor);

// Quanto cada leitura se afasta de uma frase bem dita. Vence a mais barata; perto do empate, a pessoa confere.
const CUSTO = { semQtd: 6, numeroPerdido: 10, numeroNoNome: 5, calibrePerdido: 10, palavraPerdida: 3, calibreDeQtd: 4, calibreComUnidade: 8, qtdDoProximo: 1, alvoNoSingular: 2 };
const EMPATE = 2;
const LEITURAS = 30;

function lerItens(frase, inicio) {
  const { palavras, soCalibre, pausa } = frase;
  const semPausa = (fim) => !pausa.slice(inicio + 1, fim).includes(true);
  const lidos = [];
  const juntar = (nome, qtd, fim, custo, conferir = false) => {
    if (!semPausa(fim)) return;
    const vale = qtd !== null && validarQtd(qtd);
    lidos.push({ nome, qtd: vale ? qtd : inicial(nome), semQtd: !vale || conferir, falado: vale, fim, custo: vale ? custo : custo + CUSTO.semQtd });
  };
  const comUnidade = (c, fim) => (c.soNumero && UNIDADE_DE_TIRO.has(palavras[fim]) ? CUSTO.calibreComUnidade : 0);

  // "50 tiros de 9mm"
  if (!soCalibre[inicio]) {
    for (const n of lerQuantidades(palavras, inicio)) {
      const pos = pularMeio(palavras, n.fim);
      for (const c of lerCalibres(palavras, pos)) {
        const fim = pos + c.palavras.length;
        const singular = c.nome === 'Alvo' && palavras[pos] === 'alvo' && n.valor !== 1 ? CUSTO.alvoNoSingular : 0;
        // "20 de 45 alvos" pode ser 20 de .45 ou 20 de .40 e 5 alvos.
        const partido = palavras[pos] === '45' && /^alvos?$/.test(palavras[fim] ?? '');
        juntar(c.nome, valorDe(n, c.nome), fim, comUnidade(c, fim) + singular, partido || n.valor === 380);
      }
    }
  }

  // "9mm 50", ou só "9mm"
  const comeco = pularMeio(palavras, inicio);
  for (const c of lerCalibres(palavras, comeco)) {
    const fimDoCalibre = comeco + c.palavras.length;
    if (!c.soNumero || soCalibre[comeco]) juntar(c.nome, null, fimDoCalibre, 0);
    const pos = pularMeio(palavras, fimDoCalibre);
    if (soCalibre[pos]) continue;
    const ligado = palavras.slice(fimDoCalibre, pos).some((p) => !UNIDADE_DE_TIRO.has(p));
    for (const n of lerQuantidades(palavras, pos)) {
      const seguinte = pularMeio(palavras, n.fim);
      const doProximo = !pausa[n.fim] && lerCalibres(palavras, seguinte).some((x) => !x.soNumero || soCalibre[seguinte]);
      let custo = comUnidade(c, fimDoCalibre) + (ligado ? CUSTO.calibreDeQtd : 0);
      if (doProximo) custo += seguinte > n.fim ? CUSTO.calibreDeQtd : CUSTO.qtdDoProximo;
      juntar(c.nome, valorDe(n, c.nome), n.fim, custo, ligado);
    }
  }
  return lidos;
}

const ehDigito = (p) => /^\d+$/.test(p);

function lerPalavraSolta({ palavras, soCalibre }, i, leitura) {
  const p = palavras[i];
  const numero = p !== 'e' && ehNumero(p);
  const calibre = lerCalibres(palavras, i).some((c) => !c.soNumero);
  const noNome = !leitura.itens.length && (!leitura.sobra.length || !leitura.nome.length);
  if (noNome && !ehDigito(p) && !UNIDADE_DE_TIRO.has(palavras[i + 1]) && !UNIDADE_DE_TIRO.has(p)) {
    let custo = numero ? CUSTO.numeroNoNome : 0;
    if (calibre) custo = CUSTO.calibrePerdido;
    return { ...leitura, nome: [...leitura.nome, i], custo: leitura.custo + custo };
  }
  // Conectivo solto não faz falta; dentro do nome ("João e Maria") ele já foi guardado acima.
  if (!numero && !soCalibre[i] && (NO_MEIO.has(p) || NA_BORDA.has(p))) return leitura;
  let custo = calibre ? CUSTO.calibrePerdido : CUSTO.palavraPerdida;
  if (numero) custo = CUSTO.numeroPerdido;
  return { ...leitura, sobra: [...leitura.sobra, i], perdeuNumero: leitura.perdeuNumero || numero, custo: leitura.custo + custo };
}

function lerTudo(frase) {
  const total = frase.palavras.length;
  const ate = Array.from({ length: total + 1 }, () => []);
  ate[0].push({ nome: [], sobra: [], itens: [], perdeuNumero: false, custo: 0 });
  for (let i = 0; i < total; i += 1) {
    const melhores = ate[i].sort((a, b) => a.custo - b.custo).slice(0, LEITURAS);
    const itens = lerItens(frase, i);
    for (const leitura of melhores) {
      ate[i + 1].push(lerPalavraSolta(frase, i, leitura));
      for (const item of itens) ate[item.fim].push({ ...leitura, itens: [...leitura.itens, item], custo: leitura.custo + item.custo });
    }
  }
  return ate[total].sort((a, b) => a.custo - b.custo);
}

function somar(leitura) {
  const itens = new Map();
  for (const { nome, qtd, semQtd } of leitura.itens) {
    const atual = itens.get(nome);
    const total = (atual?.qtd ?? 0) + (qtd ?? 0);
    // Item repetido com palavra perdida no meio pode ser correção ("aliás"), e não soma.
    const conferir = semQtd || leitura.perdeuNumero || total > QTD_MAX || Boolean(atual && (atual.semQtd || leitura.sobra.length));
    itens.set(nome, { nome, qtd: Math.min(total, QTD_MAX) || null, semQtd: conferir });
  }
  return itens;
}

function arrumarNome(palavras) {
  const nome = [...palavras];
  while (nome.length && NA_BORDA.has(limpar(nome[0]))) nome.shift();
  while (nome.length && NA_BORDA.has(limpar(nome.at(-1)))) nome.pop();
  return nome
    .map((p) => (MINUSCULAS.has(p.toLowerCase()) ? p.toLowerCase() : p.charAt(0).toUpperCase() + p.slice(1)))
    .join(' ').slice(0, NOME_MAX).trim();
}

export function lerFrase(texto) {
  const originais = [];
  const pausa = [];
  let pausou = false;
  for (const p of String(texto ?? '').replace(/[,;!?]/g, ' , ').replace(/\.(\s|$)/g, ' ').split(/\s+/)) {
    if (p === ',') pausou = true;
    if (limpar(p)) {
      originais.push(p);
      pausa.push(pausou);
      pausou = false;
    }
  }
  const palavras = originais.map(limpar);
  // ".22", "calibre 22" e "ponto 22" são sempre calibre, nunca quantidade.
  const soCalibre = originais.map((p, i) => /^\.\d/.test(p) || ['calibre', 'ponto'].includes(palavras[i - 1]));

  const leituras = lerTudo({ palavras, soCalibre, pausa });
  const [melhor] = leituras;
  const itens = somar(melhor);
  let duvida = false;
  for (const outra of leituras.filter((l) => l !== melhor && l.custo <= melhor.custo + EMPATE).map(somar)) {
    const diferentes = [...itens.values()].filter((i) => outra.get(i.nome)?.qtd !== i.qtd);
    diferentes.forEach((i) => { i.semQtd = true; });
    if (diferentes.length || outra.size !== itens.size) duvida = true;
  }
  return {
    nome: arrumarNome(melhor.nome.map((i) => originais[i])),
    itens: [...itens.values()],
    // Itens em que faltou falar o número de ao menos uma parte.
    semNumero: [...new Set(melhor.itens.filter((i) => !i.falado).map((i) => i.nome))],
    sobra: melhor.sobra.map((i) => originais[i]).join(' '),
    duvida,
  };
}
