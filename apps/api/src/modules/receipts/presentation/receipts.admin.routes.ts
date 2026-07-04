// Presentación HTTP admin del módulo de recibos. Se monta DENTRO del router admin
// (hereda isAdmin/CSRF/audit). Handlers delgados → caso de uso → responder.

import express, { type Request, type Response, type NextFunction, type RequestHandler } from 'express';
import { crearModuloRecibos } from '../index';
import { CrearReciboSchema, AgregarPagoSchema, ContratoDatosSchema } from './receipts.schemas';
import { traducirError } from '../../../shared/http/traducirError';

/* eslint-disable @typescript-eslint/no-var-requires */
const { validate, UUID_RE } = require('../../../lib/validate') as {
  validate: (schemas: unknown) => RequestHandler;
  UUID_RE: RegExp;
};
const { BadRequest } = require('../../../lib/errors') as { BadRequest: (msg: string) => Error };

interface AdminReq extends Request {
  admin: { id?: string };
  tenant: { tenantId: string };
}

export function crearRouterAdminRecibos(): express.Router {
  const { crearRecibo, listarRecibos, obtenerRecibo, agregarPago, anularRecibo, generarPDF, enviarPorCorreo, generarPDFContrato, enviarContratoPorCorreo, guardarContrato, obtenerContrato, listarBookingsCliente, obtenerDetalleReserva } =
    crearModuloRecibos();
  const router = express.Router();

  // GET /api/admin/receipts/customer-bookings?customerId=&phone= — reservas del
  // cliente + su adelanto, para crear un recibo vinculado.
  router.get('/receipts/customer-bookings', (async (req: Request, res: Response, next: NextFunction) => {
    try {
      const r = req as AdminReq;
      const { customerId, phone } = r.query as Record<string, string | undefined>;
      const cid = customerId && UUID_RE.test(customerId) ? customerId : null;
      res.json(await listarBookingsCliente.ejecutar(r.tenant, { customerId: cid, phone: phone ?? null }));
    } catch (err) {
      next(traducirError(err));
    }
  }) as RequestHandler);

  // GET /api/admin/receipts — listado (filtros status / q)
  router.get('/receipts', (async (req: Request, res: Response, next: NextFunction) => {
    try {
      const r = req as AdminReq;
      const { status, q } = r.query as Record<string, string | undefined>;
      res.json(await listarRecibos.ejecutar(r.tenant, { status: status ?? null, q: q ?? null }));
    } catch (err) {
      next(traducirError(err));
    }
  }) as RequestHandler);

  // POST /api/admin/receipts — crear recibo (+ pago inicial opcional)
  router.post('/receipts', validate({ body: CrearReciboSchema }), (async (req: Request, res: Response, next: NextFunction) => {
    try {
      const r = req as AdminReq;
      const recibo = await crearRecibo.ejecutar(r.tenant, { ...r.body, createdBy: r.admin?.id ?? null });
      res.status(201).json(recibo);
    } catch (err) {
      next(traducirError(err));
    }
  }) as RequestHandler);

  // GET /api/admin/receipts/:id/booking-detail — detalle de la reserva vinculada
  // (citas con fechas reales: día central + prueba) para autocompletar el contrato.
  router.get('/receipts/:id/booking-detail', (async (req: Request, res: Response, next: NextFunction) => {
    try {
      const r = req as AdminReq;
      if (!UUID_RE.test(r.params.id)) return next(BadRequest('id inválido'));
      res.json(await obtenerDetalleReserva.ejecutar(r.tenant, r.params.id));
    } catch (err) {
      next(traducirError(err));
    }
  }) as RequestHandler);

  // GET /api/admin/receipts/:id — detalle
  router.get('/receipts/:id', (async (req: Request, res: Response, next: NextFunction) => {
    try {
      const r = req as AdminReq;
      if (!UUID_RE.test(r.params.id)) return next(BadRequest('id inválido'));
      res.json(await obtenerRecibo.ejecutar(r.tenant, r.params.id));
    } catch (err) {
      next(traducirError(err));
    }
  }) as RequestHandler);

  // POST /api/admin/receipts/:id/payments — registrar un abono
  router.post('/receipts/:id/payments', validate({ body: AgregarPagoSchema }), (async (req: Request, res: Response, next: NextFunction) => {
    try {
      const r = req as AdminReq;
      if (!UUID_RE.test(r.params.id)) return next(BadRequest('id inválido'));
      const recibo = await agregarPago.ejecutar(r.tenant, {
        id: r.params.id,
        amountPen: Number(r.body.amountPen),
        method: r.body.method,
        paidAt: r.body.paidAt ?? null,
        note: r.body.note ?? null,
        registeredBy: r.admin?.id ?? null,
      });
      res.json(recibo);
    } catch (err) {
      next(traducirError(err));
    }
  }) as RequestHandler);

  // POST /api/admin/receipts/:id/cancel — anular recibo
  router.post('/receipts/:id/cancel', (async (req: Request, res: Response, next: NextFunction) => {
    try {
      const r = req as AdminReq;
      if (!UUID_RE.test(r.params.id)) return next(BadRequest('id inválido'));
      res.json(await anularRecibo.ejecutar(r.tenant, r.params.id));
    } catch (err) {
      next(traducirError(err));
    }
  }) as RequestHandler);

  // GET /api/admin/receipts/:id/pdf — PDF del recibo (descarga/inline)
  router.get('/receipts/:id/pdf', (async (req: Request, res: Response, next: NextFunction) => {
    try {
      const r = req as AdminReq;
      if (!UUID_RE.test(r.params.id)) return next(BadRequest('id inválido'));
      const { recibo, pdf } = await generarPDF.ejecutar(r.tenant, r.params.id);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `inline; filename="Recibo-${recibo.receiptNumber}.pdf"`);
      res.send(pdf);
    } catch (err) {
      next(traducirError(err));
    }
  }) as RequestHandler);

  // POST /api/admin/receipts/:id/send-email — enviar recibo con PDF adjunto
  router.post('/receipts/:id/send-email', (async (req: Request, res: Response, next: NextFunction) => {
    try {
      const r = req as AdminReq;
      if (!UUID_RE.test(r.params.id)) return next(BadRequest('id inválido'));
      res.json(await enviarPorCorreo.ejecutar(r.tenant, r.params.id));
    } catch (err) {
      next(traducirError(err));
    }
  }) as RequestHandler);

  // GET /api/admin/receipts/:id/contract — contrato persistido (para prellenar). null si no hay.
  router.get('/receipts/:id/contract', (async (req: Request, res: Response, next: NextFunction) => {
    try {
      const r = req as AdminReq;
      if (!UUID_RE.test(r.params.id)) return next(BadRequest('id inválido'));
      res.json(await obtenerContrato.ejecutar(r.tenant, r.params.id));
    } catch (err) {
      next(traducirError(err));
    }
  }) as RequestHandler);

  // POST /api/admin/receipts/:id/contract — guardar (upsert) los datos del contrato.
  router.post('/receipts/:id/contract', validate({ body: ContratoDatosSchema }), (async (req: Request, res: Response, next: NextFunction) => {
    try {
      const r = req as AdminReq;
      if (!UUID_RE.test(r.params.id)) return next(BadRequest('id inválido'));
      res.json(await guardarContrato.ejecutar(r.tenant, r.params.id, r.body));
    } catch (err) {
      next(traducirError(err));
    }
  }) as RequestHandler);

  // POST /api/admin/receipts/:id/contract/pdf — PDF del CONTRATO. Los datos del
  // contrato viajan en el body y también se persisten (upsert) al generar.
  router.post('/receipts/:id/contract/pdf', validate({ body: ContratoDatosSchema }), (async (req: Request, res: Response, next: NextFunction) => {
    try {
      const r = req as AdminReq;
      if (!UUID_RE.test(r.params.id)) return next(BadRequest('id inválido'));
      const { recibo, pdf } = await generarPDFContrato.ejecutar(r.tenant, r.params.id, r.body);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `inline; filename="Contrato-${recibo.receiptNumber}.pdf"`);
      res.send(pdf);
    } catch (err) {
      next(traducirError(err));
    }
  }) as RequestHandler);

  // POST /api/admin/receipts/:id/contract/send-email — enviar el contrato con PDF adjunto
  router.post('/receipts/:id/contract/send-email', validate({ body: ContratoDatosSchema }), (async (req: Request, res: Response, next: NextFunction) => {
    try {
      const r = req as AdminReq;
      if (!UUID_RE.test(r.params.id)) return next(BadRequest('id inválido'));
      res.json(await enviarContratoPorCorreo.ejecutar(r.tenant, r.params.id, r.body));
    } catch (err) {
      next(traducirError(err));
    }
  }) as RequestHandler);

  return router;
}
