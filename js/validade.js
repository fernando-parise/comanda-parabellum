// Validade da chave. O GitHub não deixa a página ler a data: quem informa é a pessoa, na entrada.
const AVISAR_ANTES = 7;
const DIA = 86400000;

const ehData = (d) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d));
const doisDigitos = (n) => String(n).padStart(2, '0');
export const dataLocal = (d = new Date()) => `${d.getFullYear()}-${doisDigitos(d.getMonth() + 1)}-${doisDigitos(d.getDate())}`;

// Vazio é aceito: sem a data, o app só deixa de avisar antes.
export function lerValidade(texto, hoje = dataLocal()) {
  const data = String(texto ?? '').trim();
  if (!data) return null;
  if (!ehData(data)) throw new Error('A validade não é uma data. Confira ou deixe em branco.');
  if (data < hoje) throw new Error('A validade informada já passou. Confira ou deixe em branco.');
  return data;
}

export function avisoDeValidade(vence, hoje = dataLocal()) {
  if (!ehData(vence)) return null;
  const dias = Math.round((Date.parse(vence) - Date.parse(hoje)) / DIA);
  if (dias > AVISAR_ANTES) return null;
  const data = vence.split('-').reverse().slice(0, 2).join('/');
  if (dias < 0) return `A validade da chave deste aparelho passou em ${data}.`;
  if (dias === 0) return 'A chave deste aparelho vence hoje.';
  return `A chave deste aparelho vence em ${dias === 1 ? '1 dia' : `${dias} dias`} (${data}).`;
}
