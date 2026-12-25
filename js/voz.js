const TECLADO = 'Se não der, toque no campo Frase e use o microfone do teclado.';
const ERROS = {
  'service-not-allowed': `O serviço de voz do celular recusou. ${TECLADO}`,
  'audio-capture': `O celular não conseguiu usar o microfone. Outro app pode estar usando. ${TECLADO}`,
  network: `A voz precisa de internet. ${TECLADO}`,
  'no-speech': 'Não ouvi nada. Toque em Falar e tente de novo.',
};
const NEGADO = {
  denied: 'O navegador bloqueou o microfone para este site. Libere nas configurações do site.',
  granted: 'O site está liberado, mas o celular não deixou o navegador usar o microfone. Veja as permissões do navegador no Android.',
};

const microfoneDoSite = () => navigator.permissions.query({ name: 'microphone' });

export function criarVoz({ Reconhecimento, aoParcial, aoFim, aoErro, verPermissao = microfoneDoSite }) {
  let atual = null;

  // O código vai junto: é por ele que se descobre, pelo print, o que travou no celular.
  async function avisar(codigo) {
    if (codigo !== 'not-allowed') {
      aoErro(`${ERROS[codigo] ?? `A voz falhou. ${TECLADO}`} (${codigo})`);
      return;
    }
    let estado = '?';
    try {
      estado = (await verPermissao()).state;
    } catch {
      // Navegador que não informa a permissão: fica o aviso geral.
    }
    aoErro(`${NEGADO[estado] ?? 'O microfone não foi liberado. Toque em Falar e em Permitir.'} ${TECLADO} (${codigo}, ${estado})`);
  }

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
        falhou = true;
        avisar(e.error);
      });
      mic.addEventListener('end', () => {
        atual = null;
        if (falhou) return;
        if (texto) aoFim(texto);
        else avisar('no-speech');
      });
      atual = mic;
      mic.start();
    },

    parar: () => atual?.stop(),
  };
}
