import { cuidarDaVersao } from './atualizacao.js';
import { botao, el } from './dom.js';
import { criarSaida } from './saida.js';
import { montarInstrutor } from './tela-instrutor.js';
import { montarRecepcao } from './tela-recepcao.js';
import { criarAcesso } from './acesso.js';
import { criarBanco } from './banco.js';
import { REPO } from './config.js';
import { ITENS } from './itens.js';
import { montarEntrada } from './tela-entrada.js';

const raiz = document.getElementById('app');
const faixa = document.getElementById('acesso');
const acesso = criarAcesso({ storage: localStorage, repo: REPO });

function sair() {
  acesso.sair();
  location.reload();
}

function mostrarAcesso(erro) {
  // Chave cancelada pode ser celular perdido: os nomes não ficam guardados nele.
  if (erro?.status === 401) acesso.esquecerCopia();
  if (!erro) faixa.replaceChildren();
  else if (!faixa.hasChildNodes()) {
    faixa.append(el('div', { class: 'nota alerta', role: 'alert' },
      el('p', {}, erro.message),
      erro.code === 'publico'
        ? el('p', {}, 'O que não foi enviado continua guardado neste aparelho.')
        : [el('p', {}, 'O que não foi enviado continua guardado: entre de novo com o mesmo nome.'),
          el('div', { class: 'botoes' }, botao('Trocar a chave', sair))]));
  }
}

function montarDentro(usuario) {
  const saida = criarSaida(localStorage, usuario.uid);
  const banco = criarBanco({ arquivo: acesso.abrirArquivo(), usuario, saida, itens: ITENS, aoMudarAcesso: mostrarAcesso });
  window.addEventListener('online', banco.consultar);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) banco.consultar(); });
  // Saiu em outra aba: esta também não pode continuar com os nomes na tela.
  window.addEventListener('storage', () => { if (!acesso.usuario()) location.reload(); });
  navigator.storage?.persist?.();

  let desmontar;
  const mostrar = (montar, extras) => {
    desmontar?.();
    desmontar = montar(raiz, { banco, saida, usuario, aoSair: sair, ...extras });
  };
  const recepcao = () => mostrar(montarRecepcao, {
    aoLancar: () => {
      history.pushState({ lancar: true }, '');
      mostrar(montarInstrutor, { aoVoltar: recepcao });
    },
  });
  if (usuario.papel === 'recepcao') recepcao();
  else mostrar(montarInstrutor);
}

function abrir() {
  const usuario = acesso.usuario();
  if (usuario) montarDentro(usuario);
  else montarEntrada(raiz, { acesso, aoEntrar: abrir });
}

// O GitHub Pages não deixa proibir por cabeçalho que outra página coloque esta dentro dela.
if (window.top === window.self) {
  // Recarregar guarda a marca de "Lançar item", mas a tela recomeça pela recepção.
  history.replaceState(null, '');
  cuidarDaVersao(document.getElementById('versao'));
  abrir();
} else {
  raiz.textContent = 'Abra a comanda direto no navegador.';
}
