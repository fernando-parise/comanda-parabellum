// Mostra que o app está vivo: a hora da última busca e o Atualizar. Serve ao celular e ao caixa.
import { icone } from './arte.js';
import { botao, el, hora } from './dom.js';

// Resposta rápida demais pareceria que o toque não fez nada.
const MINIMO_MS = 400;
const comSegundos = (d) => `${hora(d)}:${String(d.getSeconds()).padStart(2, '0')}`;

// Fica fora do que a tela redesenha. Banco que avisa sozinho de cada mudança não precisa disto.
export function criarBusca(banco) {
  if (!banco.observarBusca) return { no: null, encerrar() {} };
  const texto = el('span', { class: 'fraco' });
  const rotulo = el('span', {}, 'Atualizar');
  const acao = botao([icone('gira'), rotulo], pedir);
  const no = el('div', { class: 'busca' }, texto, acao);
  let pedindo = false;

  async function pedir() {
    if (pedindo) return;
    pedindo = true;
    rotulo.textContent = 'Atualizando';
    await Promise.all([banco.atualizar(), new Promise((r) => { setTimeout(r, MINIMO_MS); })]);
    pedindo = false;
    rotulo.textContent = 'Atualizar';
  }

  const encerrar = banco.observarBusca(({ em, falhou }) => {
    const partes = falhou
      ? ['Não deu para atualizar.', em && `Última vez às ${comSegundos(em)}`]
      : [em ? `Atualizado às ${comSegundos(em)}` : 'Buscando comandas'];
    texto.textContent = partes.filter(Boolean).join(' ');
    no.classList.toggle('falhou', falhou);
  });
  return { no, encerrar };
}
