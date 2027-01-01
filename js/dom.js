// Monta elementos sem interpretar HTML: texto vindo de fora sempre vira texto.
export function el(tag, atributos = {}, ...filhos) {
  const no = document.createElement(tag);
  for (const [nome, valor] of Object.entries(atributos)) {
    if (nome === 'aoClicar') no.addEventListener('click', valor);
    else if (nome === 'aoDigitar') no.addEventListener('input', valor);
    else if (/^on|^(innerHTML|outerHTML|srcdoc|style)$/i.test(nome)) throw new Error(`Atributo proibido: ${nome}`);
    else if (nome.startsWith('aria-')) no.setAttribute(nome, String(valor));
    else if (valor === true) no.setAttribute(nome, '');
    else if (valor !== false && valor !== null && valor !== undefined) no.setAttribute(nome, String(valor));
  }
  no.append(...filhos.flat(Infinity).filter((f) => f !== null && f !== undefined && f !== false));
  return no;
}

export const botao = (texto, aoClicar, atributos = {}) => el('button', { type: 'button', aoClicar, ...atributos }, texto);

const nomeDe = (no) => no.getAttribute('aria-label') ?? no.textContent;

// Mantém o que não mudou, para uma atualização não engolir o toque em andamento nem tirar o foco do lugar.
export function trocar(alvo, ...filhos) {
  const novos = [...el('div', {}, ...filhos.flat(Infinity).filter(Boolean)).childNodes];
  const antigos = [...alvo.childNodes];
  const finais = novos.map((n) => {
    const i = antigos.findIndex((a) => a.isEqualNode(n));
    return i < 0 ? n : antigos.splice(i, 1)[0];
  });
  const focado = alvo.contains(document.activeElement) ? document.activeElement : null;

  antigos.forEach((a) => a.remove());
  finais.forEach((n, i) => { if (alvo.childNodes[i] !== n) alvo.insertBefore(n, alvo.childNodes[i] ?? null); });

  if (!focado || document.activeElement === focado) return;
  const livres = [...alvo.querySelectorAll('button:not(:disabled),input')];
  const lugar = livres.find((n) => n === focado || nomeDe(n) === nomeDe(focado)) ?? [...alvo.querySelectorAll('.botoes button:not(:disabled)')].at(-1);
  lugar?.focus({ preventScroll: true });
}

// Espera antes de aceitar a confirmação, para um clique duplo não confirmar o que ninguém leu.
export const ESPERA_MS = 500;
// Distância, em pixels, em que dois toques seguidos contam como o mesmo lugar.
const MESMO_LUGAR = 24;
let ultimo = { x: 0, y: 0 };
let segurado = { x: 0, y: 0, ate: 0 };

// A tela mudou debaixo do dedo: o segundo toque de um toque duplo cairia em outro botão.
export const segurarToqueDuplo = () => { segurado = { ...ultimo, ate: Date.now() + ESPERA_MS }; };

function barrarSegundoToque(e) {
  // Sem "detail" o clique veio do teclado.
  if (!e.detail) return;
  if (Date.now() < segurado.ate && Math.hypot(e.clientX - segurado.x, e.clientY - segurado.y) < MESMO_LUGAR) {
    e.preventDefault();
    e.stopPropagation();
  } else if (e.type === 'click') {
    // Tocou em outro lugar: o que vier depois já não é o segundo toque do mesmo.
    segurado.ate = 0;
    ultimo = { x: e.clientX, y: e.clientY };
  }
}
export function vigiarToques(area) {
  for (const tipo of ['mousedown', 'click']) area.addEventListener(tipo, barrarSegundoToque, true);
}

const doisDigitos = (n) => String(n).padStart(2, '0');
export const hora = (d) => `${doisDigitos(d.getHours())}:${doisDigitos(d.getMinutes())}`;
export function quando(d, agora = new Date()) {
  return d.toDateString() === agora.toDateString() ? hora(d) : `${doisDigitos(d.getDate())}/${doisDigitos(d.getMonth() + 1)} ${hora(d)}`;
}
export const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
