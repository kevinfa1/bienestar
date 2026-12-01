import { useState, useEffect } from 'react';
import { ChevronDown, ChevronUp, Minus, Plus } from 'lucide-react';
import { DailyBaseline, ParasiticLevel, SleepQuality } from '../types/telemetry';
import { calculateStartingBatteryB0, formatTimeHHMM } from '../lib/energyMath';

interface MorningCalibrationDrawerProps {
  baseline: DailyBaseline;
  isOpen: boolean;
  onToggleOpen: () => void;
  onSaveBaseline: (updated: DailyBaseline) => void;
}

const SLEEP_QUAL_OPTIONS: Array<{ value: SleepQuality; label: string; mod: string }> = [
  { value: 'deep', label: 'Profundo', mod: '+0%' },
  { value: 'fragmented', label: 'Fragmentado', mod: '-5%' },
  { value: 'poor', label: 'Deficiente', mod: '-10%' },
];

const PARASITIC_OPTIONS: Array<{ value: ParasiticLevel; label: string; rate: string }> = [
  { value: 'none', label: 'Ninguna', rate: '0%/h' },
  { value: 'moderate', label: 'Moderada', rate: '-0.5%/h' },
  { value: 'high', label: 'Alta', rate: '-1.0%/h' },
];

export function MorningCalibrationDrawer({
  baseline,
  isOpen,
  onToggleOpen,
  onSaveBaseline,
}: MorningCalibrationDrawerProps) {
  const [prevEndBattery, setPrevEndBattery] = useState(baseline.prevEndBattery);
  const [sleepHrs, setSleepHrs] = useState(baseline.sleepHrs);
  const [sleepQual, setSleepQual] = useState<SleepQuality>(baseline.sleepQual);
  const [morningSomatic, setMorningSomatic] = useState(baseline.morningSomatic);
  const [parasiticLevel, setParasiticLevel] = useState<ParasiticLevel>(baseline.parasiticLevel);
  const [wakeTimeStr, setWakeTimeStr] = useState(formatTimeHHMM(baseline.wakeTimestamp));

  useEffect(() => {
    setPrevEndBattery(baseline.prevEndBattery);
    setSleepHrs(baseline.sleepHrs);
    setSleepQual(baseline.sleepQual);
    setMorningSomatic(baseline.morningSomatic);
    setParasiticLevel(baseline.parasiticLevel);
    setWakeTimeStr(formatTimeHHMM(baseline.wakeTimestamp));
  }, [baseline]);

  const preview = calculateStartingBatteryB0({
    prevEndBattery,
    sleepHrs,
    sleepQual,
    morningSomatic,
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const [hh, mm] = wakeTimeStr.split(':').map(Number);
    const wakeDate = new Date();
    if (!Number.isNaN(hh) && !Number.isNaN(mm)) {
      wakeDate.setHours(hh, mm, 0, 0);
    }

    onSaveBaseline({
      ...baseline,
      wakeTimestamp: wakeDate.getTime(),
      timeWarpOffsetMin: 0,
      prevEndBattery,
      sleepHrs,
      sleepQual,
      morningSomatic,
      parasiticLevel,
      startBatteryB0: preview.startBatteryB0,
      targetMaxBlocks: preview.targetMaxBlocks,
      contingencyMode: preview.contingencyMode,
      initialized: true,
    });
  };

  return (
    <section
      aria-label="Calibración matutina"
      className="bg-white border border-slate-200 rounded-xl overflow-hidden"
    >
      <button
        type="button"
        onClick={onToggleOpen}
        aria-expanded={isOpen}
        className="w-full px-5 py-4 min-h-[56px] flex items-center justify-between gap-4 text-left hover:bg-slate-50 transition-colors"
      >
        <div className="min-w-0">
          <h2 className="text-sm sm:text-base font-semibold text-slate-900">
            Calibración matutina y hora de despertar
          </h2>
          <p className="text-xs text-slate-500 mt-0.5 truncate">
            {baseline.initialized
              ? `Día calibrado · B0 ${baseline.startBatteryB0.toFixed(1)}% · Sueño ${baseline.sleepHrs}h · Despertar ${formatTimeHHMM(baseline.wakeTimestamp)}`
              : 'Ajusta tu sueño, hora de despertar y carga parasitaria en 20 segundos'}
          </p>
        </div>
        <span className="text-slate-400 shrink-0">
          {isOpen ? <ChevronUp className="w-5 h-5" /> : <ChevronDown className="w-5 h-5" />}
        </span>
      </button>

      {isOpen && (
        <form onSubmit={handleSubmit} className="px-5 pb-5 pt-4 border-t border-slate-200 space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {/* Wake time */}
            <div className="space-y-1.5">
              <label htmlFor="wake-time" className="block text-xs font-medium text-slate-700">
                Hora de despertar (inicia reloj basal)
              </label>
              <input
                id="wake-time"
                type="time"
                value={wakeTimeStr}
                onChange={(e) => setWakeTimeStr(e.target.value)}
                className="w-full h-11 px-3 bg-slate-50 border border-slate-200 rounded-lg text-sm tabular-telemetry text-slate-900 focus:outline-none focus:border-sky-600 focus:bg-white"
              />
            </div>

            {/* Previous night closing reserve */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="prev-end-bat" className="font-medium text-slate-700">
                  Cierre noche anterior (B_prev)
                </label>
                <span className="tabular-telemetry text-sky-700 font-semibold">
                  {prevEndBattery}%
                </span>
              </div>
              <input
                id="prev-end-bat"
                type="range"
                min={15}
                max={70}
                step={1}
                value={prevEndBattery}
                onChange={(e) => setPrevEndBattery(Number(e.target.value))}
                className="w-full accent-sky-600 cursor-pointer h-8"
              />
            </div>

            {/* Sleep Duration Stepper (4.0 to 9.5 h) */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-slate-700">Duración del sueño</span>
                <span className="tabular-telemetry text-emerald-700 font-medium">
                  +{preview.rechargeSleep}% recarga
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSleepHrs((h) => Math.max(4.0, Math.round((h - 0.5) * 10) / 10))}
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg text-slate-700 transition-colors"
                  aria-label="Restar media hora de sueño"
                >
                  <Minus className="w-4 h-4" />
                </button>
                <div className="flex-1 h-11 flex items-center justify-center bg-slate-50 border border-slate-200 rounded-lg text-base font-semibold tabular-telemetry text-slate-900">
                  {sleepHrs.toFixed(1)} h
                </div>
                <button
                  type="button"
                  onClick={() => setSleepHrs((h) => Math.min(9.5, Math.round((h + 0.5) * 10) / 10))}
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg text-slate-700 transition-colors"
                  aria-label="Sumar media hora de sueño"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Sleep Continuity / Quality 3-state segmented control */}
            <div className="space-y-1.5">
              <span className="block text-xs font-medium text-slate-700">
                Continuidad / calidad de sueño
              </span>
              <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 border border-slate-200 rounded-lg">
                {SLEEP_QUAL_OPTIONS.map((opt) => {
                  const active = sleepQual === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setSleepQual(opt.value)}
                      className={`py-2 px-1.5 min-h-[40px] rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-white text-sky-700 border border-sky-200 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900 border border-transparent'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Morning Somatic Heaviness 1-10 */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="morning-heaviness" className="font-medium text-slate-700">
                  Pesadez somática al despertar (1–10)
                </label>
                <span className="tabular-telemetry text-slate-700 font-medium">
                  {morningSomatic}/10 ({preview.somaticMod}%)
                </span>
              </div>
              <input
                id="morning-heaviness"
                type="range"
                min={1}
                max={10}
                step={1}
                value={morningSomatic}
                onChange={(e) => setMorningSomatic(Number(e.target.value))}
                className="w-full accent-sky-600 cursor-pointer h-8"
              />
            </div>

            {/* Active Parasitic Load */}
            <div className="space-y-1.5">
              <span className="block text-xs font-medium text-slate-700">
                Carga parasitaria (bucles abiertos)
              </span>
              <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 border border-slate-200 rounded-lg">
                {PARASITIC_OPTIONS.map((opt) => {
                  const active = parasiticLevel === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setParasiticLevel(opt.value)}
                      className={`py-2 px-1.5 min-h-[40px] rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-white text-amber-700 border border-amber-200 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900 border border-transparent'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Live B0 Preview + Submit Row */}
          <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
              <span className="text-slate-500">Batería inicial estimada (B0):</span>
              <span
                className={`text-xl font-bold tabular-telemetry ${
                  preview.contingencyMode ? 'text-amber-700' : 'text-sky-700'
                }`}
              >
                {preview.startBatteryB0.toFixed(1)}%
              </span>
              {preview.contingencyMode && (
                <span className="text-xs text-amber-700 font-medium">
                  ▲ Activará Modo Contingencia (&lt; 75%)
                </span>
              )}
            </div>

            <button
              type="submit"
              className="px-5 py-2.5 min-h-[44px] bg-sky-600 hover:bg-sky-700 text-white font-semibold text-sm rounded-lg transition-colors whitespace-nowrap"
            >
              Inicializar día
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
