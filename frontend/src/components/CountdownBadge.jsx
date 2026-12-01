import React from 'react';
import { Clock, Flame } from 'lucide-react';
import { formatCountdown, getExpiryUrgency, getRemainingSeconds } from '../utils/format';

export default function CountdownBadge({ expiryTime, nowMs, compact = false }) {
  const remaining = getRemainingSeconds(expiryTime, nowMs);
  const urgency = getExpiryUrgency(remaining);

  const config = {
    normal: {
      wrapper: 'bg-eco-50 text-eco-800 border-eco-200',
      label: 'Còn hạn',
      Icon: Clock,
    },
    warning: {
      wrapper: 'bg-urgent-50 text-urgent-700 border-amber-300',
      label: 'Cận hạn',
      Icon: Flame,
    },
    critical: {
      wrapper: 'bg-crimson-50 text-crimson-700 border-crimson-300 animate-pulse-urgent',
      label: 'Nguy cấp',
      Icon: Flame,
    },
    expired: {
      wrapper: 'bg-slate-100 text-slate-500 border-slate-200',
      label: 'Đã hết hạn',
      Icon: Clock,
    },
  }[urgency];

  const { Icon } = config;

  return (
    <div
      className={`inline-flex items-center gap-1.5 rounded-xl border font-semibold ${config.wrapper} ${
        compact ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1 text-xs'
      }`}
    >
      <Icon className={compact ? 'h-3 w-3 shrink-0' : 'h-3.5 w-3.5 shrink-0'} />
      <span className="tabular-nums font-bold">
        {remaining > 0 ? formatCountdown(remaining) : '00:00:00'}
      </span>
      {!compact && <span className="opacity-80">· {config.label}</span>}
    </div>
  );
}
