// Puerto: produce el HTML de un CONTRATO de prestación de servicios a partir de un
// recibo + datos propios del contrato. La implementación vive en infrastructure/ y
// carga los datos legales del salón (razón social / RUC / domicilio).

import type { ReciboPersistido } from './ReciboRepositorio';

/** Datos que el admin ingresa al generar el contrato (no se persisten). */
export interface DatosContrato {
  /** DNI de la clienta (identificación en el contrato). */
  readonly clienteDni?: string | null;
  /** Fecha del servicio/evento 'YYYY-MM-DD'. */
  readonly serviceDate?: string | null;
  /** Hora del servicio 'HH:mm' (24h). */
  readonly serviceTime?: string | null;
  /** Lugar donde se prestará el servicio. */
  readonly location?: string | null;
  /** Fecha límite para cancelar el saldo 'YYYY-MM-DD'. */
  readonly dueDate?: string | null;
  /** Cláusulas adicionales (una por línea). */
  readonly extraTerms?: string | null;
}

export interface ContratoRenderer {
  html(recibo: ReciboPersistido, datos: DatosContrato): Promise<string>;
}
