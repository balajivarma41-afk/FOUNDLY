import React, { useEffect, useRef, useState } from 'react';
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
  const [hours, setHours] = useState('');
  const [contact, setContact] = useState('');
  const [latitude, setLatitude] = useState('');
  const [longitude, setLongitude] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const pointId = useRef<string | undefined>(undefined);
  const formToggle = useRef<HTMLButtonElement>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  const saveError = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (showForm) nameInput.current?.focus();
  }, [showForm]);

  useEffect(() => {
    if (error) saveError.current?.focus();
  }, [error]);

  const handleCreate = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;
    const details = { name: name.trim(), address: address.trim(), hours: hours.trim(), contact: contact.trim() };
    const shortField = [
      ['point name', details.name],
      ['address or room', details.address],
      ['operating hours', details.hours],
      ['desk contact', details.contact],
    ].find(([, value]) => value.length < 2)?.[0];
    if (shortField) {
      setError(`Enter at least 2 characters for ${shortField}.`);
      return;
    }
    const lat = Number(latitude);
    const lng = Number(longitude);
    if (!latitude || !longitude || !(Math.abs(lat) <= 90 && Math.abs(lng) <= 180)) {
      setError('Enter a latitude from −90 to 90 and a longitude from −180 to 180.');
      return;
    }

    setSaving(true);
    setError('');
    try {
      pointId.current ??= crypto.randomUUID();
      await onAddPoint({ id: pointId.current, type, lat, lng, ...details });
      pointId.current = undefined;
      setName('');
      setType('campus_hub');
      setAddress('');
      setHours('');
      setContact('');
      setLatitude('');
      setLongitude('');
      setShowForm(false);
      formToggle.current?.focus();
    } catch {
      setError('Could not save the collection point. Your entries are still here. Try saving again.');
    } finally {
      setSaving(false);
    }
  };

  const field = 'w-full rounded-lg border border-slate-400 dark:border-slate-600 bg-slate-50 dark:bg-[#0B1020] px-3 py-2 text-sm text-slate-900 dark:text-white';
  const label = 'block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1';

  return (
    <div className="mx-auto max-w-[1400px] px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
            Trusted Collection Points
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Staffed public desks, police booths, and partner counters for item handoffs.
          </p>
        </div>
        {isAdmin && (
          <button
            type="button"
            ref={formToggle}
            onClick={() => {
              if (saving) return;
              setError('');
              setShowForm((previous) => !previous);
            }}
            aria-expanded={showForm}
            aria-controls="collection-point-form"
            aria-disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400 cursor-pointer whitespace-nowrap self-start"
          >
            <Plus className="w-4 h-4" />
            {showForm ? 'Close form' : 'Add Collection Point'}
          </button>
        )}
      </div>

      {isAdmin && (
        <div id="collection-point-form" hidden={!showForm}>
          <form
            aria-labelledby="collection-point-form-title"
            onSubmit={(event) => void handleCreate(event)}
            className="rounded-xl border border-amber-500/40 bg-white dark:bg-[#11192F] p-5 space-y-4"
          >
            <h2 id="collection-point-form-title" className="font-display font-semibold">New collection point</h2>
            {error && (
              <p ref={saveError} tabIndex={-1} className="scroll-mt-24 text-sm text-red-700 dark:text-red-300">{error}</p>
            )}
            <fieldset disabled={saving} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <div>
                <label htmlFor="point-name" className={label}>Point name</label>
                <input id="point-name" ref={nameInput} required minLength={2} maxLength={120}
                  value={name} onChange={(event) => setName(event.target.value)}
                  placeholder="e.g., West Gate Security Kiosk" className={field} />
              </div>
              <div>
                <label htmlFor="point-type" className={label}>Facility type</label>
                <select id="point-type" value={type}
                  onChange={(event) => setType(event.target.value as CollectionPoint['type'])} className={field}>
                  <option value="security_desk">Security desk</option>
                  <option value="police_station">Police booth</option>
                  <option value="campus_hub">Campus hub</option>
                  <option value="partner_shop">Partner safe-drop</option>
                </select>
              </div>
              <div>
                <label htmlFor="point-address" className={label}>Address or room</label>
                <input id="point-address" required minLength={2} maxLength={240}
                  value={address} onChange={(event) => setAddress(event.target.value)} className={field} />
              </div>
              <div>
                <label htmlFor="point-hours" className={label}>Operating hours</label>
                <input id="point-hours" required minLength={2} maxLength={120}
                  value={hours} onChange={(event) => setHours(event.target.value)} className={field} />
              </div>
              <div>
                <label htmlFor="point-contact" className={label}>Desk contact</label>
                <input id="point-contact" required minLength={2} maxLength={120}
                  value={contact} onChange={(event) => setContact(event.target.value)}
                  placeholder="e.g., Desk B, extension 4410" className={field} />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label htmlFor="point-latitude" className={label}>Latitude</label>
                  <input id="point-latitude" type="number" inputMode="decimal" step="any" min={-90} max={90}
                    required value={latitude} onChange={(event) => setLatitude(event.target.value)} className={field} />
                </div>
                <div>
                  <label htmlFor="point-longitude" className={label}>Longitude</label>
                  <input id="point-longitude" type="number" inputMode="decimal" step="any" min={-180} max={180}
                    required value={longitude} onChange={(event) => setLongitude(event.target.value)} className={field} />
                </div>
              </div>
            </fieldset>
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="submit"
                aria-disabled={saving}
                className="rounded-lg bg-amber-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-amber-400 aria-disabled:opacity-60 cursor-pointer"
              >
                Save collection point
              </button>
              <p role="status" className="text-sm">{saving ? 'Saving collection point…' : ''}</p>
            </div>
          </form>
        </div>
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
                  <p className="text-[11px] font-mono text-amber-800 dark:text-amber-400 uppercase">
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
