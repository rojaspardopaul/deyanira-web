'use client';

// Gestión de citas (lista). Complementa al calendario: misma capacidad de
// gestión (clic en una cita abre el AptModal del calendario: estado, estilista,
// duración, lugar, comprobantes, grupo, recibo) con filtros pensados para
// administrar: navegador de período ‹ Hoy ›, estados con contador, estilista
// y búsqueda. Los filtros son client-side sobre el período cargado → instantáneos.

import { useEffect, useState, useCallback, useRef, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { adminApi, api } from '@/lib/api';
import Link from 'next/link';
import {
  ChevronLeft, ChevronRight, Calendar, Clock, Check, X, Plus, Search,
  UserCheck, Package, Pencil, CalendarDays,
} from 'lucide-react';
import { ConfirmModal, type ConfirmDialogConfig } from '@/components/ui/ConfirmModal';
import DateTimePicker from '@/components/ui/datetime';
import PackageBookingModal from '@/components/admin/PackageBookingModal';
import { AptModal } from '@/components/calendar/panels/AptModal';
import type { Appointment, AptStatus, StaffMember } from '@/components/calendar/types';
import { confirmAction } from '@/lib/confirm';
import { HL, New, Danger } from '@/components/ui/highlight';
import { fmtTime12 } from '@/lib/time';
import { STATUS_MAP } from '@/lib/appointmentStatus';
import { toISO, getWeekRange, getMonthRange, type PeriodMode } from '@/lib/period';

type Apt = Record<string, unknown>;

const EMPTY_FORM = {
  guestName: '', guestPhone: '', serviceId: '',
  staffId: '', date: '', startTime: '', endTime: '', notes: '',
};

// Etiqueta humana de una fecha 'YYYY-MM-DD'.
function fmtHuman(iso: string, opts: Intl.DateTimeFormatOptions): string {
  if (!iso) return '';
  return new Date(iso + 'T12:00:00').toLocaleDateString('es-PE', opts);
}

export default function AdminCitasPage() {
  const router = useRouter();
  const [appointments, setAppointments] = useState<Apt[]>([]);
  const [loading, setLoading] = useState(true);

  // ── Período: modo + fecha ancla (día/semana/mes navegan con ‹ › ) ──
  const today = toISO(new Date());
  const [periodMode, setPeriodMode] = useState<PeriodMode>('week');
  const [anchor, setAnchor] = useState(today);
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');

  // ── Filtros client-side (instantáneos sobre el período cargado) ──
  const [statusFilter, setStatusFilter] = useState('');
  const [staffFilter, setStaffFilter] = useState(''); // '' = todas | 'onduty' | staffId
  const [clientSearch, setClientSearch] = useState('');

  const [updating, setUpdating] = useState<string | null>(null);
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogConfig | null>(null);

  // Gestión completa de una cita (mismo modal que el calendario)
  const [selectedApt, setSelectedApt] = useState<Apt | null>(null);
  const [staffList, setStaffList] = useState<StaffMember[]>([]);
  const [adminRole, setAdminRole] = useState<'super_admin' | 'admin' | 'estilista'>('admin');

  // New appointment state
  const [showNew, setShowNew] = useState(false);
  const [showPackage, setShowPackage] = useState(false);
  const [newForm, setNewForm] = useState(EMPTY_FORM);
  const [services, setServices] = useState<Apt[]>([]);
  const [allStaff, setAllStaff] = useState<Apt[]>([]);
  const [slots, setSlots] = useState<{ start: string; end: string }[]>([]);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [creating, setCreating] = useState(false);

  // Customer search
  const [customerQuery, setCustomerQuery] = useState('');
  const [customerResults, setCustomerResults] = useState<Apt[]>([]);
  const [customerSearching, setCustomerSearching] = useState(false);
  const [selectedCustomer, setSelectedCustomer] = useState<Apt | null>(null);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Rango efectivo del período seleccionado.
  const range = useMemo(() => {
    if (periodMode === 'day') return { from: anchor, to: anchor };
    if (periodMode === 'week') return getWeekRange(new Date(anchor + 'T12:00:00'));
    if (periodMode === 'month') return getMonthRange(new Date(anchor + 'T12:00:00'));
    return { from: customFrom, to: customTo };
  }, [periodMode, anchor, customFrom, customTo]);

  const load = useCallback(async (token: string) => {
    setLoading(true);
    const params = new URLSearchParams();
    if (periodMode === 'day') {
      params.set('date', anchor);
    } else if (range.from && range.to) {
      params.set('dateFrom', range.from);
      params.set('dateTo', range.to);
    } else {
      // Rango personalizado incompleto: no cargar nada aún.
      setAppointments([]);
      setLoading(false);
      return;
    }
    // El estado NO se filtra en el servidor: se trae todo el período y se filtra
    // en el cliente → los chips muestran contadores y cambiar de filtro es inmediato.
    const data = await adminApi(token).appointments.list(params.toString()).catch((err: Error) => {
      if (err.message.toLowerCase().includes('401') || err.message.toLowerCase().includes('token')) {
        localStorage.removeItem('admin_token');
        router.push('/admin/login');
      }
      return [];
    });
    setAppointments(data as Apt[]);
    setLoading(false);
  }, [periodMode, anchor, range.from, range.to, router]);

  useEffect(() => {
    const token = localStorage.getItem('admin_token');
    if (!token) { router.push('/admin/login'); return; }
    load(token);
  }, [router, load]);

  // Estilistas (para el filtro y el AptModal) + rol del admin — una sola vez.
  useEffect(() => {
    try {
      const stored = localStorage.getItem('admin_user');
      if (stored) {
        const u = JSON.parse(stored);
        if (u.role) setAdminRole(u.role);
      }
    } catch { /* */ }
    adminApi(localStorage.getItem('admin_token') || '').staff.list()
      .then((rows) => setStaffList((rows as Array<{ id: string; name: string }>).map(s => ({ id: s.id, name: s.name }))))
      .catch(() => {});
  }, []);

  // ── Navegación del período ──
  function navigate(dir: -1 | 1) {
    const d = new Date(anchor + 'T12:00:00');
    if (periodMode === 'day') d.setDate(d.getDate() + dir);
    else if (periodMode === 'week') d.setDate(d.getDate() + 7 * dir);
    else if (periodMode === 'month') d.setMonth(d.getMonth() + dir, 1);
    setAnchor(toISO(d));
  }

  function periodLabel(): string {
    if (periodMode === 'day') {
      const label = fmtHuman(anchor, { weekday: 'long', day: 'numeric', month: 'long' });
      return anchor === today ? `Hoy · ${label}` : label;
    }
    if (periodMode === 'week') {
      return `${fmtHuman(range.from, { day: 'numeric', month: 'short' })} – ${fmtHuman(range.to, { day: 'numeric', month: 'short', year: 'numeric' })}`;
    }
    if (periodMode === 'month') {
      return fmtHuman(anchor, { month: 'long', year: 'numeric' });
    }
    if (range.from && range.to) {
      return `${fmtHuman(range.from, { day: 'numeric', month: 'short' })} – ${fmtHuman(range.to, { day: 'numeric', month: 'short', year: 'numeric' })}`;
    }
    return 'Elige un rango';
  }

  // ── Filtros derivados ──
  // Base: estilista + búsqueda (los contadores de estado se calculan sobre esto).
  const baseFiltered = useMemo(() => {
    let list = appointments;
    if (staffFilter === 'onduty') {
      list = list.filter(a => a.onDutyStaff || !a.staffId);
    } else if (staffFilter) {
      list = list.filter(a => (a.staffId as string) === staffFilter || (a.staff as Record<string, unknown>)?.id === staffFilter);
    }
    if (clientSearch.trim()) {
      const q = clientSearch.toLowerCase();
      list = list.filter(a => {
        const name = ((a.guestName || (a.customer as Record<string, unknown>)?.name || '') as string).toLowerCase();
        const phone = (a.guestPhone || (a.customer as Record<string, unknown>)?.phone || '') as string;
        const svc = (((a.service as Record<string, unknown>)?.name || '') as string).toLowerCase();
        const pkgName = (((a.package as Record<string, unknown>)?.name || '') as string).toLowerCase();
        return name.includes(q) || phone.includes(q) || svc.includes(q) || pkgName.includes(q);
      });
    }
    return list;
  }, [appointments, staffFilter, clientSearch]);

  const statusCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const a of baseFiltered) counts[a.status as string] = (counts[a.status as string] || 0) + 1;
    return counts;
  }, [baseFiltered]);

  const filtered = useMemo(
    () => (statusFilter ? baseFiltered.filter(a => a.status === statusFilter) : baseFiltered),
    [baseFiltered, statusFilter],
  );

  // Load services and staff when modal opens
  useEffect(() => {
    if (!showNew) return;
    const token = localStorage.getItem('admin_token');
    if (!token) return;
    const a = adminApi(token);
    Promise.all([a.services.list(), a.staff.list()]).then(([svcs, staff]) => {
      setServices(svcs as Apt[]);
      setAllStaff(staff as Apt[]);
    }).catch(console.error);
  }, [showNew]);

  function searchCustomers(q: string) {
    setCustomerQuery(q);
    setSelectedCustomer(null);
    if (searchTimer.current) clearTimeout(searchTimer.current);
    if (!q.trim()) { setCustomerResults([]); return; }
    searchTimer.current = setTimeout(async () => {
      const token = localStorage.getItem('admin_token');
      if (!token) return;
      setCustomerSearching(true);
      try {
        const results = await adminApi(token).customers.search(q);
        setCustomerResults(results as Apt[]);
      } catch { setCustomerResults([]); }
      finally { setCustomerSearching(false); }
    }, 300);
  }

  function selectCustomer(c: Apt) {
    setSelectedCustomer(c);
    setNewForm(f => ({
      ...f,
      guestName: (c.fullName || c.name || '') as string,
      guestPhone: (c.phone || '') as string,
    }));
    setCustomerQuery('');
    setCustomerResults([]);
  }

  useEffect(() => {
    if (!newForm.serviceId || !newForm.staffId || !newForm.date) { setSlots([]); return; }
    setSlotsLoading(true);
    setSlots([]);
    api.appointments.availability(newForm.staffId, newForm.serviceId, newForm.date)
      .then(s => setSlots(s))
      .catch(() => setSlots([]))
      .finally(() => setSlotsLoading(false));
  }, [newForm.serviceId, newForm.staffId, newForm.date]);

  const filteredStaff = newForm.serviceId
    ? allStaff.filter(s => {
        const ss = s.staffServices as Array<{ serviceId: string }>;
        return ss?.some(x => x.serviceId === newForm.serviceId);
      })
    : allStaff;

  async function doUpdateStatus(id: string, status: string) {
    const token = localStorage.getItem('admin_token');
    if (!token) return;
    setUpdating(id);
    try {
      await adminApi(token).appointments.update(id, { status });
      setAppointments(prev => prev.map(a => a.id === id ? { ...a, status } : a));
    } catch (e) {
      alert(e instanceof Error ? e.message : 'Error al actualizar');
    } finally {
      setUpdating(null);
    }
  }

  async function doUpdateGroupStatus(group: Apt[], status: string, groupKey: string) {
    const token = localStorage.getItem('admin_token');
    if (!token) return;
    setUpdating(groupKey);
    try {
      await Promise.all(group.map(a => adminApi(token).appointments.update(a.id as string, { status })));
      setAppointments(prev => prev.map(a =>
        group.some(g => g.id === a.id) ? { ...a, status } : a
      ));
    } catch (e) {
      alert(e instanceof Error ? e.message : 'Error al actualizar el grupo');
    } finally {
      setUpdating(null);
    }
  }

  function askStatus(apt: Apt, newStatus: string) {
    const name = (apt.guestName || (apt.customer as Record<string, unknown>)?.name || 'el cliente') as string;
    const time = apt.startTime as string;
    const cfg: Record<string, Omit<ConfirmDialogConfig, 'onConfirm'>> = {
      confirmed: { title: 'Confirmar cita', message: <>¿Confirmar la cita de <HL>{name}</HL> a las <New>{fmtTime12(time)}</New>?</>, confirmLabel: 'Sí, confirmar', confirmClass: 'bg-green-600 hover:bg-green-500' },
      completed: { title: 'Marcar como atendida', message: <>¿Marcar la cita de <HL>{name}</HL> (<HL>{fmtTime12(time)}</HL>) como <New>atendida</New>?</>, confirmLabel: 'Sí, completar', confirmClass: 'bg-blue-600 hover:bg-blue-500' },
      cancelled: { title: 'Cancelar cita', message: <>¿Cancelar la cita de <HL>{name}</HL> de las <HL>{fmtTime12(time)}</HL>? <Danger>No se puede deshacer.</Danger></>, confirmLabel: 'Sí, cancelar', confirmClass: 'bg-red-600 hover:bg-red-500' },
      no_show:   { title: 'No asistió', message: <>¿Marcar que <HL>{name}</HL> <Danger>no asistió</Danger> a su cita de las <HL>{fmtTime12(time)}</HL>?</>, confirmLabel: 'Sí, marcar', confirmClass: 'bg-gray-600 hover:bg-gray-500' },
    };
    const c = cfg[newStatus];
    if (!c) return;
    setConfirmDialog({ ...c, onConfirm: () => doUpdateStatus(apt.id as string, newStatus) });
  }

  function askGroupStatus(group: Apt[], newStatus: string, groupKey: string, pkgName: string) {
    const count = group.length;
    const cfg: Record<string, Omit<ConfirmDialogConfig, 'onConfirm'>> = {
      confirmed: { title: 'Confirmar reserva', message: <>¿Confirmar los <HL>{count} servicios</HL> de la reserva <HL>{pkgName}</HL>?</>, confirmLabel: 'Sí, confirmar todo', confirmClass: 'bg-green-600 hover:bg-green-500' },
      completed: { title: 'Completar reserva', message: <>¿Marcar los <HL>{count} servicios</HL> de la reserva <HL>{pkgName}</HL> como <New>atendidos</New>?</>, confirmLabel: 'Sí, completar todo', confirmClass: 'bg-blue-600 hover:bg-blue-500' },
      cancelled: { title: 'Cancelar reserva', message: <>¿Cancelar los <HL>{count} servicios</HL> de la reserva <HL>{pkgName}</HL>? <Danger>No se puede deshacer.</Danger></>, confirmLabel: 'Sí, cancelar todo', confirmClass: 'bg-red-600 hover:bg-red-500' },
      no_show:   { title: 'No asistió', message: <>¿Marcar que el cliente <Danger>no asistió</Danger> a los <HL>{count} servicios</HL> de la reserva <HL>{pkgName}</HL>?</>, confirmLabel: 'Sí, marcar todo', confirmClass: 'bg-gray-600 hover:bg-gray-500' },
    };
    const c = cfg[newStatus];
    if (!c) return;
    setConfirmDialog({ ...c, onConfirm: () => doUpdateGroupStatus(group, newStatus, groupKey) });
  }

  async function createAppointment() {
    if (!newForm.guestName || !newForm.serviceId || !newForm.staffId || !newForm.date || !newForm.startTime) {
      alert('Completa todos los campos obligatorios');
      return;
    }
    const token = localStorage.getItem('admin_token');
    if (!token) return;
    setCreating(true);
    try {
      // customerId si se eligió un cliente existente; sin él, el backend busca por
      // teléfono/email y si no existe crea el cliente automáticamente (walk-in).
      await adminApi(token).appointments.create({
        ...newForm,
        customerId: (selectedCustomer?.id as string) || undefined,
        guestEmail: (selectedCustomer?.email as string) || undefined,
      });
      setShowNew(false);
      setNewForm(EMPTY_FORM);
      load(token);
    } catch (e) {
      alert(e instanceof Error ? e.message : 'Error al crear la cita');
    } finally {
      setCreating(false);
    }
  }

  const PERIOD_TABS: { key: PeriodMode; label: string }[] = [
    { key: 'day', label: 'Día' },
    { key: 'week', label: 'Semana' },
    { key: 'month', label: 'Mes' },
    { key: 'custom', label: 'Rango' },
  ];

  return (
    <div className="min-h-screen bg-gray-50">
      {confirmDialog && <ConfirmModal dialog={confirmDialog} onClose={() => setConfirmDialog(null)} />}
      <div className="max-w-5xl mx-auto px-4 py-6">

        {/* Header */}
        <div className="flex items-center justify-between gap-3 mb-6">
          <div className="flex items-center gap-3">
            <Link href="/admin" className="text-gray-500 hover:text-primary-600">
              <ChevronLeft className="w-5 h-5" />
            </Link>
            <h1 className="font-display font-bold text-2xl text-gray-900">Citas</h1>
            <Link href="/admin/calendario"
              className="hidden sm:flex items-center gap-1.5 text-xs font-semibold text-gray-500 hover:text-primary-600 border border-gray-200 rounded-xl px-3 py-1.5 transition-colors">
              <CalendarDays className="w-3.5 h-3.5" /> Ver calendario
            </Link>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setShowPackage(true)}
              className="flex items-center gap-2 px-4 py-2 bg-pink-600 hover:bg-pink-500 text-white font-bold rounded-xl text-sm transition-colors shadow-sm"
            >
              <Package className="w-4 h-4" />
              <span className="hidden sm:inline">Paquete / a medida</span>
              <span className="sm:hidden">Paquete</span>
            </button>
            <button
              onClick={() => { setNewForm(EMPTY_FORM); setSlots([]); setCustomerQuery(''); setCustomerResults([]); setSelectedCustomer(null); setShowNew(true); }}
              className="flex items-center gap-2 px-4 py-2 bg-primary-600 hover:bg-primary-500 text-white font-bold rounded-xl text-sm transition-colors shadow-sm"
            >
              <Plus className="w-4 h-4" />
              Nueva cita
            </button>
          </div>
        </div>

        {/* Filtros */}
        <div className="bg-white rounded-2xl border border-gray-100 p-4 mb-5 shadow-sm space-y-3">

          {/* Fila 1: navegador del período — ‹ Hoy › + etiqueta legible */}
          <div className="flex items-center gap-2 flex-wrap">
            <div className="flex items-center gap-1 bg-gray-100 rounded-xl p-1 shrink-0">
              {PERIOD_TABS.map(tab => (
                <button
                  key={tab.key}
                  onClick={() => { setPeriodMode(tab.key); if (tab.key !== 'custom') setAnchor(anchor || today); }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    periodMode === tab.key
                      ? 'bg-white text-primary-600 shadow-sm'
                      : 'text-gray-500 hover:text-gray-700'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {periodMode !== 'custom' ? (
              <div className="flex items-center gap-1.5 min-w-0">
                <button onClick={() => navigate(-1)} aria-label="Anterior"
                  className="w-8 h-8 flex items-center justify-center rounded-lg border border-gray-200 text-gray-500 hover:bg-gray-50 hover:text-gray-800 transition-colors shrink-0">
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button onClick={() => navigate(1)} aria-label="Siguiente"
                  className="w-8 h-8 flex items-center justify-center rounded-lg border border-gray-200 text-gray-500 hover:bg-gray-50 hover:text-gray-800 transition-colors shrink-0">
                  <ChevronRight className="w-4 h-4" />
                </button>
                {anchor !== today && (
                  <button onClick={() => setAnchor(today)}
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-primary-50 text-primary-700 hover:bg-primary-100 transition-colors shrink-0">
                    Hoy
                  </button>
                )}
                <span className="text-sm font-bold text-gray-800 capitalize truncate">{periodLabel()}</span>
              </div>
            ) : (
              <div className="flex items-center gap-2 flex-wrap">
                <div className="w-64">
                  <DateTimePicker
                    mode="range"
                    theme="light"
                    value={{ startDate: customFrom, endDate: customTo }}
                    onChange={v => { setCustomFrom(v.startDate); setCustomTo(v.endDate); }}
                  />
                </div>
                <span className="text-sm font-bold text-gray-800">{periodLabel()}</span>
              </div>
            )}

            {/* Salto directo a una fecha (solo modo día) */}
            {periodMode === 'day' && (
              <div className="w-44 ml-auto hidden md:block">
                <DateTimePicker
                  mode="date"
                  theme="light"
                  value={anchor || null}
                  onChange={d => setAnchor(d)}
                />
              </div>
            )}
          </div>

          {/* Fila 2: estados con contador (sobre el período cargado) */}
          <div className="flex flex-wrap gap-1.5">
            {([['', 'Todos'], ...Object.entries(STATUS_MAP).map(([k, v]) => [k, v.label])] as [string, string][]).map(([k, label]) => {
              const active = statusFilter === k;
              const count = k === '' ? baseFiltered.length : (statusCounts[k] || 0);
              const colorMap: Record<string, string> = {
                '':          active ? 'bg-gray-800 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200',
                pending:     active ? 'bg-yellow-500 text-white' : 'bg-yellow-50 text-yellow-700 hover:bg-yellow-100',
                confirmed:   active ? 'bg-green-600 text-white'  : 'bg-green-50 text-green-700 hover:bg-green-100',
                in_progress: active ? 'bg-indigo-600 text-white' : 'bg-indigo-50 text-indigo-700 hover:bg-indigo-100',
                completed:   active ? 'bg-blue-600 text-white'   : 'bg-blue-50 text-blue-700 hover:bg-blue-100',
                cancelled:   active ? 'bg-red-500 text-white'    : 'bg-red-50 text-red-600 hover:bg-red-100',
                no_show:     active ? 'bg-gray-500 text-white'   : 'bg-gray-100 text-gray-500 hover:bg-gray-200',
              };
              return (
                <button
                  key={k}
                  onClick={() => setStatusFilter(active && k !== '' ? '' : k)}
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-colors ${colorMap[k]} ${count === 0 && k !== '' ? 'opacity-40' : ''}`}
                >
                  {label}
                  <span className={`ml-1.5 px-1.5 py-0.5 rounded-full text-[10px] font-bold ${active ? 'bg-white/25' : 'bg-black/5'}`}>
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Fila 3: estilista + búsqueda */}
          <div className="flex items-center gap-2 flex-wrap">
            <select
              value={staffFilter}
              onChange={e => setStaffFilter(e.target.value)}
              className="px-3 py-2 border border-gray-200 rounded-xl text-sm text-gray-700 focus:outline-none focus:ring-2 focus:ring-primary-500 bg-white shrink-0"
            >
              <option value="">Todas las estilistas</option>
              <option value="onduty">✦ Por asignar (turno)</option>
              {staffList.map(s => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
            <div className="relative flex-1 min-w-[200px]">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
              <input
                type="text"
                value={clientSearch}
                onChange={e => setClientSearch(e.target.value)}
                placeholder="Buscar por cliente, teléfono, servicio o paquete..."
                className="w-full pl-9 pr-3 py-2 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
              />
              {clientSearch && (
                <button
                  onClick={() => setClientSearch('')}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>

          {/* Results count */}
          {!loading && (
            <p className="text-xs text-gray-400">
              {filtered.length} cita{filtered.length !== 1 ? 's' : ''}
              {clientSearch ? ` para "${clientSearch}"` : ''}
              {appointments.length !== filtered.length ? ` de ${appointments.length} en el período` : ''}
              <span className="ml-2 text-gray-300">·</span>
              <span className="ml-2">Haz clic en una cita para gestionarla (estado, estilista, horario, lugar, pagos).</span>
            </p>
          )}
        </div>

        {/* Lista */}
        {loading ? (
          <div className="space-y-3">
            {[1,2,3].map(i => <div key={i} className="h-20 bg-white rounded-2xl animate-pulse border border-gray-100" />)}
          </div>
        ) : filtered.length === 0 ? (
          <div className="text-center py-16 bg-white rounded-2xl border border-gray-100">
            <Calendar className="w-12 h-12 text-gray-200 mx-auto mb-3" />
            <p className="text-gray-400 font-medium">No hay citas para los filtros seleccionados</p>
            {periodMode === 'day' && (
              <button onClick={() => navigate(1)} className="mt-3 text-xs font-semibold text-primary-600 hover:underline">
                Ver el día siguiente →
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            {(() => {
              type Apt = Record<string, unknown>;
              const groups = new Map<string, Apt[]>();
              for (const apt of filtered) {
                const customerKey = (apt.guestEmail as string)
                  || (apt.customer as Record<string, unknown>)?.id as string
                  || (apt.guestPhone as string) || 'unknown';
                const dateStr = typeof apt.date === 'string' ? (apt.date as string).slice(0, 10) : '';
                // Agrupa por bookingGroupId (une paquete + adicionales aunque estén en
                // fechas distintas, p. ej. prueba de novia anticipada); legacy sin
                // bookingGroupId: packageId+fecha+cliente. Sin grupo → suelta.
                const key = apt.bookingGroupId
                  ? `grp:${apt.bookingGroupId}`
                  : apt.packageId
                    ? `pkg:${apt.packageId}|${dateStr}|${customerKey}`
                    : `single:${apt.id}`;
                if (!groups.has(key)) groups.set(key, []);
                groups.get(key)!.push(apt);
              }

              const sorted = Array.from(groups.entries()).sort((a, b) => {
                const aFirst = a[1][0];
                const bFirst = b[1][0];
                const ad = typeof aFirst.date === 'string' ? (aFirst.date as string).slice(0, 10) : '';
                const bd = typeof bFirst.date === 'string' ? (bFirst.date as string).slice(0, 10) : '';
                if (ad !== bd) return ad.localeCompare(bd);
                return String(aFirst.startTime || '').localeCompare(String(bFirst.startTime || ''));
              });

              return sorted.map(([key, group]) => {
                const first = group[0];
                const isPackage = !!first.packageId;
                const isGroup = isPackage || key.startsWith('grp:');

                if (!isGroup) {
                  const apt = first;
                  const s = STATUS_MAP[apt.status as keyof typeof STATUS_MAP] || { label: apt.status as string, color: 'bg-gray-100 text-gray-500' };
                  const canConfirm  = apt.status === 'pending';
                  const canComplete = apt.status === 'confirmed';
                  const canCancel   = apt.status === 'pending' || apt.status === 'confirmed';
                  const canNoShow   = apt.status === 'confirmed';
                  const aptDate = typeof apt.date === 'string' ? (apt.date as string).slice(0, 10) : '—';
                  return (
                    <div key={apt.id as string}
                      onClick={() => setSelectedApt(apt)}
                      className="bg-white rounded-2xl border border-gray-100 p-4 shadow-sm cursor-pointer hover:border-primary-200 hover:shadow-md transition-all group">
                      <div className="flex flex-wrap items-start justify-between gap-3 mb-2">
                        <div>
                          <p className="font-bold text-gray-900 flex items-center gap-1.5">
                            {apt.guestName as string || (apt.customer as Record<string, unknown>)?.name as string || 'Sin nombre'}
                            <Pencil className="w-3 h-3 text-gray-300 opacity-0 group-hover:opacity-100 transition-opacity" />
                          </p>
                          <p className="text-sm text-gray-500">{apt.guestPhone as string}</p>
                        </div>
                        <span className={`text-xs font-semibold px-3 py-1 rounded-full ${s.color}`}>{s.label}</span>
                      </div>
                      <div className="flex flex-wrap gap-4 text-sm text-gray-600 mb-3">
                        <span className="flex items-center gap-1">
                          <Calendar className="w-3.5 h-3.5 text-gray-400" />
                          {aptDate}
                        </span>
                        <span className="flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5 text-gray-400" />
                          {fmtTime12(apt.startTime as string)} – {fmtTime12(apt.endTime as string)}
                        </span>
                        <span className="font-medium text-gray-800">{(apt.service as Record<string, unknown>)?.name as string}</span>
                        <span className="text-gray-500">{(apt.staff as Record<string, unknown>)?.name as string || (apt.onDutyStaff ? '✦ Por asignar' : '')}</span>
                        <span className="font-bold text-primary-600">S/ {Number(apt.totalPen).toFixed(2)}</span>
                      </div>
                      <div className="flex gap-2 flex-wrap" onClick={e => e.stopPropagation()}>
                        {canConfirm  && <button onClick={() => askStatus(apt, 'confirmed')} disabled={updating === apt.id} className="flex items-center gap-1.5 px-3 py-1.5 bg-green-50 text-green-700 rounded-lg text-xs font-semibold hover:bg-green-100 disabled:opacity-50"><Check className="w-3.5 h-3.5" /> Confirmar</button>}
                        {canComplete && <button onClick={() => askStatus(apt, 'completed')} disabled={updating === apt.id} className="flex items-center gap-1.5 px-3 py-1.5 bg-blue-50 text-blue-700 rounded-lg text-xs font-semibold hover:bg-blue-100 disabled:opacity-50"><Check className="w-3.5 h-3.5" /> Completar</button>}
                        {canNoShow   && <button onClick={() => askStatus(apt, 'no_show')}   disabled={updating === apt.id} className="flex items-center gap-1.5 px-3 py-1.5 bg-gray-100 text-gray-600 rounded-lg text-xs font-semibold hover:bg-gray-200 disabled:opacity-50">No asistió</button>}
                        {canCancel   && <button onClick={() => askStatus(apt, 'cancelled')} disabled={updating === apt.id} className="flex items-center gap-1.5 px-3 py-1.5 bg-red-50 text-red-600 rounded-lg text-xs font-semibold hover:bg-red-100 disabled:opacity-50"><X className="w-3.5 h-3.5" /> Cancelar</button>}
                      </div>
                    </div>
                  );
                }

                // ── Grupo (paquete del catálogo o reserva "a medida") ──
                const pkg = first.package as { id: string; name: string; pricePen?: unknown; trialAddonServiceId?: string | null; eventType?: { name: string; accentColor: string; icon: string | null } } | null;
                const accent = pkg?.eventType?.accentColor || (isPackage ? '#FF4FA2' : '#8b5cf6');
                const ds = typeof first.date === 'string' ? (first.date as string).slice(0, 10) : '';
                // El grupo puede abarcar varias fechas (adicional anticipado): se listan todas.
                const groupDates = Array.from(new Set(group.map(a => (typeof a.date === 'string' ? (a.date as string).slice(0, 10) : ''))));
                const multiDate = groupDates.length > 1;
                const totalGroup = group.reduce((s, a) => s + Number(a.totalPen || 0), 0);
                // Adelanto / pago de la reserva (adjuntado por el backend vía bookingGroupId)
                const pago = group.map(a => a.bookingPayment).find(Boolean) as {
                  id: string; status: string; method: string | null; depositPen: unknown;
                  paidPen: unknown; balancePen: unknown; proofImageUrl: string | null; receiptNumber: string | null;
                } | null | undefined;
                const clientName = (first.guestName as string) || ((first.customer as Record<string, unknown>)?.name as string) || 'Cliente';
                // Etiqueta del grupo a medida: la nota de la reserva ("Novia + 2 familiares")
                // vive en la nota de una de las citas; si no hay, un rótulo genérico.
                const groupNote = group.map(a => (typeof a.notes === 'string' ? a.notes.trim() : '')).find(Boolean) || '';
                const groupTitle = isPackage ? (pkg?.name || 'Paquete') : (groupNote || 'Reserva a medida');
                const groupHeadline = isPackage ? `${pkg?.eventType?.name || 'Paquete'} · ${groupTitle}` : groupTitle;
                const groupIcon = isPackage ? (pkg?.eventType?.icon || '📦') : '✨';

                const customerKey = (first.guestEmail as string)
                  || (first.customer as Record<string, unknown>)?.id as string
                  || '';

                const allPending   = group.every(a => a.status === 'pending');
                const allConfirmed = group.every(a => a.status === 'confirmed');
                const canGroupComplete = group.some(a => a.status === 'confirmed');
                const canGroupCancel   = group.some(a => a.status === 'pending' || a.status === 'confirmed');
                const canGroupNoShow   = group.some(a => a.status === 'confirmed');
                const pkgName = groupTitle;

                return (
                  <div key={key} className="rounded-2xl border-2 overflow-hidden shadow-sm"
                    style={{ borderColor: accent, background: '#fff' }}>
                    {/* Package header — el nombre del cliente es lo protagonista */}
                    <div className="px-4 py-3 flex items-center justify-between gap-3 flex-wrap" style={{ background: `${accent}10` }}>
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-10 h-10 rounded-lg flex items-center justify-center text-lg shrink-0" style={{ background: `${accent}25`, color: accent }}>
                          {groupIcon}
                        </div>
                        <div className="min-w-0">
                          <p className="font-bold text-base text-gray-900 truncate leading-tight">{clientName}</p>
                          <p className="text-xs font-bold flex items-center gap-1.5 flex-wrap" style={{ color: accent }}>
                            {groupHeadline}
                            {!isPackage && <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full" style={{ background: `${accent}20`, color: accent }}>A medida</span>}
                          </p>
                          <p className="text-xs text-gray-600 mt-0.5">
                            {multiDate ? groupDates.join(' · ') : ds} · {group.length} servicio{group.length !== 1 ? 's' : ''} · <strong className="text-gray-900">S/ {totalGroup.toFixed(2)}</strong>
                          </p>
                          {/* Pago / adelanto de la reserva */}
                          {pago && (
                            <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                              {pago.status === 'paid' && (
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-green-100 text-green-700">
                                  💳 Adelanto pagado S/ {Number(pago.paidPen || pago.depositPen).toFixed(2)}{pago.method ? ` · ${pago.method}` : ''}
                                </span>
                              )}
                              {pago.status === 'awaiting_verification' && (
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-700">
                                  💳 Comprobante por verificar
                                </span>
                              )}
                              {pago.status === 'pending' && (
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-gray-100 text-gray-600">
                                  Adelanto pendiente S/ {Number(pago.depositPen).toFixed(2)}
                                </span>
                              )}
                              {pago.status === 'rejected' && (
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-red-100 text-red-600">
                                  Pago rechazado
                                </span>
                              )}
                              {Number(pago.balancePen) > 0 && pago.status === 'paid' && (
                                <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-orange-50 text-orange-600 border border-orange-200">
                                  Saldo S/ {Number(pago.balancePen).toFixed(2)}
                                </span>
                              )}
                              {pago.proofImageUrl && (
                                <a href={pago.proofImageUrl} target="_blank" rel="noopener noreferrer"
                                  className="text-[10px] font-bold underline text-blue-600 hover:text-blue-500">
                                  Ver comprobante
                                </a>
                              )}
                              <Link href="/admin/pagos" className="text-[10px] font-semibold underline text-gray-400 hover:text-gray-600">
                                Gestionar pago
                              </Link>
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Group-level action buttons */}
                      <div className="flex items-center gap-2 flex-wrap">
                        {/* Reserva a medida / web sin paquete: confirmar todas las pendientes. */}
                        {!isPackage && group.some(a => a.status === 'pending') && (
                          <button
                            onClick={() => askGroupStatus(group.filter(a => a.status === 'pending'), 'confirmed', key, groupTitle)}
                            disabled={updating === key}
                            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold text-white shrink-0 disabled:opacity-50"
                            style={{ background: accent }}
                          >
                            <Check className="w-3.5 h-3.5" /> Confirmar
                          </button>
                        )}
                        {isPackage && allPending && (
                          <button
                            onClick={async () => {
                              const bookingGroupId = first.bookingGroupId as string | null;
                              if (!bookingGroupId && (!pkg?.id || !ds || !customerKey)) return;
                              if (!(await confirmAction({
                                title: 'Confirmar paquete',
                                message: <>¿Confirmar las <HL>{group.length} citas</HL> del paquete <HL>{pkgName}</HL> de <HL>{clientName}</HL> ({multiDate ? <New>{groupDates.join(' y ')}</New> : <New>{ds}</New>})? Se enviará el correo de confirmación al cliente.</>,
                                confirmLabel: 'Sí, confirmar',
                              }))) return;
                              try {
                                setUpdating(key);
                                const a = adminApi(localStorage.getItem('admin_token') || '');
                                // bookingGroupId sin fecha = confirma TODO el grupo (incluye
                                // el adicional anticipado en otra fecha); legacy: trío.
                                if (bookingGroupId) await a.appointments.confirmGroupByBooking(bookingGroupId);
                                else await a.appointments.confirmGroup(pkg!.id, ds, customerKey);
                                await load(localStorage.getItem('admin_token') || '');
                              } catch (e) {
                                alert(e instanceof Error ? e.message : 'Error');
                              } finally {
                                setUpdating(null);
                              }
                            }}
                            disabled={updating === key}
                            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold text-white shrink-0 disabled:opacity-50"
                            style={{ background: accent }}
                          >
                            <Check className="w-3.5 h-3.5" />
                            Confirmar grupo
                          </button>
                        )}
                        {(allConfirmed || canGroupComplete) && !allPending && (
                          <button
                            onClick={() => askGroupStatus(
                              group.filter(a => a.status === 'confirmed'),
                              'completed', key, pkgName
                            )}
                            disabled={updating === key}
                            className="flex items-center gap-1.5 px-3 py-1.5 bg-blue-50 text-blue-700 rounded-lg text-xs font-bold hover:bg-blue-100 disabled:opacity-50 shrink-0"
                          >
                            <Check className="w-3.5 h-3.5" />
                            Completar
                          </button>
                        )}
                        {canGroupNoShow && !allPending && (
                          <button
                            onClick={() => askGroupStatus(
                              group.filter(a => a.status === 'confirmed'),
                              'no_show', key, pkgName
                            )}
                            disabled={updating === key}
                            className="flex items-center gap-1.5 px-3 py-1.5 bg-gray-100 text-gray-600 rounded-lg text-xs font-bold hover:bg-gray-200 disabled:opacity-50 shrink-0"
                          >
                            No asistió
                          </button>
                        )}
                        {canGroupCancel && (
                          <button
                            onClick={() => askGroupStatus(
                              group.filter(a => a.status === 'pending' || a.status === 'confirmed'),
                              'cancelled', key, pkgName
                            )}
                            disabled={updating === key}
                            className="flex items-center gap-1.5 px-3 py-1.5 bg-red-50 text-red-600 rounded-lg text-xs font-bold hover:bg-red-100 disabled:opacity-50 shrink-0"
                          >
                            <X className="w-3.5 h-3.5" />
                            Cancelar
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Servicios del grupo — clic en uno abre su gestión completa */}
                    <div className="divide-y divide-gray-100">
                      {group.map((apt) => {
                        const s = STATUS_MAP[apt.status as keyof typeof STATUS_MAP] || { label: apt.status as string, color: 'bg-gray-100 text-gray-500' };
                        const aptDs = typeof apt.date === 'string' ? (apt.date as string).slice(0, 10) : '';
                        const esAdicional = isPackage && !!pkg?.trialAddonServiceId && apt.serviceId === pkg.trialAddonServiceId;
                        return (
                          <button key={apt.id as string}
                            onClick={() => setSelectedApt(apt)}
                            className="w-full text-left px-4 py-2.5 flex items-center justify-between gap-3 hover:bg-gray-50 transition-colors group/row">
                            <div className="min-w-0 flex-1">
                              <p className="text-sm font-medium text-gray-800 truncate flex items-center gap-1.5">
                                {(apt.service as Record<string, unknown>)?.name as string}
                                {esAdicional && (
                                  <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-pink-50 text-pink-600 border border-pink-200 shrink-0">
                                    Adicional +S/ {Number(apt.totalPen || 0).toFixed(2)}
                                  </span>
                                )}
                                <Pencil className="w-3 h-3 text-gray-300 opacity-0 group-hover/row:opacity-100 transition-opacity shrink-0" />
                              </p>
                              <p className="text-xs text-gray-500">
                                {multiDate && aptDs ? `${aptDs} · ` : ''}{fmtTime12(apt.startTime as string)}–{fmtTime12(apt.endTime as string)} · {(apt.staff as Record<string, unknown>)?.name as string || (apt.onDutyStaff ? 'estilista de turno' : '—')}
                              </p>
                            </div>
                            <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${s.color} shrink-0`}>{s.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              });
            })()}
          </div>
        )}
      </div>

      {/* Modal de gestión completa (el mismo del calendario): estado, estilista,
          duración, lugar/domicilio, comprobantes de pago, grupo y recibo. */}
      {selectedApt && (
        <AptModal
          apt={selectedApt as unknown as Appointment}
          staffList={staffList}
          adminRole={adminRole}
          groupApts={(selectedApt.bookingGroupId
            ? appointments.filter(a => a.bookingGroupId === selectedApt.bookingGroupId)
            : []) as unknown as Appointment[]}
          onClose={() => setSelectedApt(null)}
          onCreated={() => {}}
          onUpdated={(updated) => {
            setAppointments(prev => prev.map(a => a.id === updated.id ? { ...a, ...(updated as unknown as Apt) } : a));
            setSelectedApt(prev => (prev && prev.id === updated.id ? { ...prev, ...(updated as unknown as Apt) } : prev));
          }}
          onStatusChanged={async (id, status: AptStatus) => {
            const token = localStorage.getItem('admin_token');
            if (!token) throw new Error('Sesión expirada');
            await adminApi(token).appointments.update(id, { status });
            setAppointments(prev => prev.map(a => a.id === id ? { ...a, status } : a));
            setSelectedApt(prev => (prev && prev.id === id ? { ...prev, status } : prev));
          }}
          onGroupChanged={() => {
            // Confirmar/rechazar el paquete cambió varias citas: recargar el período.
            const token = localStorage.getItem('admin_token');
            if (token) load(token);
            setSelectedApt(null);
          }}
        />
      )}

      {/* Modal: Nueva Cita */}
      {showNew && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between p-5 border-b border-gray-100">
              <h2 className="font-bold text-lg text-gray-900">Nueva Cita</h2>
              <button onClick={() => { setShowNew(false); setCustomerQuery(''); setCustomerResults([]); setSelectedCustomer(null); }} className="p-1.5 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-lg transition-colors">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              {/* Búsqueda de cliente existente */}
              <div>
                <label className="block text-xs font-semibold text-gray-500 mb-1">Buscar cliente existente</label>
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                  <input
                    type="text"
                    value={customerQuery}
                    onChange={e => searchCustomers(e.target.value)}
                    placeholder="Nombre, teléfono o email..."
                    className="w-full pl-9 pr-3 py-2 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
                  />
                  {customerSearching && (
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-gray-400">Buscando...</span>
                  )}
                </div>
                {customerResults.length > 0 && (
                  <div className="mt-1 border border-gray-200 rounded-xl overflow-hidden shadow-lg bg-white z-10 max-h-40 overflow-y-auto">
                    {customerResults.map(c => (
                      <button
                        key={c.id as string}
                        type="button"
                        onClick={() => selectCustomer(c)}
                        className="w-full text-left px-3 py-2.5 hover:bg-primary-50 transition-colors border-b border-gray-100 last:border-0"
                      >
                        <p className="text-sm font-medium text-gray-900">{(c.fullName || c.name) as string}</p>
                        <p className="text-xs text-gray-500">{c.phone as string} · {c.email as string}</p>
                      </button>
                    ))}
                  </div>
                )}
                {selectedCustomer && (
                  <div className="mt-1.5 flex items-center gap-2 px-3 py-1.5 bg-green-50 border border-green-200 rounded-lg text-xs text-green-700">
                    <UserCheck className="w-3.5 h-3.5 shrink-0" />
                    <span>Cliente: <strong>{(selectedCustomer.fullName || selectedCustomer.name) as string}</strong></span>
                    <button onClick={() => { setSelectedCustomer(null); setNewForm(f => ({ ...f, guestName: '', guestPhone: '' })); }}
                      className="ml-auto text-green-500 hover:text-green-700">
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
                {!selectedCustomer && !customerQuery && (
                  <p className="text-xs text-gray-400 mt-1">
                    O ingresa los datos manualmente abajo — si el cliente no existe, <strong className="text-gray-500">se creará automáticamente</strong>.
                  </p>
                )}
              </div>

              {/* Datos del cliente */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-gray-500 mb-1">Nombre *</label>
                  <input
                    type="text"
                    value={newForm.guestName}
                    onChange={e => setNewForm(f => ({ ...f, guestName: e.target.value }))}
                    placeholder="Nombre del cliente"
                    className="w-full px-3 py-2 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-500 mb-1">Teléfono</label>
                  <input
                    type="tel"
                    value={newForm.guestPhone}
                    onChange={e => setNewForm(f => ({ ...f, guestPhone: e.target.value }))}
                    placeholder="+51 999 999 999"
                    className="w-full px-3 py-2 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
                  />
                </div>
              </div>

              {/* Servicio */}
              <div>
                <label className="block text-xs font-semibold text-gray-500 mb-1">Servicio *</label>
                <select
                  value={newForm.serviceId}
                  onChange={e => setNewForm(f => ({ ...f, serviceId: e.target.value, staffId: '', startTime: '', endTime: '' }))}
                  className="w-full px-3 py-2 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
                >
                  <option value="">Seleccionar servicio...</option>
                  {services.filter(s => s.isActive).map(s => (
                    <option key={s.id as string} value={s.id as string}>
                      {s.name as string} — S/ {Number(s.pricePen).toFixed(0)} ({s.duration as number} min)
                    </option>
                  ))}
                </select>
              </div>

              {/* Estilista */}
              <div>
                <label className="block text-xs font-semibold text-gray-500 mb-1">Estilista *</label>
                <select
                  value={newForm.staffId}
                  onChange={e => setNewForm(f => ({ ...f, staffId: e.target.value, startTime: '', endTime: '' }))}
                  disabled={!newForm.serviceId}
                  className="w-full px-3 py-2 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-500 disabled:bg-gray-50 disabled:text-gray-400"
                >
                  <option value="">Seleccionar estilista...</option>
                  {filteredStaff.filter(s => s.isActive).map(s => (
                    <option key={s.id as string} value={s.id as string}>{s.name as string}</option>
                  ))}
                </select>
                {newForm.serviceId && filteredStaff.filter(s => s.isActive).length === 0 && (
                  <p className="text-xs text-amber-600 mt-1">Ninguna estilista ofrece este servicio aún</p>
                )}
              </div>

              {/* Fecha y horario */}
              <div>
                <label className="block text-xs font-semibold text-gray-500 mb-2">Fecha y horario *</label>
                <DateTimePicker
                  mode="datetime"
                  variant="inline"
                  theme="light"
                  minDate={today}
                  value={{ date: newForm.date, startTime: newForm.startTime, endTime: newForm.endTime }}
                  availableSlots={newForm.serviceId && newForm.staffId ? slots : []}
                  slotsLoading={slotsLoading}
                  onChange={v => setNewForm(f => ({ ...f, date: v.date, startTime: v.startTime, endTime: v.endTime ?? '' }))}
                />
                {newForm.date && !(newForm.serviceId && newForm.staffId) && (
                  <p className="text-xs text-amber-600 mt-1">Selecciona servicio y estilista para ver los horarios disponibles.</p>
                )}
                {newForm.startTime && (
                  <p className="text-xs text-green-600 mt-1 font-medium">
                    Horario: {fmtTime12(newForm.startTime)} – {fmtTime12(newForm.endTime)}
                  </p>
                )}
              </div>

              {/* Notas */}
              <div>
                <label className="block text-xs font-semibold text-gray-500 mb-1">Notas</label>
                <textarea
                  value={newForm.notes}
                  onChange={e => setNewForm(f => ({ ...f, notes: e.target.value }))}
                  placeholder="Preferencias o indicaciones del cliente..."
                  rows={2}
                  className="w-full px-3 py-2 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-500 resize-none"
                />
              </div>
            </div>

            <div className="flex justify-end gap-3 px-5 pb-5">
              <button
                onClick={() => setShowNew(false)}
                className="px-4 py-2 text-sm font-semibold text-gray-600 hover:bg-gray-100 rounded-xl transition-colors"
              >
                Cancelar
              </button>
              <button
                onClick={createAppointment}
                disabled={creating || !newForm.guestName || !newForm.serviceId || !newForm.staffId || !newForm.date || !newForm.startTime}
                className="px-5 py-2 bg-primary-600 hover:bg-primary-500 disabled:opacity-50 text-white font-bold rounded-xl text-sm transition-colors"
              >
                {creating ? 'Guardando...' : 'Crear cita'}
              </button>
            </div>
          </div>
        </div>
      )}

      {showPackage && (
        <PackageBookingModal
          token={localStorage.getItem('admin_token') || ''}
          onClose={() => setShowPackage(false)}
          onCreated={(receiptNumber) => {
            setShowPackage(false);
            const token = localStorage.getItem('admin_token');
            if (token) load(token);
            setConfirmDialog({
              title: 'Reserva creada',
              message: receiptNumber
                ? <>La reserva de paquete fue registrada. Recibo <New>{receiptNumber}</New>.</>
                : 'La reserva de paquete fue registrada.',
              confirmLabel: 'Entendido',
              onConfirm: () => setConfirmDialog(null),
            });
          }}
        />
      )}
    </div>
  );
}
