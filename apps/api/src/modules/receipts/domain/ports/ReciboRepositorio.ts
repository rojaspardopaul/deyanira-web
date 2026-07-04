// Puerto de persistencia de recibos (Receipt + ReceiptItem + ReceiptPayment).
// La implementación con Prisma vive en infrastructure/. El dominio solo conoce
// esta interfaz. Todos los métodos reciben ContextoTenant (seam multiempresa).

import type { ContextoTenant } from '../../../../shared/context/ContextoTenant';

export interface ItemRecibo {
  readonly description: string;
  readonly qty: number;
  readonly unitPen: number;
  readonly amountPen: number;
}

export interface PagoRecibo {
  readonly id: string;
  readonly amountPen: number;
  readonly method: string;
  readonly paidAt: string;
  readonly note: string | null;
  readonly proofImageUrl: string | null;
  readonly registeredBy: string | null;
  readonly createdAt: string;
}

/** Recibo completo ya persistido (montos como números, fechas ISO). */
export interface ReciboPersistido {
  readonly id: string;
  readonly receiptNumber: string;
  readonly customerId: string | null;
  readonly customerName: string;
  readonly customerEmail: string | null;
  readonly customerPhone: string | null;
  readonly title: string | null;
  readonly totalPen: number;
  readonly paidPen: number;
  readonly balancePen: number;
  readonly status: string; // pending | partial | paid | cancelled
  readonly bookingGroupId: string | null;
  readonly packageId: string | null;
  readonly notes: string | null;
  readonly createdBy: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly items: ItemRecibo[];
  readonly payments: PagoRecibo[];
}

export interface CrearReciboDatos {
  readonly customerId?: string | null;
  readonly customerName: string;
  readonly customerEmail?: string | null;
  readonly customerPhone?: string | null;
  readonly title?: string | null;
  readonly items: ItemRecibo[];
  readonly totalPen: number;
  readonly bookingGroupId?: string | null;
  readonly packageId?: string | null;
  readonly notes?: string | null;
  readonly createdBy?: string | null;
}

export interface NuevoPagoDatos {
  readonly amountPen: number;
  readonly method: string;
  readonly paidAt?: string | null;
  readonly note?: string | null;
  readonly proofImageUrl?: string | null;
  readonly registeredBy?: string | null;
}

export interface FiltrosRecibos {
  readonly status: string | null;
  readonly q: string | null;
}

export interface LineaSimple {
  readonly description: string;
  readonly amountPen: number;
}

/** Pago/adelanto ya existente de una reserva (de un BookingPayment online o de un
 *  recibo previo), si lo hay. */
export interface DepositoResumen {
  readonly totalPen: number;
  readonly depositPen: number;
  readonly paidPen: number;
  readonly balancePen: number;
  readonly status: string;
  readonly receiptNumber: string | null;
  readonly method: string | null;
  readonly paidAt: string | null;
}

/** Resumen de una reserva (grupo de citas) para crear un recibo a partir de ella. */
export interface BookingResumen {
  readonly bookingGroupId: string;
  readonly packageId: string | null;
  readonly isPackage: boolean;
  readonly date: string;
  readonly label: string;
  readonly total: number;
  readonly status: string; // estado del grupo de citas
  readonly items: LineaSimple[];
  readonly deposit: DepositoResumen | null;
}

export interface CriterioBookings {
  readonly customerId?: string | null;
  readonly phone?: string | null;
}

/** Una cita del cronograma de la reserva (para recibo/contrato). */
export interface CitaCronograma {
  readonly serviceName: string;
  readonly date: string;       // 'YYYY-MM-DD'
  readonly startTime: string;  // 'HH:mm'
  readonly endTime: string;
  readonly atHome: boolean;
  readonly address: string | null;
  readonly district: string | null;
  readonly isTrial: boolean;   // prueba anticipada (fecha anterior al día central)
}

/** Detalle de la reserva vinculada, leído de las citas (día central + prueba). */
export interface DetalleReserva {
  readonly bookingGroupId: string;
  readonly isPackage: boolean;
  readonly packageName: string | null;
  readonly eventTypeName: string | null;
  readonly centralDate: string | null;   // 'YYYY-MM-DD' día del evento
  readonly centralTime: string | null;   // 'HH:mm' hora más temprana del día central
  readonly atHome: boolean;
  readonly locationLabel: string;         // dirección a domicilio o local del salón
  readonly appointments: CitaCronograma[];
  readonly trials: { serviceName: string; date: string; startTime: string }[];
}

/** Datos propios del contrato que se persisten (los ingresa el admin). */
export interface DatosContratoPersistir {
  readonly clienteDni?: string | null;
  readonly serviceDate?: string | null; // 'YYYY-MM-DD'
  readonly serviceTime?: string | null; // 'HH:mm'
  readonly location?: string | null;
  readonly dueDate?: string | null; // 'YYYY-MM-DD'
  readonly extraTerms?: string | null;
}

/** Contrato ya persistido (1:1 con el recibo). */
export interface ContratoPersistido extends DatosContratoPersistir {
  readonly id: string;
  readonly contractNumber: string;
  readonly receiptId: string;
  readonly lastSentAt: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface ReciboRepositorio {
  /** Crea el recibo + sus items. Genera el número de recibo. */
  crear(ctx: ContextoTenant, datos: CrearReciboDatos): Promise<ReciboPersistido>;

  /** Guarda (upsert) el contrato del recibo con su número derivado. */
  guardarContrato(ctx: ContextoTenant, receiptId: string, contractNumber: string, datos: DatosContratoPersistir): Promise<ContratoPersistido>;

  /** Busca el contrato persistido de un recibo. null si no se ha guardado. */
  buscarContrato(ctx: ContextoTenant, receiptId: string): Promise<ContratoPersistido | null>;

  /** Marca lastSentAt = ahora (al enviar el contrato por correo). */
  marcarContratoEnviado(ctx: ContextoTenant, receiptId: string): Promise<void>;

  /** Busca un recibo por id (con items y pagos). null si no existe. */
  buscar(ctx: ContextoTenant, id: string): Promise<ReciboPersistido | null>;

  /** Listado admin con filtros (status / texto). */
  listar(ctx: ContextoTenant, filtros: FiltrosRecibos): Promise<ReciboPersistido[]>;

  /** Registra un abono y recalcula paidPen/balancePen/status (transacción). */
  agregarPago(ctx: ContextoTenant, id: string, pago: NuevoPagoDatos): Promise<ReciboPersistido>;

  /** Anula el recibo (status 'cancelled'). */
  anular(ctx: ContextoTenant, id: string): Promise<ReciboPersistido>;

  /** Reservas (grupos de citas) de un cliente + su adelanto, para crear un recibo. */
  bookingsCliente(ctx: ContextoTenant, criterio: CriterioBookings): Promise<BookingResumen[]>;

  /** Detalle de la reserva (citas con fechas reales) por bookingGroupId. null si no hay. */
  detalleReserva(ctx: ContextoTenant, bookingGroupId: string): Promise<DetalleReserva | null>;
}
