// Limpieza de datos TRANSACCIONALES (citas, adelantos, pedidos, recibos y sus
// pagos) + los movimientos del Centro Financiero generados por ellos. Pensado para
// dejar la base "en cero" de operación conservando el catálogo y la configuración.
//
// ⚠️  DESTRUCTIVO E IRREVERSIBLE. Corre contra la DATABASE_URL del .env (producción).
//
// Uso:
//   tsx apps/api/scripts/clean-transactional-data.js            → DRY-RUN (solo cuenta)
//   tsx apps/api/scripts/clean-transactional-data.js --yes      → BORRA (en transacción)
//   ... --keep-finanzas   → NO toca financial_movements (deja el libro mayor intacto)
//
// SE BORRA:
//   · appointments (citas)
//   · booking_payments (adelantos)
//   · orders (+ order_items por cascada) (pedidos)
//   · receipts (+ receipt_items, receipt_payments por cascada) (recibos y sus pagos)
//   · financial_movements con source ∈ {appointment, booking_payment, order}
//       (+ financial_vouchers por cascada)  ← salvo --keep-finanzas
//
// SE CONSERVA (no se toca):
//   · customers, services, packages, staff, settings, galería, blog…
//   · expenses / other_income y sus financial_movements (contabilidad manual)
//   · audit_logs

const prisma = require('../src/lib/prisma');

const APPLY = process.argv.includes('--yes');
const KEEP_FINANZAS = process.argv.includes('--keep-finanzas');
const SRC_TRANSACCIONALES = ['appointment', 'booking_payment', 'order'];

async function contar() {
  const [appointments, bookingPayments, orders, orderItems, receipts, receiptItems, receiptPayments, movFinancieros] =
    await Promise.all([
      prisma.appointment.count(),
      prisma.bookingPayment.count(),
      prisma.order.count(),
      prisma.orderItem.count(),
      prisma.receipt.count(),
      prisma.receiptItem.count(),
      prisma.receiptPayment.count(),
      prisma.financialMovement.count({ where: { source: { in: SRC_TRANSACCIONALES } } }),
    ]);
  return { appointments, bookingPayments, orders, orderItems, receipts, receiptItems, receiptPayments, movFinancieros };
}

function imprimir(titulo, c) {
  console.log(`\n${titulo}`);
  console.log(`  citas (appointments) ............ ${c.appointments}`);
  console.log(`  adelantos (booking_payments) .... ${c.bookingPayments}`);
  console.log(`  pedidos (orders) ................ ${c.orders}  (+ ${c.orderItems} order_items)`);
  console.log(`  recibos (receipts) .............. ${c.receipts}  (+ ${c.receiptItems} items, ${c.receiptPayments} pagos)`);
  console.log(`  mov. financieros (cita/adel/ped)  ${c.movFinancieros}${KEEP_FINANZAS ? '  (se CONSERVAN: --keep-finanzas)' : ''}`);
}

async function main() {
  const url = process.env.DATABASE_URL || '';
  const host = (url.match(/@([^/:]+)/) || [])[1] || '(desconocido)';
  console.log(`Base de datos: host=${host}`);
  console.log(`Modo: ${APPLY ? '🔴 BORRADO REAL (--yes)' : '🟢 DRY-RUN (solo conteo, no borra nada)'}`);

  const antes = await contar();
  imprimir('Registros actuales:', antes);

  if (!APPLY) {
    console.log('\nDry-run: no se borró nada. Para ejecutar el borrado agrega --yes');
    return;
  }

  console.log('\nBorrando en transacción…');
  const res = await prisma.$transaction(async (tx) => {
    // El orden es indiferente (no hay FKs duras entre estas tablas; los hijos van
    // por cascada). Se listan de "más dependiente" a "menos" por claridad.
    const rp = await tx.receiptPayment.deleteMany({});          // por si acaso (cascada ya lo hace)
    const ri = await tx.receiptItem.deleteMany({});
    const rc = await tx.receipt.deleteMany({});
    const oi = await tx.orderItem.deleteMany({});
    const or = await tx.order.deleteMany({});
    const bp = await tx.bookingPayment.deleteMany({});
    const ap = await tx.appointment.deleteMany({});
    let fm = { count: 0 };
    if (!KEEP_FINANZAS) {
      fm = await tx.financialMovement.deleteMany({ where: { source: { in: SRC_TRANSACCIONALES } } });
    }
    return { rp: rp.count, ri: ri.count, rc: rc.count, oi: oi.count, or: or.count, bp: bp.count, ap: ap.count, fm: fm.count };
  });

  console.log('\nBorrados:');
  console.log(`  receipt_payments .... ${res.rp}`);
  console.log(`  receipt_items ....... ${res.ri}`);
  console.log(`  receipts ............ ${res.rc}`);
  console.log(`  order_items ......... ${res.oi}`);
  console.log(`  orders .............. ${res.or}`);
  console.log(`  booking_payments .... ${res.bp}`);
  console.log(`  appointments ........ ${res.ap}`);
  console.log(`  financial_movements . ${res.fm}`);

  const despues = await contar();
  imprimir('Registros restantes:', despues);
  console.log('\n✅ Limpieza completada.');
}

main()
  .catch((e) => { console.error('❌ Error:', e); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
