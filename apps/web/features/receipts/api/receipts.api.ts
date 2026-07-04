// API de recibos (panel admin, cookie-based). El PDF se descarga con fetch crudo
// porque apiFetch asume JSON; el resto usa el cliente compartido.

import { apiFetch, type RequestOptions } from '@/shared/api/client';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';

export type ReceiptStatus = 'pending' | 'partial' | 'paid' | 'cancelled';
export type PaymentMethod = 'cash' | 'yape' | 'plin' | 'transfer' | 'culqi';

export interface ReceiptItem {
  description: string;
  qty: number;
  unitPen: number;
  amountPen: number;
}

export interface ReceiptPayment {
  id: string;
  amountPen: number;
  method: string;
  paidAt: string;
  note: string | null;
  proofImageUrl: string | null;
  registeredBy: string | null;
  createdAt: string;
}

export interface Receipt {
  id: string;
  receiptNumber: string;
  customerId: string | null;
  customerName: string;
  customerEmail: string | null;
  customerPhone: string | null;
  title: string | null;
  totalPen: number;
  paidPen: number;
  balancePen: number;
  status: ReceiptStatus;
  bookingGroupId: string | null;
  packageId: string | null;
  notes: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
  items: ReceiptItem[];
  payments: ReceiptPayment[];
}

export interface CrearReciboInput {
  customerName: string;
  customerEmail?: string | null;
  customerPhone?: string | null;
  customerId?: string | null;
  title?: string | null;
  items: ReceiptItem[];
  bookingGroupId?: string | null;
  packageId?: string | null;
  notes?: string | null;
  payments?: { amountPen: number; method: PaymentMethod; paidAt?: string | null; note?: string | null }[];
}

export interface NuevoPagoInput {
  amountPen: number;
  method: PaymentMethod;
  paidAt?: string | null;
  note?: string | null;
}

// Datos del contrato (los ingresa el admin). Fechas 'YYYY-MM-DD', hora 'HH:mm' —
// mismo contrato de formato que el DateTimePicker. Se persisten (ver SavedContract).
export interface ContractData {
  clienteDni?: string | null;
  serviceDate?: string | null;
  serviceTime?: string | null;
  location?: string | null;
  dueDate?: string | null;
  extraTerms?: string | null;
}

// Contrato ya guardado (persistido, ligado al recibo).
export interface SavedContract extends ContractData {
  id: string;
  contractNumber: string;
  receiptId: string;
  lastSentAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface BookingDeposit {
  totalPen: number;
  depositPen: number;
  paidPen: number;
  balancePen: number;
  status: string;
  receiptNumber: string | null;
  method: string | null;
  paidAt: string | null;
}

export interface CustomerBooking {
  bookingGroupId: string;
  packageId: string | null;
  isPackage: boolean;
  date: string;
  label: string;
  total: number;
  status: string;
  items: { description: string; amountPen: number }[];
  deposit: BookingDeposit | null;
}

export interface BookingScheduleItem {
  serviceName: string;
  date: string;       // 'YYYY-MM-DD'
  startTime: string;  // 'HH:mm'
  endTime: string;
  atHome: boolean;
  address: string | null;
  district: string | null;
  isTrial: boolean;
}

// Detalle de la reserva vinculada — fechas reales de las citas (día central + prueba).
export interface BookingDetail {
  bookingGroupId: string;
  isPackage: boolean;
  packageName: string | null;
  eventTypeName: string | null;
  centralDate: string | null;
  centralTime: string | null;
  atHome: boolean;
  locationLabel: string;
  appointments: BookingScheduleItem[];
  trials: { serviceName: string; date: string; startTime: string }[];
}

const mut = (method: 'POST', body?: unknown): RequestOptions => ({ method, body, admin: true });
const get = (): RequestOptions => ({ admin: true });

// Cabeceras de auth admin para los fetch CRUDOS (PDF blob). Espeja la lógica de
// apiFetch: Bearer del JWT (localStorage) o, en su defecto, X-CSRF-Token de cookie.
function adminHeaders(withJson: boolean): Record<string, string> {
  const h: Record<string, string> = {};
  if (withJson) h['Content-Type'] = 'application/json';
  if (typeof window !== 'undefined') {
    const jwt = window.localStorage.getItem('admin_token');
    if (jwt && jwt !== 'cookie-session') h['Authorization'] = `Bearer ${jwt}`;
    const m = document.cookie.match(/(?:^|;\s*)admin_csrf=([^;]+)/);
    if (m) h['X-CSRF-Token'] = decodeURIComponent(m[1]);
  }
  return h;
}

export const receiptsApi = {
  list: (params?: { status?: string; q?: string }) => {
    const qs = new URLSearchParams();
    if (params?.status) qs.set('status', params.status);
    if (params?.q) qs.set('q', params.q);
    const s = qs.toString();
    return apiFetch<Receipt[]>(`/admin/receipts${s ? `?${s}` : ''}`, get());
  },
  get: (id: string) => apiFetch<Receipt>(`/admin/receipts/${encodeURIComponent(id)}`, get()),
  bookingDetail: (id: string) =>
    apiFetch<BookingDetail | null>(`/admin/receipts/${encodeURIComponent(id)}/booking-detail`, get()),
  customerBookings: (params: { customerId?: string | null; phone?: string | null }) => {
    const qs = new URLSearchParams();
    if (params.customerId) qs.set('customerId', params.customerId);
    if (params.phone) qs.set('phone', params.phone);
    return apiFetch<CustomerBooking[]>(`/admin/receipts/customer-bookings?${qs.toString()}`, get());
  },
  create: (data: CrearReciboInput) => apiFetch<Receipt>('/admin/receipts', mut('POST', data)),
  addPayment: (id: string, data: NuevoPagoInput) =>
    apiFetch<Receipt>(`/admin/receipts/${encodeURIComponent(id)}/payments`, mut('POST', data)),
  cancel: (id: string) => apiFetch<Receipt>(`/admin/receipts/${encodeURIComponent(id)}/cancel`, mut('POST')),
  sendEmail: (id: string) =>
    apiFetch<{ sent: true; email: string }>(`/admin/receipts/${encodeURIComponent(id)}/send-email`, mut('POST')),
  // PDF: fetch crudo con cookies → Blob (apiFetch asume JSON).
  pdfBlob: async (id: string): Promise<Blob> => {
    const res = await fetch(`${API_URL}/api/admin/receipts/${encodeURIComponent(id)}/pdf`, {
      credentials: 'include',
      cache: 'no-store',
    });
    if (!res.ok) throw new Error('No se pudo generar el PDF');
    return res.blob();
  },
  // Contrato persistido del recibo (para prellenar). null si aún no se ha guardado.
  getContract: (id: string) =>
    apiFetch<SavedContract | null>(`/admin/receipts/${encodeURIComponent(id)}/contract`, get()),
  // Guardar (upsert) los datos del contrato sin generar PDF ni enviar.
  saveContract: (id: string, contract: ContractData) =>
    apiFetch<SavedContract>(`/admin/receipts/${encodeURIComponent(id)}/contract`, mut('POST', contract)),
  // Contrato de servicio — enviar por correo con PDF adjunto.
  sendContractEmail: (id: string, contract: ContractData) =>
    apiFetch<{ sent: true; email: string }>(`/admin/receipts/${encodeURIComponent(id)}/contract/send-email`, mut('POST', contract)),
  // Contrato PDF: POST (los datos del contrato van en el body) → Blob.
  contractPdfBlob: async (id: string, contract: ContractData): Promise<Blob> => {
    const res = await fetch(`${API_URL}/api/admin/receipts/${encodeURIComponent(id)}/contract/pdf`, {
      method: 'POST',
      credentials: 'include',
      cache: 'no-store',
      headers: adminHeaders(true),
      body: JSON.stringify(contract),
    });
    if (!res.ok) throw new Error('No se pudo generar el contrato');
    return res.blob();
  },
};

export type ReceiptsApi = typeof receiptsApi;
