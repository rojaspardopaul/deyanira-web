// Caso de uso: generar el PDF del CONTRATO de un recibo (HTML → Puppeteer). Los
// datos propios del contrato (DNI, fecha/lugar del servicio, cláusulas) los ingresa
// el admin y NO se persisten: se pasan por solicitud.

import type { ContextoTenant } from '../../../shared/context/ContextoTenant';
import type { ReciboRepositorio, ReciboPersistido } from '../domain/ports/ReciboRepositorio';
import type { ContratoRenderer, DatosContrato } from '../domain/ports/ContratoRenderer';
import type { GeneradorPDF } from '../domain/ports/GeneradorPDF';
import { ReciboNoEncontradoError } from '../domain/errors';
import { numeroContrato } from '../domain/numeroContrato';

export class GenerarPDFContrato {
  constructor(
    private readonly repo: ReciboRepositorio,
    private readonly renderer: ContratoRenderer,
    private readonly pdf: GeneradorPDF,
  ) {}

  async ejecutar(ctx: ContextoTenant, id: string, datos: DatosContrato): Promise<{ recibo: ReciboPersistido; pdf: Buffer }> {
    const recibo = await this.repo.buscar(ctx, id);
    if (!recibo) throw new ReciboNoEncontradoError('Recibo no encontrado');
    // Al generar el PDF también se guarda (upsert) el registro del contrato.
    await this.repo.guardarContrato(ctx, id, numeroContrato(recibo.receiptNumber), datos);
    const html = await this.renderer.html(recibo, datos);
    const pdf = await this.pdf.render(html);
    return { recibo, pdf };
  }
}
