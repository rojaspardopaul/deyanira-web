// Caso de uso: alta admin de una reserva "A MEDIDA" — varios servicios agrupados
// con PRECIO EDITABLE por línea, SIN paquete del catálogo. Resuelve los casos
// negociados (p. ej. "novia + 2 familiares" a un precio acordado que no calza con
// ningún paquete listado). Crea N citas CONFIRMADAS en un grupo y, si se registra
// adelanto, su BookingPayment 'paid' + recibo + correo. Reusa el scheduler y el
// mismo repo que el alta de paquete (allí packageId = null).

import { randomUUID } from 'crypto';
import type { ContextoTenant } from '../../../shared/context/ContextoTenant';
import {
  SolicitudCitaInvalidaError,
  CitaEnPasadoError,
  ServicioNoEncontradoError,
} from '../domain/errors';
import type { CitaRepositorio, LineaReserva, DepositoAdminInput } from '../domain/ports/CitaRepositorio';
import type { CatalogoReservas } from '../domain/ports/CatalogoReservas';
import type { Scheduler, ItemProgramable } from '../domain/ports/Scheduler';
import type { Reloj } from '../domain/ports/Reloj';
import type { Notificador } from '../domain/ports/Notificador';
import type { CitaPersistida } from '../domain/ports/CitaRepositorio';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^\d{2}:\d{2}$/;
const DEPOSITO_PORCENTAJE_DEFECTO = 50;

export interface ItemMedida {
  readonly serviceId: string;
  readonly staffId?: string | null;
  readonly onDuty?: boolean;
  readonly pricePen: number; // precio editable de la línea
  readonly group?: number | null; // índice del grupo (varios servicios = una línea sumada)
}

export interface CrearReservaAMedidaComando {
  readonly items?: ItemMedida[];
  readonly date?: string;
  readonly startTime?: string;
  readonly label?: string | null; // etiqueta del grupo, ej. "Novia + 2 familiares"
  readonly notes?: string | null;
  readonly guestName?: string;
  readonly guestPhone?: string | null;
  readonly guestEmail?: string | null;
  readonly customerId?: string | null;
  readonly recordDeposit?: boolean;
  readonly depositPercent?: number | null;
  readonly depositPaidPen?: number | null;
  readonly depositPaidAt?: string | null; // fecha real del pago 'YYYY-MM-DD'
  readonly method?: string;
  readonly proofImageUrl?: string | null;
  readonly adminId?: string | null; // verifiedBy
  // Lugar / servicio a domicilio (informativo: no cambia los precios)
  readonly atHome?: boolean;
  readonly atHomeAddress?: string | null;
  readonly atHomeDistrict?: string | null;
  readonly clientPickup?: boolean;
}

export interface ResultadoCrearReservaAMedida {
  readonly bookingGroupId: string;
  readonly appointments: CitaPersistida[];
  readonly bookingPaymentId: string | null;
  readonly receiptNumber: string | null;
}

export class CrearReservaAMedida {
  constructor(
    private readonly catalogo: CatalogoReservas,
    private readonly citas: CitaRepositorio,
    private readonly scheduler: Scheduler,
    private readonly reloj: Reloj,
    private readonly notificador: Notificador,
  ) {}

  async ejecutar(ctx: ContextoTenant, c: CrearReservaAMedidaComando): Promise<ResultadoCrearReservaAMedida> {
    if (!Array.isArray(c.items) || c.items.length === 0) throw new SolicitudCitaInvalidaError('Agrega al menos un servicio');
    if (!c.date || !DATE_RE.test(c.date)) throw new SolicitudCitaInvalidaError('date debe ser YYYY-MM-DD');
    if (!c.startTime || !TIME_RE.test(c.startTime)) throw new SolicitudCitaInvalidaError('startTime inválido');
    if (!c.guestName || !String(c.guestName).trim()) throw new SolicitudCitaInvalidaError('Nombre del cliente requerido');
    if (c.date < this.reloj.ahoraLima().fecha) throw new CitaEnPasadoError('No se pueden crear citas en el pasado');

    for (const it of c.items) {
      if (!it.serviceId || !UUID_RE.test(it.serviceId)) throw new ServicioNoEncontradoError('Servicio inválido en items');
      const precio = Number(it.pricePen);
      if (!Number.isFinite(precio) || precio < 0) throw new SolicitudCitaInvalidaError('Precio inválido en un servicio');
    }

    // Servicios (se aceptan inactivos, igual que en paquetes): duración para agendar + validación.
    const serviceIds = Array.from(new Set(c.items.map((i) => i.serviceId)));
    const servicios = await this.catalogo.cargarServiciosParaLote(ctx, serviceIds, true);
    const serviceById = new Map(servicios.map((s) => [s.id, s]));
    for (const it of c.items) {
      if (!serviceById.has(it.serviceId)) throw new ServicioNoEncontradoError('Servicio inválido en items');
    }

    // El precio editable viaja con la línea vía addonPricePen (el scheduler lo
    // preserva por item, sin depender del reordenamiento por parallelGroup).
    const programables: ItemProgramable[] = c.items.map((it) => ({
      serviceId: it.serviceId,
      staffId: it.staffId ?? null,
      onDuty: it.onDuty ?? !it.staffId,
      addonPricePen: Math.round(Number(it.pricePen) * 100) / 100,
    }));

    const scheduled = this.scheduler.programar({ items: programables, serviceById, date: c.date, startTime: c.startTime });
    const bookingGroupId = randomUUID();

    const totals = scheduled.map((s) => Number(s.addonPricePen) || 0);
    const grandTotal = Math.round(totals.reduce((sum, n) => sum + n, 0) * 100) / 100;

    // scheduleItems preserva el orden de entrada → scheduled[i] ↔ c.items[i].
    const lineas: LineaReserva[] = scheduled.map((s, i) => {
      const g = c.items![i]?.group;
      return {
        onDutyStaff: s.onDutyStaff,
        staffId: s.staffId,
        serviceId: s.serviceId,
        date: s.date,
        startTime: s.startTime,
        endTime: s.endTime,
        totalPen: totals[i],
        lineGroup: g != null ? String(g) : null,
      };
    });

    // Adelanto opcional (se guarda como pagado + recibo). % configurable (default 50).
    let deposito: DepositoAdminInput | null = null;
    if (c.recordDeposit) {
      const depositPercent = c.depositPercent != null && Number.isFinite(Number(c.depositPercent))
        ? Math.min(100, Math.max(0, Math.round(Number(c.depositPercent))))
        : DEPOSITO_PORCENTAJE_DEFECTO;
      const depositPen = Math.round(grandTotal * depositPercent) / 100;
      const paidPen = c.depositPaidPen != null ? Number(c.depositPaidPen) : depositPen;
      const balancePen = Math.max(0, Math.round((grandTotal - paidPen) * 100) / 100);
      deposito = {
        total: grandTotal,
        depositPercent,
        depositPen,
        paidPen,
        balancePen,
        method: c.method || 'cash',
        proofImageUrl: c.proofImageUrl || null,
        verifiedBy: c.adminId || null,
        // 'YYYY-MM-DD' → mediodía UTC: al recortar el ISO (recibo/contrato) queda la fecha correcta.
        paidAt: c.depositPaidAt && DATE_RE.test(c.depositPaidAt) ? new Date(`${c.depositPaidAt}T12:00:00Z`) : null,
      };
    }

    // Lugar / a domicilio (informativo).
    const aDomicilio = Boolean(c.atHome);
    const direccion = c.atHomeAddress ? String(c.atHomeAddress).trim().slice(0, 200) : '';
    if (aDomicilio && !direccion) {
      throw new SolicitudCitaInvalidaError('La dirección es obligatoria para servicio a domicilio');
    }
    const domicilio = {
      aDomicilio,
      direccion: aDomicilio ? direccion : null,
      distrito: aDomicilio && c.atHomeDistrict ? String(c.atHomeDistrict).slice(0, 80) : null,
      recogeCliente: aDomicilio ? Boolean(c.clientPickup) : false,
    };

    // Etiqueta del grupo (ej. "Novia + 2 familiares") → nota de la primera cita.
    const label = c.label ? String(c.label).trim().slice(0, 120) : '';
    const extraNotes = c.notes ? String(c.notes).trim().slice(0, 500) : '';
    const notas = [label, extraNotes].filter(Boolean).join(' — ') || null;

    const customerId = c.customerId && UUID_RE.test(c.customerId) ? c.customerId : null;
    const { created, payment } = await this.citas.crearPaqueteAdmin(ctx, {
      lineas,
      packageId: null, // reserva a medida: sin paquete del catálogo
      bookingGroupId,
      notas,
      solicitante: {
        customerId,
        guestName: String(c.guestName).slice(0, 100),
        guestPhone: c.guestPhone ? String(c.guestPhone).slice(0, 20) : null,
        guestEmail: c.guestEmail ? String(c.guestEmail).slice(0, 100) : null,
      },
      domicilio,
      deposito,
    });

    // Aviso al cliente (fire-and-forget): con adelanto → recibo; sin adelanto → confirmación.
    if (c.guestEmail) {
      const ordenadas = [...created].sort(
        (a, b) =>
          String(a.date).localeCompare(String(b.date)) ||
          String(a.startTime).localeCompare(String(b.startTime)),
      );
      const contacto = { email: c.guestEmail, nombre: String(c.guestName) };
      if (payment) {
        this.notificador.reciboAdelanto(payment, ordenadas, contacto, null);
      } else {
        this.notificador.reservaConfirmada(ordenadas, contacto, null, null);
      }
    }

    return {
      bookingGroupId,
      appointments: created,
      bookingPaymentId: payment?.id ?? null,
      receiptNumber: payment?.receiptNumber ?? null,
    };
  }
}
