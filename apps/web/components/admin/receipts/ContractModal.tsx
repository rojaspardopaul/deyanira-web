'use client';

import { useEffect, useState } from 'react';
import { X, Download, Mail, Loader2, FileText, CalendarClock, Sparkles, Save, Check } from 'lucide-react';
import DateTimePicker from '@/components/ui/datetime';
import { adminApi } from '@/lib/api';
import { confirmAction } from '@/lib/confirm';
import type { Receipt, ContractData, BookingDetail, SavedContract } from '@/features/receipts/api/receipts.api';
import { money, fmtDate } from './labels';

// "HH:mm" (24h) → "1:30 p.m." para el cronograma.
function fmt12(hhmm: string | null): string {
  if (!hhmm || !hhmm.includes(':')) return '';
  const [h, m] = hhmm.split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return '';
  const period = h < 12 ? 'a.m.' : 'p.m.';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${period}`;
}

// Genera un CONTRATO de servicio a partir de un recibo. Los datos aquí ingresados
// (DNI, fecha/lugar del servicio, saldo, cláusulas) NO se persisten: solo alimentan
// el PDF que se descarga o envía por correo. Pensado para clientas que piden un
// documento formal además del recibo.
export default function ContractModal({
  receipt,
  onClose,
}: {
  receipt: Receipt;
  onClose: () => void;
}) {
  const [dni, setDni] = useState('');
  const [serviceDate, setServiceDate] = useState<string | null>(null);
  const [serviceTime, setServiceTime] = useState<string | null>(null);
  const [location, setLocation] = useState('');
  const [dueDate, setDueDate] = useState<string | null>(null);
  const [extraTerms, setExtraTerms] = useState('');
  const [busy, setBusy] = useState<'' | 'pdf' | 'email' | 'save'>('');
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [booking, setBooking] = useState<BookingDetail | null>(null);
  const [loadingBooking, setLoadingBooking] = useState(true);
  // Contrato ya guardado (persistido). Se prellenan sus datos y se muestra su estado.
  const [saved, setSaved] = useState<SavedContract | null>(null);

  // Cargar el contrato guardado (si existe) para prellenar. Los valores guardados
  // tienen prioridad; los vacíos se completan con el cronograma de la reserva (abajo).
  useEffect(() => {
    let cancelled = false;
    adminApi().receipts.getContract(receipt.id)
      .then((c) => {
        if (cancelled || !c) return;
        setSaved(c);
        if (c.clienteDni) setDni(c.clienteDni);
        if (c.serviceDate) setServiceDate(c.serviceDate);
        if (c.serviceTime) setServiceTime(c.serviceTime);
        if (c.location) setLocation(c.location);
        if (c.dueDate) setDueDate(c.dueDate);
        if (c.extraTerms) setExtraTerms(c.extraTerms);
      })
      .catch(() => { /* sin contrato guardado aún */ });
    return () => { cancelled = true; };
  }, [receipt.id]);

  // Autocompletar desde la reserva vinculada: día central, hora, lugar y fecha
  // límite del saldo salen de las CITAS reales (BD), no se inventan.
  useEffect(() => {
    let cancelled = false;
    setLoadingBooking(true);
    adminApi().receipts.bookingDetail(receipt.id)
      .then((b) => {
        if (cancelled || !b) return;
        setBooking(b);
        if (b.centralDate) setServiceDate((v) => v ?? b.centralDate);
        if (b.centralTime) setServiceTime((v) => v ?? b.centralTime);
        if (b.locationLabel) setLocation((v) => v || b.locationLabel);
        if (b.centralDate && receipt.balancePen > 0) setDueDate((v) => v ?? b.centralDate);
      })
      .catch(() => { /* sin reserva vinculada → campos manuales */ })
      .finally(() => { if (!cancelled) setLoadingBooking(false); });
    return () => { cancelled = true; };
  }, [receipt.id, receipt.balancePen]);

  const inputCls = 'w-full rounded-xl border border-gray-200 px-3 py-2 text-sm focus:border-pink-400 focus:outline-none focus:ring-2 focus:ring-pink-100';

  function payload(): ContractData {
    return {
      clienteDni: dni.trim() || null,
      serviceDate: serviceDate || null,
      serviceTime: serviceTime || null,
      location: location.trim() || null,
      dueDate: dueDate || null,
      extraTerms: extraTerms.trim() || null,
    };
  }

  async function downloadPdf() {
    setBusy('pdf'); setMsg(null);
    try {
      const blob = await adminApi().receipts.contractPdfBlob(receipt.id, payload());
      const url = URL.createObjectURL(blob);
      window.open(url, '_blank', 'noopener');
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      refreshSaved(); // generar el PDF también persiste el contrato
    } catch (e) {
      setMsg({ kind: 'err', text: e instanceof Error ? e.message : 'No se pudo generar el contrato' });
    } finally { setBusy(''); }
  }

  function refreshSaved() {
    adminApi().receipts.getContract(receipt.id).then((c) => { if (c) setSaved(c); }).catch(() => {});
  }

  async function save() {
    setBusy('save'); setMsg(null);
    try {
      const c = await adminApi().receipts.saveContract(receipt.id, payload());
      setSaved(c);
      setMsg({ kind: 'ok', text: 'Contrato guardado' });
    } catch (e) {
      setMsg({ kind: 'err', text: e instanceof Error ? e.message : 'No se pudo guardar el contrato' });
    } finally { setBusy(''); }
  }

  async function sendEmail() {
    if (!receipt.customerEmail) return;
    if (!(await confirmAction({
      title: '¿Enviar el contrato por correo?',
      message: `Se enviará el contrato del recibo ${receipt.receiptNumber} a ${receipt.customerEmail} con el PDF adjunto.`,
    }))) return;
    setBusy('email'); setMsg(null);
    try {
      await adminApi().receipts.sendContractEmail(receipt.id, payload());
      setMsg({ kind: 'ok', text: `Contrato enviado a ${receipt.customerEmail}` });
      refreshSaved();
    } catch (e) {
      setMsg({ kind: 'err', text: e instanceof Error ? e.message : 'No se pudo enviar el correo' });
    } finally { setBusy(''); }
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4" onClick={onClose}>
      <div className="w-full sm:max-w-lg max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div className="sticky top-0 z-10 flex items-start justify-between border-b border-gray-100 bg-white px-5 py-4 rounded-t-3xl">
          <div>
            <h2 className="font-display font-bold text-lg text-gray-900 flex items-center gap-2">
              <FileText className="w-5 h-5 text-pink-500" /> Contrato de servicio
            </h2>
            <p className="text-sm text-gray-500 mt-0.5">{receipt.customerName} · {receipt.receiptNumber}</p>
            {saved && (
              <p className="text-[11px] mt-1 inline-flex items-center gap-1 font-semibold text-green-700 bg-green-50 rounded-full px-2 py-0.5">
                <Check className="w-3 h-3" /> {saved.contractNumber} · guardado
                {saved.lastSentAt ? ` · enviado ${fmtDate(saved.lastSentAt)}` : ''}
              </p>
            )}
          </div>
          <button onClick={onClose} className="p-1.5 text-gray-400 hover:bg-gray-100 rounded-lg"><X className="w-5 h-5" /></button>
        </div>

        <div className="px-5 py-4 space-y-4">
          <p className="text-xs text-gray-500 bg-gray-50 rounded-lg px-3 py-2">
            Estos datos completan el contrato (servicio, montos y adelantos se toman del recibo). Todos son opcionales.
          </p>

          {/* Resumen tomado del recibo */}
          <div className="rounded-xl bg-gray-50 px-4 py-3 space-y-1.5">
            <div className="flex justify-between text-sm"><span className="text-gray-500">Servicio</span><span className="font-medium text-gray-800 text-right">{receipt.title || `${receipt.items.length} concepto${receipt.items.length !== 1 ? 's' : ''}`}</span></div>
            <div className="flex justify-between text-sm"><span className="text-gray-500">Precio total</span><span className="font-semibold text-gray-900">{money(receipt.totalPen)}</span></div>
            <div className="flex justify-between text-sm"><span className="text-gray-500">Adelanto pagado</span><span className="font-semibold text-green-600">{money(receipt.paidPen)}</span></div>
            <div className="flex justify-between text-sm border-t border-gray-200 pt-1.5"><span className="font-semibold text-gray-700">Saldo</span><span className={`font-bold ${receipt.balancePen > 0 ? 'text-amber-600' : 'text-green-600'}`}>{money(receipt.balancePen)}</span></div>
          </div>

          {/* Cronograma real de la reserva (día central + prueba), leído de la BD */}
          {loadingBooking ? (
            <div className="flex items-center gap-2 text-sm text-gray-400"><Loader2 className="w-4 h-4 animate-spin" /> Cargando datos de la reserva…</div>
          ) : booking && booking.appointments.length > 0 ? (
            <div className="rounded-xl border border-pink-100 bg-pink-50/40 p-3">
              <p className="text-[11px] font-bold uppercase tracking-wide text-pink-700 mb-2 flex items-center gap-1.5">
                <CalendarClock className="w-3.5 h-3.5" /> Cronograma de la reserva{booking.packageName ? ` · ${booking.eventTypeName ? `${booking.eventTypeName} · ` : ''}${booking.packageName}` : ''}
              </p>
              <div className="space-y-1.5">
                {booking.appointments.map((a, i) => (
                  <div key={i} className="flex items-center justify-between text-sm">
                    <span className="text-gray-700 flex items-center gap-1.5">
                      {a.isTrial && <Sparkles className="w-3 h-3 text-amber-500 shrink-0" />}
                      {a.serviceName}{a.isTrial ? <span className="text-[11px] text-amber-600 font-medium"> · prueba</span> : ''}
                    </span>
                    <span className="text-gray-500 text-xs text-right">{fmtDate(a.date)}{a.startTime ? ` · ${fmt12(a.startTime)}` : ''}</span>
                  </div>
                ))}
              </div>
              <p className="text-[11px] text-gray-400 mt-2">Las fechas y el lugar se autocompletaron con el día central. Puedes ajustarlos abajo.</p>
            </div>
          ) : null}

          {/* DNI */}
          <div>
            <label className="block text-xs font-semibold text-gray-500 mb-1">DNI de la clienta</label>
            <input className={inputCls} value={dni} onChange={(e) => setDni(e.target.value.replace(/[^0-9A-Za-z]/g, ''))} placeholder="Ej. 45678912" inputMode="numeric" />
          </div>

          {/* Fecha del servicio */}
          <div>
            <label className="block text-xs font-semibold text-gray-500 mb-1">Fecha del servicio / evento</label>
            <DateTimePicker mode="date" value={serviceDate} onChange={(v) => setServiceDate(v as string | null)} />
          </div>

          {/* Hora del servicio */}
          <div>
            <label className="block text-xs font-semibold text-gray-500 mb-1">Hora del servicio (opcional)</label>
            <DateTimePicker mode="time" value={serviceTime} onChange={(v) => setServiceTime(v as string | null)} />
          </div>

          {/* Lugar */}
          <div>
            <label className="block text-xs font-semibold text-gray-500 mb-1">Lugar del servicio</label>
            <input className={inputCls} value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Local del salón, domicilio, local del evento…" />
          </div>

          {/* Fecha límite del saldo */}
          {receipt.balancePen > 0 && (
            <div>
              <label className="block text-xs font-semibold text-gray-500 mb-1">Fecha límite para el saldo</label>
              <DateTimePicker mode="date" value={dueDate} onChange={(v) => setDueDate(v as string | null)} />
            </div>
          )}

          {/* Cláusulas adicionales */}
          <div>
            <label className="block text-xs font-semibold text-gray-500 mb-1">Cláusulas adicionales (opcional)</label>
            <textarea className={inputCls} rows={3} value={extraTerms} onChange={(e) => setExtraTerms(e.target.value)} placeholder="Una condición por línea. Se agregan a las cláusulas estándar del contrato." />
            <p className="text-[11px] text-gray-400 mt-1">El contrato ya incluye cláusulas estándar (adelanto no reembolsable, reprogramación, calidad del servicio).</p>
          </div>

          {msg && (
            <p className={`text-sm rounded-lg px-3 py-2 ${msg.kind === 'ok' ? 'text-green-700 bg-green-50' : 'text-red-600 bg-red-50'}`}>{msg.text}</p>
          )}
        </div>

        {/* Acciones */}
        <div className="sticky bottom-0 flex items-center justify-end gap-2 border-t border-gray-100 bg-white px-5 py-3 rounded-b-3xl">
          <button onClick={save} disabled={busy === 'save'} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold text-gray-700 bg-gray-100 hover:bg-gray-200 disabled:opacity-50 mr-auto">
            {busy === 'save' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />} Guardar
          </button>
          <button onClick={downloadPdf} disabled={busy === 'pdf'} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold text-gray-700 bg-gray-100 hover:bg-gray-200 disabled:opacity-50">
            {busy === 'pdf' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />} Descargar PDF
          </button>
          <button
            onClick={sendEmail}
            disabled={busy === 'email' || !receipt.customerEmail}
            title={receipt.customerEmail ? 'Enviar por correo' : 'El recibo no tiene correo'}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold text-white bg-pink-600 hover:bg-pink-500 disabled:opacity-50"
          >
            {busy === 'email' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Mail className="w-3.5 h-3.5" />} Enviar por correo
          </button>
        </div>
      </div>
    </div>
  );
}
