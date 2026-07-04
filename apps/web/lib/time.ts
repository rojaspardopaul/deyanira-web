// Formato de hora 12h (a.m./p.m.) para TODA la app pública/cliente.
// El admin/calendario tiene su propia copia en components/calendar/utils/time.ts.

/** "HH:MM" (24h) → "1:30 p.m." */
export function fmtTime12(hhmm?: string | null): string {
  if (!hhmm || typeof hhmm !== 'string' || !hhmm.includes(':')) return hhmm || '';
  const [h, m] = hhmm.split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return hhmm;
  const period = h < 12 ? 'a.m.' : 'p.m.';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${period}`;
}

/** "HH:MM"–"HH:MM" → "1:30 – 2:15 p.m." */
export function fmtRange12(start?: string | null, end?: string | null): string {
  if (!end) return fmtTime12(start);
  return `${fmtTime12(start)} – ${fmtTime12(end)}`;
}

/**
 * Formatea una fecha date-only del backend SIN corrimiento de zona horaria.
 * apt.date llega como "2026-09-26T00:00:00.000Z" (@db.Date = medianoche UTC):
 * `new Date(iso)` + America/Lima (UTC−5) retrocede al día anterior. Regla del
 * proyecto: tomar solo el YYYY-MM-DD y parsear con padding 'T12:00:00'.
 */
export function fmtDateOnly(iso?: string | null, opts?: Intl.DateTimeFormatOptions): string {
  if (!iso || typeof iso !== 'string') return '';
  const ymd = iso.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return iso;
  return new Date(ymd + 'T12:00:00').toLocaleDateString('es-PE', opts ?? {
    weekday: 'short', day: 'numeric', month: 'short', year: 'numeric',
  });
}

/** Solo el YYYY-MM-DD de una fecha del backend (para comparar sin zona horaria). */
export function dateOnlyYMD(iso?: string | null): string {
  return typeof iso === 'string' ? iso.slice(0, 10) : '';
}
