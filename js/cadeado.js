// Comanda aberta em outro aparelho: cadeado fechado enquanto espera; quando ela é liberada, ele abre e some.
import { icone } from './arte.js';
import { el } from './dom.js';
import { ocupadaPor } from './dominio.js';

// Tempo do cadeado abrindo, igual ao do movimento "sumir" em app.css.
export const ABRINDO_MS = 300;

export function criarCadeados(agora = Date.now) {
  const presas = new Map();
  const abrindo = new Map();
  return {
    // Diz se alguma acabou de abrir. Comanda que sumiu foi cobrada ou apagada, e sem sinal ninguém sabe se liberou: nesses casos não abre.
    acompanhar(abertas, comSinal) {
      const ids = new Set(abertas.map((a) => a.comandaId));
      for (const mapa of [presas, abrindo]) for (const id of mapa.keys()) if (!ids.has(id)) mapa.delete(id);
      let abriu = false;
      for (const { comandaId, ocupada } of abertas) {
        if (ocupada) {
          presas.set(comandaId, ocupada);
          abrindo.delete(comandaId);
        } else if (presas.has(comandaId)) {
          if (comSinal) abrindo.set(comandaId, { quem: presas.get(comandaId), ate: agora() + ABRINDO_MS });
          presas.delete(comandaId);
          abriu ||= comSinal;
        }
      }
      return abriu;
    },
    de({ comandaId, ocupada }) {
      if (ocupada) return { quem: ocupada, abrindo: false };
      const a = abrindo.get(comandaId);
      return a && agora() < a.ate ? { quem: a.quem, abrindo: true } : null;
    },
  };
}

const comCadeado = ({ quem }) => [icone('cadeado', 'cadeado'), el('span', {}, `${ocupadaPor(quem)}.`)];
// Abrindo é só enfeite: o leitor de tela não ouve de novo quem estava com a comanda.
const marcas = (classe, { abrindo }) => (abrindo ? { class: `${classe} abrindo`, 'aria-hidden': 'true' } : { class: classe });

export const linhaPresa = (tag, classe, preso) => el(tag, marcas(`${classe} presa`, preso), comCadeado(preso));
export const notaPresa = (preso, dica) => el('div', { ...marcas('nota alerta', preso), role: preso.abrindo ? null : 'status' },
  el('p', { class: 'presa' }, comCadeado(preso)), el('p', {}, dica));
