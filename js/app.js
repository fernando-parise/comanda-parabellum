import { cuidarDaVersao } from './atualizacao.js';
import { botao, el } from './dom.js';
import { criarRascunhos } from './rascunho.js';
import { criarSaida } from './saida.js';
import { montarInstrutor } from './tela-instrutor.js';
import { montarRecepcao } from './tela-recepcao.js';
import { criarAcesso } from './acesso.js';
import { criarBanco } from './banco.js';
import { criarEdicoes } from './edicoes.js';
import { REPO } from './config.js';
import { ITENS } from './itens.js';
import { cuidarDosParados } from './parados.js';
import { montarEntrada, montarTroca } from './tela-entrada.js';

const raiz = document.getElementById('app');
const faixa = document.getElementById('acesso');
const parados = document.getElementById('parados');
const acesso = criarAcesso({ storage: localStorage, repo: REPO });

let trocando = false;

function mostrarAcesso(erro) {
  if (trocando) return;
  // Chave cancelada pode ser celular perdido: os nomes não ficam guardados nele.
  if (erro?.status === 401) acesso.esquecerCopia();
  if (!erro) faixa.replaceChildren();
  else if (!faixa.hasChildNodes()) {
    faixa.append(el('div', { class: 'nota alerta', role: 'alert' },
      el('p', {}, erro.message),
      el('p', {}, 'O que não foi enviado continua guardado neste aparelho.'),
      erro.code !== 'publico' && el('div', { class: 'botoes' }, botao('Trocar a chave', trocarChave, { class: 'acao' }))));
  }
}

let encerrarDentro = () => {};
// Voltar e salvar recarregam: a comanda começada está guardada e a tela renasce com a chave certa.
function trocarChave() {
  trocando = true;
  encerrarDentro();
  faixa.replaceChildren();
  parados.replaceChildren();
  const recarregar = () => location.reload();
  montarTroca(raiz, { acesso, usuario: acesso.usuario(), aoTrocar: recarregar, aoVoltar: recarregar });
}

function montarDentro(usuario) {
  const saida = criarSaida(localStorage, usuario.uid);
  const rascunhos = criarRascunhos(localStorage, usuario.uid);
  const arquivo = acesso.abrirArquivo();
  // Recarregou com uma comanda aberta: a marca deixada antes é desta mesma aba e pode sair.
  const aparelho = crypto.randomUUID();
  const edicoes = criarEdicoes({ aparelho, anterior: sessionStorage.getItem('comanda:aba'), usuario });
  sessionStorage.setItem('comanda:aba', aparelho);
  const banco = criarBanco({ arquivo, usuario, saida, itens: ITENS, aoMudarAcesso: mostrarAcesso, edicoes });
  for (const evento of ['pointerdown', 'keydown', 'input']) window.addEventListener(evento, banco.tocar, true);
  window.addEventListener('online', banco.consultar);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) banco.consultar(); });
  // Saiu em outra aba: esta também não pode continuar com os nomes na tela.
  // Trocou a chave em outra aba: a daqui ficou velha.
  window.addEventListener('storage', (e) => { if (acesso.ehDoAcesso(e.key) || !acesso.usuario()) location.reload(); });
  navigator.storage?.persist?.();

  const sair = () => {
    rascunhos.limpar();
    acesso.sair();
    location.reload();
  };

  let desmontar;
  const mostrar = (montar, extras) => {
    desmontar?.();
    desmontar = montar(raiz, { banco, saida, rascunhos, usuario, aoSair: sair, ...extras });
  };
  // Entra no histórico para o Voltar do aparelho trazer de volta ao caixa.
  const lancar = (extras) => {
    history.pushState({ lancar: true }, '');
    mostrar(montarInstrutor, { aoVoltar: recepcao, ...extras });
  };
  function recepcao(destaque = null) {
    mostrar(montarRecepcao, { destaque, aoLancar: () => lancar({ direta: true }), aoVerPendentes: () => lancar() });
  }
  if (usuario.papel === 'recepcao') recepcao();
  else mostrar(montarInstrutor);

  encerrarDentro = () => {
    desmontar();
    banco.encerrar();
  };
  cuidarDosParados(parados, {
    storage: localStorage, usuario, saida, aoAssumir: banco.retomar,
    nomeDe: (uid) => arquivo.estado()?.pessoas?.[uid]?.nome,
  });
}

function abrir() {
  const usuario = acesso.usuario();
  if (usuario) montarDentro(usuario);
  else montarEntrada(raiz, { acesso, aoEntrar: abrir });
}

// O GitHub Pages não deixa proibir por cabeçalho que outra página coloque esta dentro dela.
if (window.top === window.self) {
  // Recarregar guarda a marca de quem estava lançando, mas a tela recomeça pela recepção.
  history.replaceState(null, '');
  cuidarDaVersao(document.getElementById('versao'));
  abrir();
} else {
  raiz.textContent = 'Abra a comanda direto no navegador.';
}
