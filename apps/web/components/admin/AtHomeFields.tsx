'use client';

import { Home, Car, Check } from 'lucide-react';
import { LIMA_DISTRICTS } from '@/lib/districts';

export type AtHomeValue = {
  atHome: boolean;
  address: string;
  district: string;
  clientPickup: boolean;
};

/**
 * Selector de LUGAR de la cita para el admin (tema claro). Réplica de las opciones
 * de la web: toggle "A domicilio" + dirección (texto libre) + distrito + "yo recojo
 * a la estilista". Aquí el recargo es SOLO informativo: no cambia precios.
 *
 * Se usa tanto en el alta de reserva de paquete como en la edición de una cita.
 */
export default function AtHomeFields({
  value,
  onChange,
  pickupDistricts = [],
}: {
  value: AtHomeValue;
  onChange: (v: AtHomeValue) => void;
  pickupDistricts?: string[];
}) {
  const set = (patch: Partial<AtHomeValue>) => onChange({ ...value, ...patch });
  const pickupAllowed = value.atHome && pickupDistricts.includes(value.district);

  return (
    <div className="rounded-xl border border-gray-200 overflow-hidden">
      {/* Toggle A domicilio */}
      <button
        type="button"
        onClick={() => set({ atHome: !value.atHome })}
        aria-pressed={value.atHome}
        className={`w-full flex items-center justify-between gap-3 p-3.5 transition-colors ${
          value.atHome ? 'bg-blue-50' : 'bg-white hover:bg-gray-50'
        }`}
      >
        <span className="flex items-center gap-2.5 min-w-0">
          <span className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${value.atHome ? 'bg-blue-100' : 'bg-gray-100'}`}>
            <Home className={`w-5 h-5 ${value.atHome ? 'text-blue-600' : 'text-gray-400'}`} />
          </span>
          <span className="text-left min-w-0">
            <span className="block text-sm font-semibold text-gray-800">A domicilio / lugar del evento</span>
            <span className="block text-[11px] text-gray-400">La estilista se traslada a la dirección del cliente.</span>
          </span>
        </span>
        <span className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 ${value.atHome ? 'bg-blue-600' : 'border-2 border-gray-300'}`}>
          {value.atHome && <Check className="w-3 h-3 text-white" />}
        </span>
      </button>

      {value.atHome && (
        <div className="p-3.5 pt-0 space-y-3 bg-blue-50/40">
          <div>
            <label className="block text-xs font-semibold text-gray-500 mb-1">Dirección / lugar *</label>
            <input
              type="text"
              value={value.address}
              onChange={(e) => set({ address: e.target.value })}
              placeholder="Ej. Sarapampa (antes del puente), Av. Principal 123…"
              className="w-full px-3 py-2 border border-gray-200 rounded-xl text-sm bg-white focus:outline-none focus:ring-2 focus:ring-pink-400"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-500 mb-1">Distrito</label>
            <select
              value={value.district}
              onChange={(e) => set({ district: e.target.value, clientPickup: false })}
              className="w-full px-3 py-2 border border-gray-200 rounded-xl text-sm bg-white focus:outline-none focus:ring-2 focus:ring-pink-400"
            >
              {LIMA_DISTRICTS.map((d) => (
                <option key={d} value={d}>{d}</option>
              ))}
            </select>
          </div>

          {/* El cliente recoge a la estilista (sin recargo) — solo en distritos habilitados */}
          {pickupAllowed && (
            <button
              type="button"
              onClick={() => set({ clientPickup: !value.clientPickup })}
              aria-pressed={value.clientPickup}
              className={`w-full flex items-center justify-between gap-3 p-3 rounded-xl transition-colors ${
                value.clientPickup ? 'bg-emerald-50 border-2 border-emerald-300' : 'bg-white border border-gray-200 hover:bg-gray-50'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <span className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${value.clientPickup ? 'bg-emerald-100' : 'bg-gray-100'}`}>
                  <Car className={`w-4 h-4 ${value.clientPickup ? 'text-emerald-600' : 'text-gray-400'}`} />
                </span>
                <span className="text-left text-sm font-medium text-gray-700">
                  Yo recojo a la estilista <span className="text-emerald-600">(sin recargo)</span>
                </span>
              </span>
              <span className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 ${value.clientPickup ? 'bg-emerald-500' : 'border-2 border-gray-300'}`}>
                {value.clientPickup && <Check className="w-3 h-3 text-white" />}
              </span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
