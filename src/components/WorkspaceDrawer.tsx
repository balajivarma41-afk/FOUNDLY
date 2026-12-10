import React from 'react';
import {
  Award,
  Bell,
  Globe,
  LogIn,
  LogOut,
  Moon,
  ShieldCheck,
  Sun,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import type { AppNotification, LanguageCode, UserProfile } from '../types/foundly.ts';
import { PWAInstallButton } from './PWAInstallButton.tsx';

interface WorkspaceDrawerProps {
  open: boolean;
  onClose: () => void;
  firebaseUser: User | null;
  profile: UserProfile;
  notifications: AppNotification[];
  darkMode: boolean;
  soundEnabled: boolean;
  lang: LanguageCode;
  onToggleDarkMode: () => void;
  onToggleSound: () => void;
  onChangeLang: (lang: LanguageCode) => void;
  onSignIn: () => void;
  onSignOut: () => void;
  onSelectNotification: (notif: AppNotification) => void;
  onMarkAllRead: () => void;
}

export const WorkspaceDrawer: React.FC<WorkspaceDrawerProps> = ({
  open,
  onClose,
  firebaseUser,
  profile,
  notifications,
  darkMode,
  soundEnabled,
  lang,
  onToggleDarkMode,
  onToggleSound,
  onChangeLang,
  onSignIn,
  onSignOut,
  onSelectNotification,
  onMarkAllRead,
}) => {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/60 backdrop-blur-xs">
      <div className="w-full max-w-md bg-white dark:bg-[#0E1529] border-l border-slate-200 dark:border-slate-800 h-full flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
            Profile, Alerts &amp; Settings
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
            aria-label="Close drawer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-6">
          {/* Account & Karma Profile */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#121B33] p-4 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                  {firebaseUser?.displayName || profile.displayName}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                  {firebaseUser?.email || 'Sign in with Google to report items & verify claims'}
                </p>
              </div>
              {firebaseUser ? (
                <button
                  type="button"
                  onClick={onSignOut}
                  className="shrink-0 inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-amber-500 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Sign Out
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onSignIn}
                  className="shrink-0 inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-amber-400 cursor-pointer"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  Google Sign-In
                </button>
              )}
            </div>

            <div className="grid grid-cols-3 gap-2 pt-3 border-t border-slate-200 dark:border-slate-800 text-center">
              <div>
                <p className="text-[11px] text-slate-500">Karma</p>
                <p className="font-mono text-base font-bold text-amber-600 dark:text-amber-400 tabular-nums">
                  {profile.karma}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-slate-500">Returned</p>
                <p className="font-mono text-base font-bold text-slate-900 dark:text-white tabular-nums">
                  {profile.itemsReturned}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-slate-500">Trust</p>
                <p className="font-mono text-base font-bold text-emerald-500 tabular-nums">
                  {profile.trustScore}%
                </p>
              </div>
            </div>

            {profile.badges.length > 0 && (
              <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                <Award className="w-4 h-4 text-amber-500 shrink-0" />
                <span>Badges: {profile.badges.join(' · ')}</span>
              </div>
            )}
          </section>

          {/* Preferences */}
          <section className="space-y-3">
            <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Preferences &amp; Accessibility
            </h3>

            <div className="flex items-center justify-between py-2 border-b border-slate-100 dark:border-slate-800">
              <span className="text-sm text-slate-800 dark:text-slate-200 flex items-center gap-2">
                {darkMode ? <Moon className="w-4 h-4 text-amber-400" /> : <Sun className="w-4 h-4 text-amber-500" />}
                Appearance
              </span>
              <button
                type="button"
                onClick={onToggleDarkMode}
                className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:border-amber-500 cursor-pointer"
              >
                {darkMode ? 'Dark Noir' : 'Light Mode'}
              </button>
            </div>

            <div className="flex items-center justify-between py-2 border-b border-slate-100 dark:border-slate-800">
              <span className="text-sm text-slate-800 dark:text-slate-200 flex items-center gap-2">
                <Globe className="w-4 h-4 text-amber-500" />
                Language (EN / HI / TE)
              </span>
              <select
                value={lang}
                onChange={(e) => onChangeLang(e.target.value as LanguageCode)}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1020] px-2.5 py-1.5 text-xs font-semibold text-slate-900 dark:text-white"
              >
                <option value="en">English</option>
                <option value="hi">हिन्दी</option>
                <option value="te">తెలుగు</option>
              </select>
            </div>

            <div className="flex items-center justify-between py-2 border-b border-slate-100 dark:border-slate-800">
              <span className="text-sm text-slate-800 dark:text-slate-200 flex items-center gap-2">
                {soundEnabled ? <Volume2 className="w-4 h-4 text-amber-500" /> : <VolumeX className="w-4 h-4 text-slate-400" />}
                Match Ping Audio
              </span>
              <button
                type="button"
                onClick={onToggleSound}
                className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:border-amber-500 cursor-pointer"
              >
                {soundEnabled ? 'On' : 'Muted'}
              </button>
            </div>

            <div className="pt-1 flex items-center justify-between">
              <span className="text-xs text-slate-500">Install Foundly PWA</span>
              <PWAInstallButton />
            </div>
          </section>

          {/* Notification Center */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                <Bell className="w-3.5 h-3.5 text-amber-500" />
                Notifications ({notifications.filter((n) => !n.read).length} unread)
              </h3>
              <button
                type="button"
                onClick={onMarkAllRead}
                className="text-xs text-amber-600 dark:text-amber-400 hover:underline cursor-pointer"
              >
                Mark all read
              </button>
            </div>

            <div className="space-y-2.5">
              {notifications.length === 0 ? (
                <p className="text-xs text-slate-500 py-4 text-center">No notifications yet.</p>
              ) : (
                notifications.map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => onSelectNotification(n)}
                    className={`w-full text-left rounded-lg border p-3.5 transition-colors cursor-pointer ${
                      n.read
                        ? 'border-slate-200 dark:border-slate-800 bg-transparent opacity-80'
                        : 'border-amber-500/40 bg-amber-500/5'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-semibold text-slate-900 dark:text-white">{n.title}</p>
                      <span className="font-mono text-[10px] text-slate-500 shrink-0">
                        {new Date(n.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                      {n.body}
                    </p>
                  </button>
                ))
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};

export const PrivacyPolicyModal: React.FC<{ open: boolean; onClose: () => void }> = ({
  open,
  onClose,
}) => {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="max-w-lg w-full rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11192F] p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-amber-500" />
            Foundly Privacy &amp; AI Ethics Policy
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="space-y-3 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
          <p>
            <strong>1. Secret-Detail Vault Isolation:</strong> Hidden verification traits (bag contents, scratches, lock-screen clues, serial fragments) are stored exclusively server-side in a locked vault and are never returned to browsers or leaked in match explanations.
          </p>
          <p>
            <strong>2. Privacy Guard Vision:</strong> Uploaded images containing human faces, student IDs, passports, or payment cards are automatically flagged and masked before public listing.
          </p>
          <p>
            <strong>3. Zero Direct Contact Exposure:</strong> Owners and finders never see each other&apos;s phone numbers, email addresses, or home addresses. All exchanges happen through verified public Collection Points with one-time QR codes and 6-digit PINs.
          </p>
          <p>
            <strong>4. AI Transparency:</strong> Detective Foundly provides explainable confidence scores and evidence logs as decision support; human owners and finders always retain final control.
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="w-full rounded-lg bg-amber-500 py-2 text-sm font-semibold text-slate-950 hover:bg-amber-400 cursor-pointer"
        >
          Close Policy
        </button>
      </div>
    </div>
  );
};
