// Defensas antifraude para endpoints públicos transaccionales (pedidos, reservas).
// Complementa a middleware/abuseGuard (slow-down, reputación de IP, honeypot) y
// middleware/turnstile (captcha):
//   1. blockDisposableEmail — rechaza correos de dominios temporales/desechables
//      (cuentas tipo "pedro noa" con temp-mail que ensucian pedidos y reservas).
//   2. rejectBlockedCustomer — hace cumplir Customer.isActive=false: un cliente
//      desactivado desde /admin/clientes no puede crear pedidos ni reservas.

const prisma = require('./prisma');
const cache = require('./cache');
const logger = require('./logger');
const { BadRequest, Forbidden } = require('./errors');

// Dominios de correo temporal/desechable más comunes. Añadir aquí los que vayan
// apareciendo (se detectan en /admin/clientes o /admin/pedidos con correos raros).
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

function isDisposableEmail(email) {
  if (!email || typeof email !== 'string') return false;
  const at = email.lastIndexOf('@');
  if (at < 0) return false;
  const domain = email.slice(at + 1).trim().toLowerCase();
  return DISPOSABLE_DOMAINS.has(domain);
}

/**
 * Middleware factory: rechaza la request si el email extraído del body pertenece
 * a un dominio desechable. `getEmail(body)` indica dónde vive el email en cada
 * endpoint (pedidos: body.ship.email / body.shipEmail; reservas: body.guestEmail).
 */
function blockDisposableEmail(getEmail) {
  return (req, _res, next) => {
    let email = null;
    try { email = getEmail(req.body || {}); } catch { /* body inesperado */ }
    if (email && isDisposableEmail(email)) {
      logger.warn('disposable_email_blocked', { path: req.path, email });
      return next(BadRequest(
        'No aceptamos correos temporales. Usa un correo personal válido para poder contactarte.',
        'disposable_email',
      ));
    }
    next();
  };
}

/**
 * Middleware: si la request viene de un cliente autenticado (req.user, puesto por
 * isCustomer/optionalCustomer) cuyo Customer está desactivado, responde 403.
 * Cachea el flag 60s para no golpear la BD en cada request.
 */
function rejectBlockedCustomer() {
  const TTL_MS = 60 * 1000;
  return async (req, _res, next) => {
    const userId = req.user?.id;
    if (!userId) return next();
    try {
      const key = `customer:blocked:${userId}`;
      let blocked = cache.get(key);
      if (blocked === undefined || blocked === null) {
        const c = await prisma.customer.findUnique({ where: { id: userId }, select: { isActive: true } });
        blocked = !!(c && c.isActive === false);
        cache.set(key, blocked, TTL_MS);
      }
      if (blocked) {
        logger.warn('blocked_customer_rejected', { path: req.path, userId });
        return next(Forbidden('Tu cuenta está deshabilitada. Escríbenos por WhatsApp si crees que es un error.'));
      }
      next();
    } catch (err) {
      // Fallo de BD/caché: no bloquear al cliente legítimo.
      logger.warn('blocked_customer_check_failed', { msg: err.message });
      next();
    }
  };
}

module.exports = { isDisposableEmail, blockDisposableEmail, rejectBlockedCustomer, DISPOSABLE_DOMAINS };
