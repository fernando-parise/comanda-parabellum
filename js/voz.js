const SEM_MICROFONE = 'O microfone não foi liberado.';
const ERROS = {
  'not-allowed': SEM_MICROFONE,
  'service-not-allowed': SEM_MICROFONE,
  'audio-capture': SEM_MICROFONE,
  network: 'A voz precisa de internet. Digite a frase ou lance tocando.',
  'no-speech': 'Não ouvi nada. Toque em Falar e tente de novo.',
};

export function criarVoz({ Reconhecimento, aoParcial, aoFim, aoErro }) {
  let atual = null;

  return {
    disponivel: typeof Reconhecimento === 'function',

    iniciar() {
      if (atual) return;
      const mic = new Reconhecimento();
      let texto = '';
      let falhou = false;
      Object.assign(mic, { lang: 'pt-BR', interimResults: true, continuous: false, maxAlternatives: 1 });
      mic.addEventListener('result', (e) => {
        // No Android, cada resultado pode repetir desde o começo o que já foi dito.
        texto = [...e.results].map((r) => r[0].transcript.trim())
          .reduce((dito, t) => (t.toLowerCase().startsWith(dito.toLowerCase()) ? t : `${dito} ${t}`), '').trim();
        aoParcial(texto);
      });
      mic.addEventListener('error', (e) => {
        if (e.error === 'aborted') return;
        falhou = true;
        aoErro(ERROS[e.error] ?? 'A voz falhou. Digite a frase ou lance tocando.');
      });
      mic.addEventListener('end', () => {
        atual = null;
        if (!falhou) aoFim(texto);
      });
      atual = mic;
      mic.start();
    },

    parar: () => atual?.stop(),
  };
}
