// Caso de uso: detalle de la reserva vinculada a un recibo (citas con fechas
// reales: día central + prueba). Alimenta el autocompletado del contrato en el
// panel admin. Devuelve null si el recibo no está vinculado a una reserva.

import type { ContextoTenant } from '../../../shared/context/ContextoTenant';
import type { ReciboRepositorio, DetalleReserva } from '../domain/ports/ReciboRepositorio';
import { ReciboNoEncontradoError } from '../domain/errors';

export class ObtenerDetalleReserva {
  constructor(private readonly repo: ReciboRepositorio) {}

  async ejecutar(ctx: ContextoTenant, id: string): Promise<DetalleReserva | null> {
    const recibo = await this.repo.buscar(ctx, id);
    if (!recibo) throw new ReciboNoEncontradoError('Recibo no encontrado');
    if (!recibo.bookingGroupId) return null;
    return this.repo.detalleReserva(ctx, recibo.bookingGroupId);
  }
}
