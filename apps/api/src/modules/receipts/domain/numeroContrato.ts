// Número de contrato derivado del recibo (REC-… / DMB-… → CON-…). El contrato queda
// ligado al recibo que lo respalda, sin una secuencia extra en BD. DEBE coincidir con
// la derivación de lib/receipts/contractHtml.js (contractNumber) para que el número
// persistido sea el mismo que muestra el PDF.
export function numeroContrato(receiptNumber: string | null | undefined): string {
  const rn = (receiptNumber || '').trim();
  if (/^(DMB|REC)/i.test(rn)) return rn.replace(/^(DMB|REC)/i, 'CON');
  return rn ? `CON-${rn}` : 'CONTRATO';
}
