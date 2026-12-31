import { botao, el } from './dom.js';

const PAPEIS = { instrutor: 'Instrutor', recepcao: 'Caixa' };

// A chave fica escondida, mas dá para colar com um toque e conferir se veio inteira.
function camposDaChave() {
  const chave = el('input', { type: 'password', name: 'chave', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', required: true });
  const vence = el('input', { type: 'date', name: 'vence' });
  const dica = el('p', { class: 'fraco', role: 'status' });
  const mostrar = botao('Mostrar', () => {
    const escondida = chave.type === 'password';
    chave.type = escondida ? 'text' : 'password';
    mostrar.textContent = escondida ? 'Esconder' : 'Mostrar';
  });
  const colar = navigator.clipboard?.readText && botao('Colar', async () => {
    dica.textContent = '';
    try {
      chave.value = (await navigator.clipboard.readText()).trim();
      if (!chave.value) dica.textContent = 'Não há nada copiado. Copie a chave e tente de novo.';
    } catch {
      dica.textContent = 'O navegador não deixou colar. Segure o dedo no campo e escolha Colar.';
    }
  });
  return {
    chave,
    vence,
    partes: [
      el('div', { class: 'chave' }, el('label', {}, 'Chave', chave), el('div', { class: 'botoes' }, colar, mostrar), dica),
      el('div', {},
        el('label', {}, 'Validade (opcional)', vence),
        el('p', { class: 'fraco' }, 'A data em que ela vence, para o app avisar antes. Quem criou a chave sabe.')),
    ],
  };
}

function aoEnviar(form, { aviso, enviar, espera }, acao) {
  const rotulo = enviar.textContent;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    aviso.textContent = '';
    enviar.disabled = true;
    enviar.textContent = espera;
    try {
      await acao();
    } catch (x) {
      aviso.textContent = x.message;
      enviar.disabled = false;
      enviar.textContent = rotulo;
    }
  });
}

export function montarEntrada(raiz, { acesso, aoEntrar }) {
  const nome = el('input', { name: 'nome', autocomplete: 'off', autocapitalize: 'words', maxlength: 60, required: true });
  const { chave, vence, partes } = camposDaChave();
  const aviso = el('p', { role: 'alert' });
  const enviar = el('button', { type: 'submit', class: 'acao' }, 'Entrar');
  const opcao = (valor) => el('label', { class: 'opcao' }, el('input', { type: 'radio', name: 'papel', value: valor }), PAPEIS[valor]);

  const form = el('form', { class: 'entrada', novalidate: true },
    el('h1', {}, 'Comanda do clube'),
    el('p', { class: 'fraco' }, 'Versão de teste. Este aparelho fica conectado até alguém tocar em Sair.'),
    el('label', {}, 'Seu nome', nome),
    el('fieldset', {}, el('legend', {}, 'Este aparelho é de quem?'), opcao('instrutor'), opcao('recepcao')),
    partes,
    aviso,
    enviar);

  aoEnviar(form, { aviso, enviar, espera: 'Entrando' }, async () => {
    await acesso.entrar({ nome: nome.value, papel: new FormData(form).get('papel'), chave: chave.value, vence: vence.value });
    aoEntrar();
  });
  raiz.replaceChildren(form);
}

// Só a chave muda: nome, função e o que falta enviar continuam no aparelho.
export function montarTroca(raiz, { acesso, usuario, aoTrocar, aoVoltar }) {
  const { chave, vence, partes } = camposDaChave();
  const aviso = el('p', { role: 'alert' });
  const enviar = el('button', { type: 'submit', class: 'acao' }, 'Salvar chave');
  const form = el('form', { class: 'entrada', novalidate: true },
    el('h1', {}, 'Trocar a chave'),
    el('p', {}, `${usuario.nome} · ${PAPEIS[usuario.papel]}`),
    el('p', { class: 'fraco' }, 'Só a chave muda. O que ainda não foi enviado continua guardado.'),
    partes,
    aviso,
    enviar,
    botao('Voltar', aoVoltar, { class: 'texto' }));

  aoEnviar(form, { aviso, enviar, espera: 'Conferindo' }, async () => {
    await acesso.trocarChave({ chave: chave.value, vence: vence.value });
    aoTrocar();
  });
  raiz.replaceChildren(form);
}
