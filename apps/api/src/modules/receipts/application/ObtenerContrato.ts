// Caso de uso: obtener el registro persistido del CONTRATO de un recibo (para
// prellenar el formulario del contrato). null si aún no se ha guardado.

import type { ContextoTenant } from '../../../shared/context/ContextoTenant';
import type { ReciboRepositorio, ContratoPersistido } from '../domain/ports/ReciboRepositorio';
import { ReciboNoEncontradoError } from '../domain/errors';

export class ObtenerContrato {
  constructor(private readonly repo: ReciboRepositorio) {}

  async ejecutar(ctx: ContextoTenant, receiptId: string): Promise<ContratoPersistido | null> {
    const recibo = await this.repo.buscar(ctx, receiptId);
    if (!recibo) throw new ReciboNoEncontradoError('Recibo no encontrado');
    return this.repo.buscarContrato(ctx, receiptId);
  }
}
