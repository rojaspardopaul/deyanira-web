// Caso de uso: enviar el CONTRATO al cliente por correo con el PDF adjunto (acción
// manual del admin). Requiere que el recibo tenga correo del cliente.

import type { ContextoTenant } from '../../../shared/context/ContextoTenant';
import type { ReciboRepositorio } from '../domain/ports/ReciboRepositorio';
import type { ContratoRenderer, DatosContrato } from '../domain/ports/ContratoRenderer';
import type { GeneradorPDF } from '../domain/ports/GeneradorPDF';
import type { NotificadorRecibos } from '../domain/ports/NotificadorRecibos';
import { ReciboNoEncontradoError, ReciboSinCorreoError } from '../domain/errors';
import { numeroContrato } from '../domain/numeroContrato';

export class EnviarContratoPorCorreo {
  constructor(
    private readonly repo: ReciboRepositorio,
    private readonly renderer: ContratoRenderer,
    private readonly pdf: GeneradorPDF,
    private readonly notificador: NotificadorRecibos,
  ) {}

  async ejecutar(ctx: ContextoTenant, id: string, datos: DatosContrato): Promise<{ sent: true; email: string }> {
    const recibo = await this.repo.buscar(ctx, id);
    if (!recibo) throw new ReciboNoEncontradoError('Recibo no encontrado');
    const email = recibo.customerEmail?.trim();
    if (!email) throw new ReciboSinCorreoError('El recibo no tiene correo del cliente');

    // Persistir el contrato (upsert) y marcar el envío antes de mandar el correo.
    await this.repo.guardarContrato(ctx, id, numeroContrato(recibo.receiptNumber), datos);
    await this.repo.marcarContratoEnviado(ctx, id);

    const html = await this.renderer.html(recibo, datos);
    const pdf = await this.pdf.render(html);
    await this.notificador.enviarContrato(recibo, pdf, { email, nombre: recibo.customerName || 'Cliente' });
    return { sent: true, email };
  }
}
