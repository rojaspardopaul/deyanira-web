// Ajuste de stock al cambiar el ESTADO de un pedido (panel admin).
// La creación del pedido descuenta stock en su transacción (módulo orders); este
// helper mantiene la simetría en los cambios de estado:
//   → a 'cancelled'   : repone el stock de cada item.
//   ← de 'cancelled'  : vuelve a descontarlo (reactivación) con guard atómico
//                       stock >= qty; si ya no alcanza, falla con 409 y la
//                       transacción revierte (el pedido sigue cancelado).
// Cualquier otra transición (pending→processing, etc.) no toca stock.

const { Conflict } = require('./errors');

/**
 * @param tx            Cliente Prisma transaccional.
 * @param pedidoPrevio  Pedido ANTES del cambio, con `items` incluidos.
 * @param nuevoEstado   Estado destino (undefined = no cambia el estado).
 */
async function ajustarStockPorCambioEstado(tx, pedidoPrevio, nuevoEstado) {
  if (!nuevoEstado || nuevoEstado === pedidoPrevio.status) return;
  const eraCancelado = pedidoPrevio.status === 'cancelled';
  const seraCancelado = nuevoEstado === 'cancelled';
  if (eraCancelado === seraCancelado) return; // transición que no cruza 'cancelled'

  for (const it of pedidoPrevio.items || []) {
    if (!it.productId) continue; // snapshot de producto eliminado: nada que ajustar
    if (seraCancelado) {
      await tx.product.update({
        where: { id: it.productId },
        data: { stock: { increment: it.qty } },
      });
    } else {
      const r = await tx.product.updateMany({
        where: { id: it.productId, stock: { gte: it.qty } },
        data: { stock: { decrement: it.qty } },
      });
      if (r.count === 0) {
        throw Conflict(`No hay stock suficiente de "${it.name}" para reactivar el pedido`);
      }
    }
  }
}

module.exports = { ajustarStockPorCambioEstado };
