const TECLADO = 'Se não der, toque no campo Frase e use o microfone do teclado.';
const ERROS = {
  'service-not-allowed': `O serviço de voz do celular recusou. ${TECLADO}`,
  'audio-capture': `O celular não conseguiu usar o microfone. Outro app pode estar usando. ${TECLADO}`,
  network: `A voz precisa de internet. ${TECLADO}`,
  'no-speech': 'Não ouvi nada. Toque no botão e tente de novo.',
};
const NEGADO = {
  denied: 'O navegador bloqueou o microfone para este site. Libere nas configurações do site.',
  granted: 'O site está liberado, mas o celular não deixou o navegador usar o microfone. Veja as permissões do navegador no Android.',
};

const microfoneDoSite = () => navigator.permissions.query({ name: 'microphone' });

// Em alguns celulares a voz é recusada sem o Android perguntar nada. Este pedido faz a pergunta aparecer.
let liberado = false;
async function liberarMicrofone() {
  if (liberado || !navigator.mediaDevices?.getUserMedia) return;
  const som = await navigator.mediaDevices.getUserMedia({ audio: true });
  som.getTracks().forEach((t) => t.stop());
  liberado = true;
}

export function criarVoz({
  Reconhecimento, aoParcial, aoFim, aoErro, verPermissao = microfoneDoSite, pedirMicrofone = liberarMicrofone,
}) {
  let atual = null;

  // O código vai junto: é por ele que se descobre, pelo print, o que travou no celular.
  async function avisar(codigo, nome = codigo) {
    if (codigo !== 'not-allowed') {
      aoErro(`${ERROS[codigo] ?? `A voz falhou. ${TECLADO}`} (${nome})`);
      return;
    }
    let estado = '?';
    try {
      estado = (await verPermissao()).state;
    } catch {
      // Navegador que não informa a permissão: fica o aviso geral.
    }
    aoErro(`${NEGADO[estado] ?? 'O microfone não foi liberado. Toque em Falar e em Permitir.'} ${TECLADO} (${nome}, ${estado})`);
  }

  return {
    disponivel: typeof Reconhecimento === 'function',

    async iniciar() {
      if (atual) return;
      const pedido = { stop() { atual = null; avisar('no-speech'); } };
      atual = pedido;
      try {
        await pedirMicrofone();
      } catch (e) {
        if (atual !== pedido) return;
        atual = null;
        avisar(e.name === 'NotAllowedError' ? 'not-allowed' : 'audio-capture', e.name);
        return;
      }
      if (atual !== pedido) return;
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
