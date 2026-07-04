// Dominios de correo temporal/desechable bloqueados en el REGISTRO (el alta va
// directo a Supabase, así que esta validación vive en el cliente).
// Fuente de verdad y lista gemela del backend: apps/api/src/lib/antifraud.js
// (pedidos y reservas). Mantener ambas listas iguales al añadir dominios.

const DISPOSABLE_DOMAINS = new Set([
  'asitrai.com', // usado por el caso "pedro noa" (2026-07-03)
  '10minutemail.com', 'burnermail.io', 'dispostable.com', 'discard.email',
  'emailondeck.com', 'fakeinbox.com', 'getairmail.com', 'getnada.com',
  'guerrillamail.com', 'guerrillamail.info', 'guerrillamail.net', 'grr.la',
  'inboxkitten.com', 'maildrop.cc', 'mailinator.com', 'mail-temp.com',
  'mailnesia.com', 'minuteinbox.com', 'mintemail.com', 'mohmal.com',
  'mytemp.email', 'sharklasers.com', 'spamgourmet.com', 'temp-mail.org',
  'temp-mail.io', 'tempail.com', 'tempinbox.com', 'tempmail.com',
  'tempmail.dev', 'tempmailo.com', 'tempr.email', 'throwawaymail.com',
  'trash-mail.com', 'trashmail.com', 'yopmail.com', 'yopmail.fr',
]);

export function isDisposableEmail(email: string): boolean {
  if (!email) return false;
  const at = email.lastIndexOf('@');
  if (at < 0) return false;
  return DISPOSABLE_DOMAINS.has(email.slice(at + 1).trim().toLowerCase());
}
