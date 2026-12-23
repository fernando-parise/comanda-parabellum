import { el } from './dom.js';

export function montarEntrada(raiz, { acesso, aoEntrar }) {
  const nome = el('input', { name: 'nome', autocomplete: 'off', maxlength: 60, required: true });
  const chave = el('input', { type: 'password', name: 'chave', autocomplete: 'off', spellcheck: 'false', required: true });
  const aviso = el('p', { role: 'alert' });
  const entrar = el('button', { type: 'submit', class: 'acao' }, 'Entrar');
  const opcao = (valor, texto) => el('label', { class: 'opcao' }, el('input', { type: 'radio', name: 'papel', value: valor }), texto);

  const form = el('form', { class: 'entrada', novalidate: true },
    el('h1', {}, 'Comanda do clube'),
    el('p', { class: 'fraco' }, 'Versão de teste. Este aparelho fica conectado até alguém tocar em Sair.'),
    el('label', {}, 'Seu nome', nome),
    el('fieldset', {}, el('legend', {}, 'Este aparelho é de quem?'), opcao('instrutor', 'Instrutor'), opcao('recepcao', 'Recepção')),
    el('label', {}, 'Chave', chave),
    aviso,
    entrar);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    aviso.textContent = '';
    entrar.disabled = true;
    try {
      await acesso.entrar({ nome: nome.value, papel: new FormData(form).get('papel'), chave: chave.value });
      aoEntrar();
    } catch (x) {
      aviso.textContent = x.message;
      entrar.disabled = false;
    }
  });
  raiz.replaceChildren(form);
}
