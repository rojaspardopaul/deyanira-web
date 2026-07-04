// Adaptador de renderizado del contrato. Carga los datos del salón (incluida la
// identificación legal razón social / RUC) y reutiliza lib/receipts/contractHtml.

import prisma from '../../../shared/database/prisma';
import type { ContratoRenderer, DatosContrato } from '../domain/ports/ContratoRenderer';
import type { ReciboPersistido } from '../domain/ports/ReciboRepositorio';

/* eslint-disable @typescript-eslint/no-var-requires */
const { renderContractHtml } = require('../../../lib/receipts/contractHtml') as {
  renderContractHtml: (datos: { receipt: unknown; salon: unknown; contract: unknown; booking?: unknown }) => string;
};
const { computeBookingDetail } = require('../../../lib/receipts/bookingDetail') as {
  computeBookingDetail: (prisma: unknown, bookingGroupId: string | null) => Promise<unknown>;
};

export class ContratoRendererLib implements ContratoRenderer {
  async html(recibo: ReciboPersistido, datos: DatosContrato): Promise<string> {
    const salon = await prisma.setting
      .findFirst({
        select: {
          salonName: true, razonSocial: true, ruc: true,
          address: true, district: true, city: true,
          phone: true, whatsapp: true, logoUrl: true,
          cancellationHours: true,
        },
      })
      .catch(() => null);
    // Fechas reales del servicio (día central + prueba) desde la reserva vinculada.
    const booking = await computeBookingDetail(prisma, recibo.bookingGroupId).catch(() => null);
    return renderContractHtml({ receipt: recibo, salon: salon || {}, contract: datos, booking });
  }
}
