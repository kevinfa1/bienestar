import { Clock, FastForward, RotateCcw } from 'lucide-react';
import { BasalDrainConfig, DailyBaseline, LiveTelemetrySnapshot } from '../types/telemetry';
import { formatTimeHHMM } from '../lib/energyMath';

interface TelemetryHeroProps {
  snapshot: LiveTelemetrySnapshot;
  baseline: DailyBaseline;
  basalConfig: BasalDrainConfig;
  onTimeWarp: (deltaMinutes: number) => void;
  onResetTimeWarp: () => void;
}

const POWER_MODE_LABELS: Record<LiveTelemetrySnapshot['powerMode'], string> = {
  TURBO: 'Modo Turbo',
  SCRIPTED: 'Modo Guiado',
  EMBODIED: 'Modo Corporal',
  SAFE_MODE: 'Modo Seguro',
};

export function TelemetryHero({
  snapshot,
  baseline,
  basalConfig,
  onTimeWarp,
  onResetTimeWarp,
}: TelemetryHeroProps) {
  const isRed = snapshot.zone === 'RED_LINE';
  const isAmber = snapshot.zone === 'YELLOW_WARNING';

  const statusGlyph = isRed ? '✖' : isAmber ? '▲' : '●';
  const statusLabel = isRed
    ? 'Línea roja activa'
    : isAmber
    ? 'Alerta amarilla'
    : 'Estado nominal';

  const accentTextClass = isRed
    ? 'text-rose-600'
    : isAmber
    ? 'text-amber-600'
    : 'text-sky-700';

  const barColorClass = isRed
    ? 'bg-rose-600'
    : isAmber
    ? 'bg-amber-500'
    : 'bg-sky-600';

  const bufferPrefix = snapshot.bufferAboveRedLine >= 0 ? '+' : '';
  const combinedHourlyRate = (
    snapshot.currentHourlyBasalRate + snapshot.currentHourlyParasiticRate
  ).toFixed(2);

  return (
    <section
      aria-label="Telemetría principal y contador de vigilia"
      className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-6"
    >
      {/* Top Status & Operational Context Line (Clean unboxed metadata with middle dots) */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm">
          <span className={`font-semibold ${accentTextClass}`}>
            {statusGlyph} {statusLabel}
          </span>
          <span className="text-slate-300" aria-hidden="true">
            ·
          </span>
          <span className="text-slate-800 font-medium">
            {POWER_MODE_LABELS[snapshot.powerMode]}
          </span>
          <span className="text-slate-300" aria-hidden="true">
            ·
          </span>
          <span className="text-slate-500">
            Despertar{' '}
            <span className="tabular-telemetry text-slate-800 font-medium">
              {formatTimeHHMM(baseline.wakeTimestamp)}
            </span>
          </span>
          {baseline.timeWarpOffsetMin > 0 && (
            <>
              <span className="text-slate-300" aria-hidden="true">
                ·
              </span>
              <span className="text-amber-700 tabular-telemetry text-xs font-medium">
                Reloj simulado +{(baseline.timeWarpOffsetMin / 60).toFixed(1)} h
              </span>
            </>
          )}
        </div>

        <div className="text-xs text-slate-500 tabular-telemetry">
          Línea roja {basalConfig.redLinePct}% · Meta {baseline.targetMaxBlocks} bloques
        </div>
      </div>

      {/* Contingency Banner if B0 < 75% (Hairline border + soft amber tint, NO border-l-4) */}
      {snapshot.contingencyMode && (
        <div className="bg-amber-50 border border-amber-200 rounded-lg px-4 py-3 text-sm text-amber-950 flex flex-wrap items-center justify-between gap-2">
          <div>
            <span className="font-semibold text-amber-800">▲ Modo Contingencia activo</span>
            <span className="text-amber-900/90 ml-2">
              Batería inicial B0 ({baseline.startBatteryB0.toFixed(1)}%) por debajo de 75%. Limita el día a máximo {baseline.targetMaxBlocks} bloques profundos y prioriza NSDR.
            </span>
          </div>
        </div>
      )}

      {/* Dominant Focal Grid: Battery Gauge + Live Awake Basal Counter */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-stretch">
        {/* Left: Absolute Battery Reserve */}
        <div className="md:col-span-6 flex flex-col justify-between space-y-4">
          <div>
            <p className="text-xs font-medium text-slate-500 mb-1">Reserva cognitiva actual</p>
            <div className="flex items-baseline gap-2">
              <span className={`text-5xl sm:text-6xl font-bold tracking-tight tabular-telemetry ${accentTextClass}`}>
                {snapshot.currentBattery.toFixed(1)}
              </span>
              <span className="text-lg font-mono text-slate-400">%</span>
            </div>
            <p className="mt-2 text-sm text-slate-600">
              Margen sobre Línea Roja ({basalConfig.redLinePct}%):{' '}
              <span
                className={`tabular-telemetry font-semibold ${
                  snapshot.bufferAboveRedLine >= 5
                    ? 'text-emerald-700'
                    : snapshot.bufferAboveRedLine >= 0
                    ? 'text-amber-700'
                    : 'text-rose-600'
                }`}
              >
                {bufferPrefix}
                {snapshot.bufferAboveRedLine.toFixed(1)}%
              </span>
            </p>
          </div>

          {/* Calibrated Horizontal Telemetry Gauge with 45% Red Line & 50% Yellow Marker */}
          <div className="space-y-2">
            <div className="relative h-3.5 w-full bg-slate-100 rounded-md overflow-hidden border border-slate-200">
              {/* 45% Red Line marker */}
              <div
                className="absolute top-0 bottom-0 w-0.5 bg-rose-500 z-10"
                style={{ left: `${basalConfig.redLinePct}%` }}
                title={`Línea roja ${basalConfig.redLinePct}%`}
              />
              {/* 50% Yellow Warning marker */}
              <div
                className="absolute top-0 bottom-0 w-0.5 bg-amber-500/80 z-10"
                style={{ left: `${basalConfig.yellowLinePct}%` }}
                title={`Alerta amarilla ${basalConfig.yellowLinePct}%`}
              />
              <div
                className={`h-full transition-all duration-300 ${barColorClass}`}
                style={{ width: `${Math.max(2, Math.min(100, snapshot.currentBattery))}%` }}
              />
            </div>
            <div className="flex justify-between text-[11px] tabular-telemetry text-slate-500">
              <span>0%</span>
              <span className="text-rose-600 font-medium">45% Línea roja</span>
              <span className="text-amber-700 font-medium">50% Aviso</span>
              <span>100%</span>
            </div>
          </div>
        </div>

        {/* Right: Live Awake-Time Counter & Progressive Basal Drain */}
        <div className="md:col-span-6 md:border-l md:border-slate-200 md:pl-6 flex flex-col justify-between space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-medium text-slate-500 mb-1 flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-slate-400" />
                Tiempo despierto en vivo
              </p>
              <div className="text-4xl sm:text-5xl font-semibold tracking-tight tabular-telemetry text-slate-900">
                {snapshot.awakeFormatted}
              </div>
              <p className="mt-1.5 text-xs text-slate-500">
                Tasa basal activa:{' '}
                <span
                  className={`tabular-telemetry font-semibold ${
                    snapshot.isAcceleratedFatigue ? 'text-amber-700' : 'text-sky-700'
                  }`}
                >
                  -{combinedHourlyRate}%/h
                </span>{' '}
                {snapshot.isAcceleratedFatigue ? (
                  <span className="text-amber-700 font-medium">
                    (aceleración activa &gt; {basalConfig.thresholdHours}h)
                  </span>
                ) : (
                  <span>
                    (acelera a las {basalConfig.thresholdHours}h)
                  </span>
                )}
              </p>
            </div>
          </div>

          {/* Pilot Fast-Forward Controls (for testing progressive basal fatigue live) */}
          <div className="pt-2.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-slate-500">Simular avance de vigilia:</span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => onTimeWarp(60)}
                className="px-2.5 py-1.5 min-h-[36px] text-xs font-medium tabular-telemetry text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-md transition-colors whitespace-nowrap"
              >
                +1h
              </button>
              <button
                type="button"
                onClick={() => onTimeWarp(180)}
                className="px-2.5 py-1.5 min-h-[36px] text-xs font-medium tabular-telemetry text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-md transition-colors whitespace-nowrap flex items-center gap-1"
              >
                <FastForward className="w-3 h-3 text-sky-600" />
                +3h
              </button>
              {baseline.timeWarpOffsetMin > 0 && (
                <button
                  type="button"
                  onClick={onResetTimeWarp}
                  title="Volver a la hora real"
                  className="px-2.5 py-1.5 min-h-[36px] text-xs font-medium text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded-md transition-colors whitespace-nowrap flex items-center gap-1"
                >
                  <RotateCcw className="w-3 h-3" />
                  Real
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Transparent Metabolic Waterfall (4-column hairline breakdown) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-4 border-t border-slate-200">
        <div>
          <p className="text-xs text-slate-500">Inicio calibrado (B0)</p>
          <p className="mt-0.5 text-lg font-semibold tabular-telemetry text-slate-900">
            {snapshot.startBatteryB0.toFixed(1)}%
          </p>
        </div>
        <div>
          <p className="text-xs text-slate-500">Drenaje basal ({snapshot.awakeHours.toFixed(1)}h)</p>
          <p className="mt-0.5 text-lg font-semibold tabular-telemetry text-amber-700">
            -{snapshot.basalDrainPct.toFixed(1)}%
          </p>
        </div>
        <div>
          <p className="text-xs text-slate-500">Carga parasitaria</p>
          <p className="mt-0.5 text-lg font-semibold tabular-telemetry text-slate-700">
            -{snapshot.parasiticDrainPct.toFixed(1)}%
          </p>
        </div>
        <div>
          <p className="text-xs text-slate-500">Balance actividades</p>
          <p
            className={`mt-0.5 text-lg font-semibold tabular-telemetry ${
              snapshot.activityNetDeltaPct > 0
                ? 'text-emerald-700'
                : snapshot.activityNetDeltaPct < 0
                ? 'text-sky-700'
                : 'text-slate-700'
            }`}
          >
            {snapshot.activityNetDeltaPct > 0 ? '+' : ''}
            {snapshot.activityNetDeltaPct.toFixed(1)}%
          </p>
        </div>
      </div>
    </section>
  );
}
