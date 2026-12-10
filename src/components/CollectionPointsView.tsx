import React, { useState } from 'react';
import { Building2, Clock, MapPin, Phone, Plus, Shield } from 'lucide-react';
import type { CollectionPoint } from '../types/foundly.ts';
import { LeafletMap } from './LeafletMap.tsx';

interface CollectionPointsViewProps {
  points: CollectionPoint[];
  isAdmin: boolean;
  onAddPoint: (point: CollectionPoint) => Promise<void>;
}

export const CollectionPointsView: React.FC<CollectionPointsViewProps> = ({
  points,
  isAdmin,
  onAddPoint,
}) => {
  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState('');
  const [type, setType] = useState<CollectionPoint['type']>('campus_hub');
  const [address, setAddress] = useState('');
  const [hours, setHours] = useState('08:00 – 20:00 Daily');
  const [contact, setContact] = useState('');
  const [lat, setLat] = useState(37.8712);
  const [lng, setLng] = useState(-122.2598);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !address.trim()) return;
    await onAddPoint({
      id: `cp-${Date.now().toString(36)}`,
      name: name.trim(),
      type,
      lat,
      lng,
      address: address.trim(),
      hours: hours.trim() || '09:00 – 18:00',
      contact: contact.trim() || 'Front Desk',
    });
    setName('');
    setAddress('');
    setContact('');
    setShowForm(false);
  };

  return (
    <div className="mx-auto max-w-[1400px] px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
            Trusted Collection Points
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Staffed CCTV desks, police booths, and partner safe-drop counters for zero-risk item handoffs.
          </p>
        </div>
        {isAdmin && (
          <button
            type="button"
            onClick={() => setShowForm((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400 cursor-pointer whitespace-nowrap self-start"
          >
            <Plus className="w-4 h-4" />
            {showForm ? 'Close Form' : 'Add Collection Point'}
          </button>
        )}
      </div>

      {isAdmin && showForm && (
        <form
          onSubmit={handleCreate}
          className="rounded-xl border border-amber-500/40 bg-white dark:bg-[#11192F] p-5 grid grid-cols-1 md:grid-cols-3 gap-4"
        >
          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1">Point Name</label>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., West Gate Security Kiosk"
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1020] px-3 py-2 text-sm text-slate-900 dark:text-white"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1">Facility Type</label>
            <select
              value={type}
              onChange={(e) => setType(e.target.value as CollectionPoint['type'])}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1020] px-3 py-2 text-sm text-slate-900 dark:text-white"
            >
              <option value="security_desk">Security Desk</option>
              <option value="police_station">Police Booth</option>
              <option value="campus_hub">Campus Hub</option>
              <option value="partner_shop">Partner Safe-Drop</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1">Address / Room</label>
            <input
              required
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="Building & Lobby Room"
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1020] px-3 py-2 text-sm text-slate-900 dark:text-white"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1">Operating Hours</label>
            <input
              value={hours}
              onChange={(e) => setHours(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1020] px-3 py-2 text-sm text-slate-900 dark:text-white"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1">Desk Contact</label>
            <input
              value={contact}
              onChange={(e) => setContact(e.target.value)}
              placeholder="Desk B / Ext. 4410"
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1020] px-3 py-2 text-sm text-slate-900 dark:text-white"
            />
          </div>
          <div className="flex items-end gap-2">
            <input
              type="number"
              step="0.0001"
              value={lat}
              onChange={(e) => setLat(Number(e.target.value))}
              className="w-1/2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1020] px-2.5 py-2 text-xs font-mono text-slate-900 dark:text-white"
            />
            <input
              type="number"
              step="0.0001"
              value={lng}
              onChange={(e) => setLng(Number(e.target.value))}
              className="w-1/2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1020] px-2.5 py-2 text-xs font-mono text-slate-900 dark:text-white"
            />
            <button
              type="submit"
              className="shrink-0 rounded-lg bg-amber-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400 cursor-pointer"
            >
              Save
            </button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7">
          <LeafletMap
            center={[37.8716, -122.261]}
            zoom={15}
            markers={points.map((p) => ({
              id: p.id,
              lat: p.lat,
              lng: p.lng,
              title: p.name,
              subtitle: `${p.address} · ${p.hours}`,
              tone: 'point',
            }))}
            className="h-[460px] w-full rounded-xl overflow-hidden"
          />
        </div>

        <div className="lg:col-span-5 space-y-3">
          {points.map((point) => (
            <div
              key={point.id}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11192F] p-4 space-y-2"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-[11px] font-mono text-amber-600 dark:text-amber-400 uppercase">
                    {point.type.replace('_', ' ')}
                  </p>
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-white mt-0.5">
                    {point.name}
                  </h2>
                </div>
                {point.type === 'security_desk' || point.type === 'police_station' ? (
                  <Shield className="w-4 h-4 text-emerald-500 shrink-0" />
                ) : (
                  <Building2 className="w-4 h-4 text-amber-500 shrink-0" />
                )}
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                {point.address}
              </p>
              <div className="flex flex-wrap items-center gap-4 text-xs text-slate-500 dark:text-slate-400 pt-1">
                <span className="inline-flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5" />
                  {point.hours}
                </span>
                <span className="inline-flex items-center gap-1">
                  <Phone className="w-3.5 h-3.5" />
                  {point.contact}
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
