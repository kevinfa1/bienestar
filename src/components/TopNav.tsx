import { Activity, BarChart3, Database, FlaskConical, Table2 } from 'lucide-react';
import { AppView } from '../types/telemetry';

interface TopNavProps {
  activeView: AppView;
  onSelectView: (view: AppView) => void;
  onOpenCalibration: () => void;
}

const NAV_ITEMS: Array<{ id: AppView; label: string; mobileLabel: string; icon: typeof Activity }> = [
  { id: 'cockpit', label: 'Cabina', mobileLabel: 'Cabina', icon: Activity },
  { id: 'analytics', label: 'Analítica OLS', mobileLabel: 'Analítica', icon: BarChart3 },
  { id: 'sheets', label: 'Google Sheets', mobileLabel: 'Sheets', icon: Table2 },
  { id: 'history', label: 'Historial', mobileLabel: 'Historial', icon: Database },
  { id: 'pilot', label: 'Piloto', mobileLabel: 'Piloto', icon: FlaskConical },
];

export function TopNav({ activeView, onSelectView, onOpenCalibration }: TopNavProps) {
  return (
    <>
      {/* Strict 3-zone Top Bar Contract (single row, 56px height) */}
      <header className="sticky top-0 z-40 h-14 bg-white/90 backdrop-blur-md border-b border-slate-200">
        <div className="max-w-7xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-8">
          {/* Zone 1: Single-line Brand Wordmark + Personal Guardabarranco KF Emblem */}
          <button
            type="button"
            onClick={() => onSelectView('cockpit')}
            className="flex items-center gap-2.5 text-base sm:text-lg font-semibold tracking-tight text-slate-900 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 rounded"
          >
            <img
              src="/assets/aistudio/guardabarranco_channel_avatar_lava_kf_v2_1795892457425_095415de.jpg"
              alt="Guardabarranco KF"
              referrerPolicy="no-referrer"
              className="w-7 h-7 rounded-full object-cover border border-slate-200 bg-slate-950 shrink-0"
            />
            <span>Pulso Somático</span>
          </button>

          {/* Zone 2: 4 clean single-line text nav links (Desktop) */}
          <nav
            aria-label="Navegación principal"
            className="hidden md:flex items-center gap-7 text-sm font-medium"
          >
            {NAV_ITEMS.map((item) => {
              const isActive = activeView === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectView(item.id)}
                  className={`py-1 whitespace-nowrap shrink-0 transition-colors border-b-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 ${
                    isActive
                      ? 'text-slate-900 border-sky-600'
                      : 'text-slate-500 border-transparent hover:text-slate-900'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: 1 Primary Action */}
          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={onOpenCalibration}
              className="px-4 py-2 min-h-[40px] text-xs sm:text-sm font-medium text-white bg-sky-600 hover:bg-sky-700 active:scale-[0.98] rounded-lg transition-all whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 focus-visible:ring-offset-2 focus-visible:ring-offset-white"
            >
              Calibrar día
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Bottom Tab Bar (Thumb Zone, compact 56px to stay strictly within <= 15% sticky height cap) */}
      <nav
        aria-label="Navegación móvil"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 h-14 bg-white/95 backdrop-blur-md border-t border-slate-200 grid grid-cols-5"
      >
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectView(item.id)}
              className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 transition-colors whitespace-nowrap ${
                isActive ? 'text-sky-600' : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              <Icon className="w-5 h-5" strokeWidth={isActive ? 2.25 : 1.75} />
              <span className="text-[11px] font-medium leading-none">{item.mobileLabel}</span>
            </button>
          );
        })}
      </nav>
    </>
  );
}
