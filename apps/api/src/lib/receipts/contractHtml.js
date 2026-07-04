// Renderiza un CONTRATO DE PRESTACIÓN DE SERVICIOS a partir de un recibo + datos
// del salón + datos propios del contrato (DNI de la clienta, fecha/lugar del
// servicio, fecha límite del saldo y cláusulas extra). Pensado para clientas que
// piden un documento formal además del recibo. Comparte la paleta de marca con el
// recibo (receiptHtml.js) vía theme.js. Layout preparado para 1–2 páginas A4.
const { escapeHtml: esc } = require('../html');
const T = require('../notifications/theme');

const PINK = T.color.primary;   // #db2777
const GOLD = T.color.gold;      // #d4af37
const INK1 = T.color.inkDark;   // #100815
const INK2 = T.color.inkDeep;   // #2a0f22

function money(n) {
  return 'S/ ' + Number(n || 0).toFixed(2);
}

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

function fmtDateLong(d) {
  let iso;
  if (typeof d === 'string') iso = d.slice(0, 10);
  else if (d instanceof Date) iso = d.toISOString().slice(0, 10);
  else return '';
  const [y, m, day] = iso.split('-').map(Number);
  if (!y || !m || !day) return '';
  return `${day} de ${MESES[m - 1]} de ${y}`;
}

// Para timestamps REALES (p. ej. createdAt = now()): la fecha del calendario en
// America/Lima. Evita el "corrimiento" a +1 día cerca de medianoche (createdAt se
// guarda en UTC; cortarlo directo daría el día equivocado). NO usar para fechas
// date-only de citas (esas se cortan del ISO sin conversión).
function fmtDateLongTs(v) {
  const d = v instanceof Date ? v : new Date(v);
  if (isNaN(d.getTime())) return fmtDateLong(v);
  return fmtDateLong(d.toLocaleDateString('en-CA', { timeZone: 'America/Lima' }));
}

// "HH:mm" (24h) → "1:30 p.m."
function fmt12(hhmm) {
  if (!hhmm || typeof hhmm !== 'string' || !hhmm.includes(':')) return '';
  const [h, m] = hhmm.split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return '';
  const period = h < 12 ? 'a.m.' : 'p.m.';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${period}`;
}

const METHOD_LABEL = {
  culqi: 'Tarjeta (Culqi)',
  yape: 'Yape',
  plin: 'Plin',
  transfer: 'Transferencia',
  cash: 'Efectivo',
};

// Número de contrato derivado del recibo (DMB-… → CON-…) para no depender de una
// nueva secuencia en BD. El contrato queda ligado al recibo que lo respalda.
function contractNumber(receiptNumber) {
  const rn = (receiptNumber || '').trim();
  if (/^(DMB|REC)/i.test(rn)) return rn.replace(/^(DMB|REC)/i, 'CON');
  return rn ? `CON-${rn}` : 'CONTRATO';
}

/**
 * @param {object} args
 * @param {object} args.receipt   Recibo que respalda el contrato (receiptNumber,
 *   customerName/Phone/Email, title, totalPen, paidPen, balancePen, createdAt,
 *   items: [{description, qty, unitPen, amountPen}], payments: [{amountPen, method, paidAt, note}])
 * @param {object} [args.salon]   Setting (salonName, razonSocial, ruc, address, district,
 *   city, phone, whatsapp, logoUrl, cancellationHours)
 * @param {object} [args.contract]  Datos propios del contrato:
 *   { clienteDni, serviceDate, serviceTime, location, dueDate, extraTerms }
 * @param {object} [args.booking]  Detalle de la reserva desde BD (computeBookingDetail):
 *   { centralDate, centralTime, locationLabel, appointments:[{serviceName,date,startTime,isTrial}], trials }
 * @returns {string} HTML completo
 */
function renderContractHtml({ receipt, salon = {}, contract = {}, booking = null }) {
  const salonName = salon.salonName || 'Deyanira Makeup Beauty';
  const proveedor = salon.razonSocial || salonName;
  const salonAddr = [salon.address, salon.district, salon.city || 'Lima'].filter(Boolean).join(', ');
  const salonPhone = salon.whatsapp || salon.phone || '';
  const ruc = salon.ruc || '';
  const logo = typeof salon.logoUrl === 'string' && /^https?:\/\//.test(salon.logoUrl) ? salon.logoUrl : '';
  const cancelHours = Number(salon.cancellationHours || 24);

  const num = contractNumber(receipt.receiptNumber);
  const fechaEmision = fmtDateLongTs(receipt.createdAt || new Date());

  const total = Number(receipt.totalPen || 0);
  const pagado = Number(receipt.paidPen || 0);
  const saldo = Number(receipt.balancePen != null ? receipt.balancePen : total - pagado);
  const items = Array.isArray(receipt.items) ? receipt.items : [];
  const payments = Array.isArray(receipt.payments) ? receipt.payments : [];

  const objeto = receipt.title || (items[0] && items[0].description) || 'servicio de belleza';

  const itemRows = (items.length
    ? items.map((it) => {
        const qty = Number(it.qty || 1);
        return `<tr>
          <td class="desc">${esc(it.description)}${qty > 1 ? ` <span class="sub">— ${qty} × ${money(it.unitPen)}</span>` : ''}</td>
          <td class="amt">${money(it.amountPen)}</td>
        </tr>`;
      }).join('')
    : `<tr><td class="desc">${esc(objeto)}</td><td class="amt">${money(total)}</td></tr>`);

  // Adelantos / abonos ya recibidos (de los pagos del recibo).
  const adelantoRows = payments.length
    ? payments.map((p) => `<tr>
        <td class="desc">${esc(fmtDateLong(p.paidAt))} <span class="sub">· ${esc(METHOD_LABEL[p.method] || p.method || '—')}</span>${p.note ? ` <span class="sub">· ${esc(p.note)}</span>` : ''}</td>
        <td class="amt">${money(p.amountPen)}</td>
      </tr>`).join('')
    : '';

  // Fecha y lugar del servicio (segunda cláusula). Prioridad: lo que ingresó el
  // admin → el día central real de la reserva (BD). Así las fechas SIEMPRE coinciden
  // con la cita.
  const fechaServicioYmd = contract.serviceDate || (booking && booking.centralDate) || '';
  const horaServicioHm = contract.serviceTime || (booking && booking.centralTime) || '';
  const fechaServicio = fechaServicioYmd ? fmtDateLong(fechaServicioYmd) : '';
  const horaServicio = horaServicioHm ? fmt12(horaServicioHm) : '';
  const lugar = (contract.location || (booking && booking.locationLabel) || '').trim();
  let cuandoTexto;
  if (fechaServicio) {
    cuandoTexto = `El servicio se prestará el <strong>${esc(fechaServicio)}</strong>${horaServicio ? ` a las <strong>${esc(horaServicio)}</strong>` : ''}`;
    cuandoTexto += lugar
      ? `, en <strong>${esc(lugar)}</strong>.`
      : `, en el local de EL SALÓN${salonAddr ? ` (${esc(salonAddr)})` : ''} o en la dirección coordinada con LA CLIENTA.`;
  } else {
    cuandoTexto = `La fecha, hora y lugar del servicio serán los acordados entre las partes${lugar ? `, siendo el lugar previsto <strong>${esc(lugar)}</strong>` : ''}. LA CLIENTA declara conocer y aceptar dichas condiciones.`;
  }

  // Cronograma de servicios con sus fechas reales (día central + prueba anticipada).
  const appts = booking && Array.isArray(booking.appointments) ? booking.appointments : [];
  const cronogramaHtml = appts.length
    ? `<table class="items sched">
        <thead><tr><th>Servicio</th><th>Fecha</th><th class="r">Hora</th></tr></thead>
        <tbody>${appts.map((a) => `<tr>
          <td class="desc">${esc(a.serviceName)}${a.isTrial ? ' <span class="sub">— prueba de maquillaje (fecha anticipada)</span>' : ''}</td>
          <td class="desc">${esc(fmtDateLong(a.date))}</td>
          <td class="amt">${esc(fmt12(a.startTime))}</td>
        </tr>`).join('')}</tbody>
      </table>`
    : '';
  const hasTrial = appts.some((a) => a.isTrial);

  // Fecha límite del saldo (tercera cláusula). Por defecto, el día central.
  const dueYmd = contract.dueDate || (booking && booking.centralDate) || '';
  const dueDate = dueYmd ? fmtDateLong(dueYmd) : '';
  const saldoTexto = saldo > 0
    ? `Queda un saldo pendiente de <strong>${money(saldo)}</strong>, que LA CLIENTA se compromete a cancelar ${dueDate ? `a más tardar el <strong>${esc(dueDate)}</strong>` : 'antes del inicio de la prestación del servicio'}.`
    : `El precio del servicio se encuentra <strong>cancelado en su totalidad</strong>.`;

  // Cláusulas de condiciones (cuarta). Base + cláusulas extra ingresadas por el admin.
  const clausulasBase = [
    'El adelanto entregado por LA CLIENTA garantiza la reserva de la fecha y hora acordadas y se aplica al precio total del servicio.',
    'En caso de cancelación por parte de LA CLIENTA, el adelanto no es reembolsable, salvo acuerdo distinto entre las partes.',
    `Cualquier reprogramación deberá solicitarse con una anticipación mínima de ${cancelHours} horas y estará sujeta a la disponibilidad de EL SALÓN.`,
    'EL SALÓN se compromete a brindar el servicio contratado con personal calificado y productos de calidad, respetando lo acordado con LA CLIENTA.',
  ];
  const extra = (contract.extraTerms || '')
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  const clausulas = clausulasBase.concat(extra);
  const clausulasHtml = clausulas.map((c) => `<li>${esc(c)}</li>`).join('');

  const headerBrand = logo
    ? `<img src="${esc(logo)}" alt="${esc(salonName)}" class="logo" />`
    : `<div class="brandtext">DEYANIRA<span>MAKEUP BEAUTY</span></div>`;

  // Cabecera del proveedor para el intro (razón social + RUC).
  const proveedorLinea = [
    esc(proveedor),
    ruc ? `con RUC N.º ${esc(ruc)}` : '',
    salonAddr ? `con domicilio en ${esc(salonAddr)}` : '',
  ].filter(Boolean).join(', ');

  const clientaLinea = [
    `<strong>${esc(receipt.customerName || 'LA CLIENTA')}</strong>`,
    contract.clienteDni ? `identificada con DNI N.º ${esc(contract.clienteDni)}` : '',
    receipt.customerPhone ? `teléfono ${esc(receipt.customerPhone)}` : '',
  ].filter(Boolean).join(', ');

  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>Contrato ${esc(num)}</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  @page { size: A4; margin: 16mm 15mm 18mm; }
  html, body { background: #fff; }
  body { font-family: "Segoe UI", Roboto, Helvetica, Arial, sans-serif; color: #1a1a1a; font-size: 12px; line-height: 1.6; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .band { background: ${INK1}; background: linear-gradient(120deg, ${INK1} 0%, ${INK2} 100%); color: #fff; padding: 20px 24px; display: flex; justify-content: space-between; align-items: center; gap: 18px; border-radius: 10px; border-bottom: 3px solid ${GOLD}; }
  .logo { max-height: 48px; max-width: 190px; object-fit: contain; }
  .brandtext { font-family: Georgia, serif; font-size: 24px; font-weight: bold; letter-spacing: 4px; color: ${GOLD}; line-height: 1; }
  .brandtext span { display: block; font-family: Arial, sans-serif; font-size: 8px; letter-spacing: 5px; color: rgba(212,175,55,0.55); margin-top: 4px; }
  .band .meta { text-align: right; }
  .band .meta .tag { font-size: 10px; letter-spacing: 2px; text-transform: uppercase; color: rgba(255,255,255,0.55); }
  .band .meta .num { font-size: 15px; font-weight: 700; color: ${GOLD}; margin-top: 2px; }
  .band .meta .date { font-size: 11px; color: rgba(255,255,255,0.7); margin-top: 4px; }
  h1.title { text-align: center; font-family: Georgia, serif; font-size: 17px; letter-spacing: 1px; color: ${INK1}; margin: 22px 0 4px; }
  h1.title small { display: block; font-family: Arial, sans-serif; font-size: 10px; letter-spacing: 2px; text-transform: uppercase; color: #b8962e; font-weight: 700; margin-top: 4px; }
  .intro { margin: 16px 0 6px; text-align: justify; }
  .clause { margin-top: 16px; page-break-inside: avoid; }
  .clause h2 { font-size: 11px; letter-spacing: 0.6px; text-transform: uppercase; color: ${PINK}; border-bottom: 1px solid #eee; padding-bottom: 5px; margin-bottom: 8px; }
  .clause p { text-align: justify; margin-bottom: 6px; }
  table.items { width: 100%; border-collapse: collapse; margin: 6px 0 4px; }
  table.items th { text-align: left; font-size: 10px; letter-spacing: 0.5px; text-transform: uppercase; color: #888; padding: 7px 10px; border-bottom: 2px solid #eee; }
  table.items th.r, td.amt { text-align: right; white-space: nowrap; }
  td.desc { padding: 8px 10px; border-bottom: 1px solid #f2f2f2; }
  td.desc .sub { font-size: 10px; color: #888; }
  td.amt { padding: 8px 10px; border-bottom: 1px solid #f2f2f2; }
  .totals { margin: 10px 0 0 auto; width: 280px; }
  .totals .line { display: flex; justify-content: space-between; padding: 6px 4px; }
  .totals .grand { font-weight: 700; border-top: 1px solid #eee; }
  .totals .paid { color: #16a34a; font-weight: 700; }
  .totals .balance { display: flex; justify-content: space-between; background: #fff7ed; border: 1px solid #fed7aa; border-radius: 8px; padding: 9px 12px; margin-top: 6px; font-weight: 700; color: #9a3412; }
  .totals .balance.zero { background: #ecfdf5; border-color: #a7f3d0; color: #047857; }
  ul.terms { margin: 4px 0 0 18px; }
  ul.terms li { margin-bottom: 6px; text-align: justify; }
  .signs { margin-top: 46px; display: flex; gap: 40px; page-break-inside: avoid; }
  .signs .sig { flex: 1; text-align: center; }
  .signs .sig .rule { border-top: 1px solid #333; margin-bottom: 6px; }
  .signs .sig .who { font-weight: 700; font-size: 11px; }
  .signs .sig .sub { font-size: 10px; color: #777; }
  .foot { margin-top: 30px; border-top: 1px dashed #ddd; padding-top: 12px; text-align: center; font-size: 10px; color: #999; }
  .foot b { color: #b8962e; }
</style>
</head>
<body>
  <div class="band">
    <div>${headerBrand}</div>
    <div class="meta">
      <div class="tag">Contrato de servicio</div>
      <div class="num">${esc(num)}</div>
      <div class="date">${esc(fechaEmision)}</div>
    </div>
  </div>

  <h1 class="title">Contrato de prestación de servicios<small>${esc(salonName)}</small></h1>

  <p class="intro">
    Conste por el presente documento el contrato de prestación de servicios de belleza y maquillaje que celebran,
    de una parte, ${proveedorLinea || esc(salonName)}, a quien en adelante se denominará <strong>EL SALÓN</strong>;
    y de la otra parte, ${clientaLinea}, a quien en adelante se denominará <strong>LA CLIENTA</strong>;
    en los términos y condiciones siguientes:
  </p>

  <div class="clause">
    <h2>Primera — Objeto del contrato</h2>
    <p>EL SALÓN prestará a LA CLIENTA el servicio de <strong>${esc(objeto)}</strong>, conforme al siguiente detalle:</p>
    <table class="items">
      <thead><tr><th>Detalle del servicio</th><th class="r">Importe</th></tr></thead>
      <tbody>${itemRows}</tbody>
    </table>
  </div>

  <div class="clause">
    <h2>Segunda — Fecha, hora y lugar</h2>
    <p>${cuandoTexto}</p>
    ${hasTrial ? `<p>El servicio incluye una <strong>prueba de maquillaje</strong> que se realizará en fecha anticipada, según el siguiente cronograma:</p>` : (cronogramaHtml ? `<p>Cronograma del servicio:</p>` : '')}
    ${cronogramaHtml}
  </div>

  <div class="clause">
    <h2>Tercera — Precio y forma de pago</h2>
    <p>El precio total del servicio asciende a <strong>${money(total)}</strong>.</p>
    ${adelantoRows ? `<p>LA CLIENTA ha entregado a cuenta del precio los siguientes montos:</p>
    <table class="items">
      <thead><tr><th>Adelanto — fecha y medio de pago</th><th class="r">Monto</th></tr></thead>
      <tbody>${adelantoRows}</tbody>
    </table>` : ''}
    <div class="totals">
      <div class="line grand"><span>Precio total</span><span>${money(total)}</span></div>
      <div class="line paid"><span>Adelanto pagado</span><span>${money(pagado)}</span></div>
      <div class="balance ${saldo > 0 ? '' : 'zero'}"><span>${saldo > 0 ? 'Saldo pendiente' : 'Cancelado'}</span><span>${money(Math.max(0, saldo))}</span></div>
    </div>
    <p style="clear:both;">${saldoTexto}</p>
  </div>

  <div class="clause">
    <h2>Cuarta — Condiciones</h2>
    <ul class="terms">${clausulasHtml}</ul>
  </div>

  <div class="clause">
    <p style="margin-top:14px;">
      En señal de conformidad, las partes suscriben el presente contrato${fechaEmision ? ` el ${esc(fechaEmision)}` : ''}.
    </p>
    <div class="signs">
      <div class="sig">
        <div class="rule"></div>
        <div class="who">EL SALÓN</div>
        <div class="sub">${esc(proveedor)}${ruc ? ` · RUC ${esc(ruc)}` : ''}</div>
      </div>
      <div class="sig">
        <div class="rule"></div>
        <div class="who">LA CLIENTA</div>
        <div class="sub">${esc(receipt.customerName || '')}${contract.clienteDni ? ` · DNI ${esc(contract.clienteDni)}` : ''}</div>
      </div>
    </div>
  </div>

  <div class="foot">
    Documento emitido por <b>${esc(salonName)}</b>${salonPhone ? ` · ${esc(salonPhone)}` : ''} · Respaldado por el recibo N.º ${esc(receipt.receiptNumber || '—')}
  </div>
</body>
</html>`;
}

module.exports = { renderContractHtml, contractNumber };
