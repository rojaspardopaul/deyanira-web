// Caso de uso: guardar (upsert) el registro del CONTRATO de un recibo. A diferencia
// de antes, los datos del contrato (DNI, fecha/lugar, cláusulas) SÍ se persisten para
// reimprimir/editar sin reescribir. El número CON-… se deriva del recibo.

import type { ContextoTenant } from '../../../shared/context/ContextoTenant';
import type { ReciboRepositorio, ContratoPersistido, DatosContratoPersistir } from '../domain/ports/ReciboRepositorio';
import { ReciboNoEncontradoError } from '../domain/errors';
import { numeroContrato } from '../domain/numeroContrato';

export class GuardarContrato {
  constructor(private readonly repo: ReciboRepositorio) {}

  async ejecutar(ctx: ContextoTenant, receiptId: string, datos: DatosContratoPersistir): Promise<ContratoPersistido> {
    const recibo = await this.repo.buscar(ctx, receiptId);
    if (!recibo) throw new ReciboNoEncontradoError('Recibo no encontrado');
    return this.repo.guardarContrato(ctx, receiptId, numeroContrato(recibo.receiptNumber), datos);
  }
}
