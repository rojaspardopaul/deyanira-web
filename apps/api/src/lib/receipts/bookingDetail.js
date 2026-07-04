// Detalle de una reserva (grupo de citas) leído SIEMPRE de la BD, para que el
// recibo, el contrato y el diálogo del admin muestren las MISMAS fechas reales.
//
// Conceptos:
//  - "Día central": el día del evento. Es la fecha MÁS TARDÍA del grupo (la prueba
//    de maquillaje, si existe, se agenda días ANTES → queda como fecha anterior).
//  - "Prueba / pre-evento": toda cita cuya fecha sea anterior al día central. Se
//    marca isTrial=true y se muestra por separado (tiene otra fecha).
//  - Lugar: se toma de la cita del día central. Si es a domicilio → dirección de la
//    cita; si no, el local del salón (de Settings).
//
// Todas las fechas se devuelven como 'YYYY-MM-DD' y las horas como 'HH:mm' (24h),
// mismo contrato de formato que el resto de la app. Las fechas de cita son @db.Date
// (UTC midnight): se cortan del ISO SIN conversión de zona (ver CLAUDE.md).

/* eslint-disable @typescript-eslint/no-var-requires */

function ymd(d) {
  if (d instanceof Date) return d.toISOString().slice(0, 10);
  return typeof d === 'string' ? d.slice(0, 10) : '';
}

/**
 * @param {import('@prisma/client').PrismaClient} prisma
 * @param {string|null|undefined} bookingGroupId
 * @returns {Promise<null | {
 *   bookingGroupId: string,
 *   isPackage: boolean,
 *   packageName: string|null,
 *   eventTypeName: string|null,
 *   centralDate: string|null,
 *   centralTime: string|null,
 *   atHome: boolean,
 *   locationLabel: string,
 *   appointments: Array<{serviceName:string,date:string,startTime:string,endTime:string,atHome:boolean,address:string|null,district:string|null,isTrial:boolean}>,
 *   trials: Array<{serviceName:string,date:string,startTime:string}>,
 * }>}
 */
async function computeBookingDetail(prisma, bookingGroupId) {
  if (!bookingGroupId) return null;

  const appts = await prisma.appointment.findMany({
    where: { bookingGroupId },
    include: {
      service: { select: { name: true } },
      package: { select: { name: true, eventType: { select: { name: true } }, trialAddonServiceId: true } },
    },
    // lineOrder como desempate: dos servicios del mismo grupo pueden compartir hora
    // de inicio; preserva el orden en que el admin escribió los servicios.
    orderBy: [{ date: 'asc' }, { startTime: 'asc' }, { lineOrder: 'asc' }],
  });
  if (appts.length === 0) return null;

  const pkg = appts.find((a) => a.package)?.package || null;
  const trialServiceId = pkg?.trialAddonServiceId || null;

  // Día central = fecha más tardía del grupo.
  const centralDate = appts.reduce((max, a) => {
    const d = ymd(a.date);
    return !max || d > max ? d : max;
  }, '');

  // Cita marcada como prueba: por fecha anterior al central O por ser el servicio
  // de prueba configurado en el paquete.
  const esPrueba = (a) => ymd(a.date) < centralDate || (trialServiceId && a.serviceId === trialServiceId);

  const appointments = appts.map((a) => ({
    serviceName: a.service?.name || 'Servicio',
    date: ymd(a.date),
    startTime: a.startTime,
    endTime: a.endTime,
    atHome: !!a.atHome,
    address: a.atHomeAddress || null,
    district: a.atHomeDistrict || null,
    isTrial: !!esPrueba(a),
  }));

  const centrales = appointments.filter((a) => !a.isTrial);
  const centralTime = centrales.reduce((min, a) => (!min || a.startTime < min ? a.startTime : min), '') || null;

  // Lugar del día central.
  const centralAtHome = centrales.find((a) => a.atHome) || null;
  let locationLabel;
  let atHome = false;
  if (centralAtHome) {
    atHome = true;
    locationLabel = [centralAtHome.address, centralAtHome.district].filter(Boolean).join(', ') || 'A domicilio';
  } else {
    const salon = await prisma.setting
      .findFirst({ select: { salonName: true, address: true, district: true, city: true } })
      .catch(() => null);
    const salonAddr = salon ? [salon.address, salon.district, salon.city || 'Lima'].filter(Boolean).join(', ') : '';
    locationLabel = salonAddr ? `Local del salón — ${salonAddr}` : 'Local del salón';
  }

  const trials = appointments.filter((a) => a.isTrial).map((a) => ({ serviceName: a.serviceName, date: a.date, startTime: a.startTime }));

  return {
    bookingGroupId,
    isPackage: !!pkg,
    packageName: pkg?.name || null,
    eventTypeName: pkg?.eventType?.name || null,
    centralDate: centralDate || null,
    centralTime,
    atHome,
    locationLabel,
    appointments,
    trials,
  };
}

module.exports = { computeBookingDetail };
