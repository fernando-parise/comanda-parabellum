// Itens que ficaram neste aparelho sem subir, lançados por quem entrou com outro nome.
import { botao, el, plural, quando } from './dom.js';
import { criarSaida } from './saida.js';
import { ESPERA_MS } from './tela-instrutor.js';

const PREFIXO = 'comanda:saida:';
const vivos = (envio) => envio.lancamentos.filter((l) => !l.cancelado);

export function listarParados(storage, uid) {
  return Array.from({ length: storage.length }, (_, i) => storage.key(i))
    .filter((k) => k?.startsWith(PREFIXO) && k !== PREFIXO + uid)
    .map((k) => k.slice(PREFIXO.length))
    .sort()
    .map((dono) => ({ uid: dono, envios: criarSaida(storage, dono).listar() }))
    .filter((g) => g.envios.length);
}

// Guarda na fila nova antes de tirar da antiga: se parar no meio, o item repete, e repetido não duplica.
export function assumirParados(storage, grupo, saida, autor) {
  const antiga = criarSaida(storage, grupo.uid);
  for (const envio of grupo.envios) {
    saida.guardar({ ...envio, autor });
    antiga.remover(envio.id);
  }
}

export function descartarParados(storage, grupo) {
  const antiga = criarSaida(storage, grupo.uid);
  grupo.envios.forEach((e) => antiga.remover(e.id));
}

export function cuidarDosParados(lugar, { storage, usuario, saida, nomeDe, aoAssumir }) {
  let descartando = false;
  let prontoEm = 0;

  const nomeDoDono = (g) => g.envios.find((e) => e.autor?.uid === g.uid)?.autor.nome ?? nomeDe(g.uid) ?? g.uid;

  function agir(mudanca) {
    try {
      mudanca();
    } catch (e) {
      desenhar(e.message);
      return;
    }
    descartando = false;
    desenhar();
  }
  const enviar = (grupo, autor) => agir(() => {
    assumirParados(storage, grupo, saida, autor);
    aoAssumir();
  });

  function pedirDescarte() {
    descartando = true;
    prontoEm = Date.now() + ESPERA_MS;
    setTimeout(desenhar, ESPERA_MS + 10);
    desenhar();
  }

  function desenhar(erro) {
    const [grupo] = listarParados(storage, usuario.uid);
    if (!grupo) {
      lugar.replaceChildren();
      return;
    }
    const nome = nomeDoDono(grupo);
    const dono = { uid: grupo.uid, nome };
    const comItens = grupo.envios.filter((e) => vivos(e).length);
    // Só cancelamento que faltava subir: não há o que perguntar.
    if (!comItens.length) {
      enviar(grupo, dono);
      return;
    }
    const n = comItens.reduce((soma, e) => soma + vivos(e).length, 0);
    lugar.replaceChildren(el('section', { class: 'nota alerta', 'aria-label': 'Itens parados neste aparelho' },
      el('p', {}, `${plural(n, 'item lançado', 'itens lançados')} por ${nome} neste aparelho ${n === 1 ? 'não chegou' : 'não chegaram'} ao caixa.`),
      el('ul', {}, comItens.map((e) => el('li', {}, `${e.rotulo ?? e.cliente ?? 'Comanda'}: ${vivos(e).map((l) => `${l.itemNome} ${l.qtd}`).join(' · ')} (${quando(new Date(e.criadoEm))})`))),
      typeof erro === 'string' && el('p', { role: 'alert' }, erro),
      descartando
        ? [el('p', {}, 'Descartar? Eles não serão cobrados.'),
          el('div', { class: 'botoes' },
            botao('Não descartar', () => agir(() => {})),
            botao('Descartar mesmo', () => agir(() => descartarParados(storage, grupo)), { class: 'apagar mesmo', disabled: Date.now() < prontoEm }))]
        : el('div', { class: 'botoes' },
          botao('Descartar', pedirDescarte),
          botao('Fui eu que lancei', () => enviar(grupo, { uid: usuario.uid, nome: usuario.nome })),
          botao(`Enviar como ${nome}`, () => enviar(grupo, dono), { class: 'acao' }))));
  }

  desenhar();
}
