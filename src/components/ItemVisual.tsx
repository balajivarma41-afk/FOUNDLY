import React, { useState } from 'react';
import {
  Backpack,
  CreditCard,
  EyeOff,
  Glasses,
  Headphones,
  KeyRound,
  Package,
  ShieldAlert,
  Umbrella,
  Wallet,
  Watch,
  CupSoda,
} from 'lucide-react';
import type { CaseFile } from '../types/foundly.ts';

interface ItemVisualProps {
  item: Pick<CaseFile, 'title' | 'category' | 'colors' | 'imageUrls' | 'sensitiveFlag' | 'sensitiveReason'>;
  className?: string;
  revealSensitive?: boolean;
}

function getCategoryIcon(category: string) {
  const c = category.toLowerCase();
  if (c.includes('bag')) return Backpack;
  if (c.includes('wallet')) return Wallet;
  if (c.includes('electronic') || c.includes('audio')) return Headphones;
  if (c.includes('watch')) return Watch;
  if (c.includes('key')) return KeyRound;
  if (c.includes('doc') || c.includes('id')) return CreditCard;
  if (c.includes('drink') || c.includes('bottle')) return CupSoda;
  if (c.includes('eye') || c.includes('glass')) return Glasses;
  if (c.includes('umbrella')) return Umbrella;
  return Package;
}

export const ItemVisual: React.FC<ItemVisualProps> = ({
  item,
  className = 'h-48 w-full',
  revealSensitive = false,
}) => {
  const [imgError, setImgError] = useState(false);
  const Icon = getCategoryIcon(item.category);
  const primaryImg = item.imageUrls?.[0];
  const shouldMask = item.sensitiveFlag && !revealSensitive;

  if (shouldMask) {
    return (
      <div
        className={`relative overflow-hidden bg-slate-900 dark:bg-[#0D1428] flex flex-col items-center justify-center p-5 text-center border-b border-slate-200/10 ${className}`}
      >
        {primaryImg && !imgError && (
          <img
            src={primaryImg}
            alt="Masked sensitive item"
            referrerPolicy="no-referrer"
            onError={() => setImgError(true)}
            className="absolute inset-0 w-full h-full object-cover blur-2xl opacity-30 scale-110 pointer-events-none"
          />
        )}
        <div className="relative z-10 flex flex-col items-center gap-2 max-w-[240px]">
          <div className="w-11 h-11 rounded-full bg-amber-500/15 border border-amber-400/40 flex items-center justify-center text-amber-400">
            <ShieldAlert className="w-5 h-5" />
          </div>
          <p className="text-xs font-semibold tracking-wide text-amber-300 flex items-center gap-1.5">
            <EyeOff className="w-3.5 h-3.5" />
            Privacy Guard Active
          </p>
          <p className="text-[11px] leading-snug text-slate-300">
            {item.sensitiveReason || 'Sensitive ID, bank card, or face hidden from public view.'}
          </p>
        </div>
      </div>
    );
  }

  if (primaryImg && !imgError) {
    return (
      <div className={`relative overflow-hidden bg-slate-900 ${className}`}>
        <img
          src={primaryImg}
          alt={item.title}
          referrerPolicy="no-referrer"
          onError={() => setImgError(true)}
          className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
        />
        <div className="absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-black/70 via-black/25 to-transparent pointer-events-none" />
      </div>
    );
  }

  return (
    <div
      className={`relative overflow-hidden bg-gradient-to-br from-slate-100 via-slate-50 to-amber-50/60 dark:from-[#121A32] dark:via-[#0F162B] dark:to-[#1B233F] flex flex-col items-center justify-center p-4 ${className}`}
    >
      <div
        className="absolute inset-0 opacity-20 dark:opacity-15 pointer-events-none"
        style={{
          backgroundImage: 'radial-gradient(circle at 25% 25%, #FFB020 1px, transparent 1px)',
          backgroundSize: '18px 18px',
        }}
      />
      <div className="relative z-10 w-12 h-12 rounded-xl bg-amber-500/12 dark:bg-amber-400/10 border border-amber-500/25 flex items-center justify-center text-amber-600 dark:text-amber-400 mb-2">
        <Icon className="w-6 h-6" />
      </div>
      <span className="relative z-10 text-xs font-medium text-slate-600 dark:text-slate-300 text-center line-clamp-1 max-w-[85%]">
        {item.category}
      </span>
      {item.colors?.length > 0 && (
        <span className="relative z-10 text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
          {item.colors.slice(0, 2).join(' · ')}
        </span>
      )}
    </div>
  );
};
