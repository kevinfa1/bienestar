import { useState } from 'react';
import { Loader2, Send, Check, X } from 'lucide-react';
import {
  ACTIVITY_PRESETS,
  ActivityTypeId,
  AiParsedLog,
  DurationMultiplier,
  MULTIPLIERS,
} from '../types/telemetry';

interface ActivityMatrixProps {
  onLogActivity: (params: {
    type: ActivityTypeId;
    multiplier: DurationMultiplier;
    note?: string;
    source?: 'preset' | 'ai_natural';
    detectedSomatic?: AiParsedLog['detectedSomatic'];
  }) => void;
}

export function ActivityMatrix({ onLogActivity }: ActivityMatrixProps) {
  const [multiplier, setMultiplier] = useState<DurationMultiplier>(1);
  const [quickInput, setQuickInput] = useState('');
  const [parsing, setParsing] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [parsedPreview, setParsedPreview] = useState<AiParsedLog | null>(null);

  const handlePresetTap = (type: ActivityTypeId) => {
    onLogActivity({ type, multiplier, source: 'preset' });
  };

  const handleParseNatural = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = quickInput.trim();
    if (!trimmed || parsing) return;

    setParsing(true);
    setParseError(null);
    setParsedPreview(null);

    try {
      const res = await fetch('/api/ai/parse-log', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: trimmed }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'No se pudo interpretar el registro.');
      }
      setParsedPreview(data as AiParsedLog);
    } catch (err) {
      setParseError(err instanceof Error ? err.message : 'Error de conexión al analizar la nota.');
    } finally {
      setParsing(false);
    }
  };

  const handleConfirmParsed = () => {
    if (!parsedPreview) return;
    onLogActivity({
      type: parsedPreview.activityType,
      multiplier: parsedPreview.multiplier,
      note: parsedPreview.cleanNote,
      source: 'ai_natural',
      detectedSomatic: parsedPreview.detectedSomatic,
    });
    setParsedPreview(null);
    setQuickInput('');
  };

  const previewPreset = parsedPreview
    ? ACTIVITY_PRESETS.find((p) => p.id === parsedPreview.activityType)
    : null;

  return (
    <section
      aria-label="Matriz de actividades estandarizadas"
      className="bg-white border border-slate-200 rounded-xl p-5 space-y-5"
    >
      {/* Header + Duration Multiplier Segmented Control */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Registro de actividades en 1 toque
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Variables predictoras limpias para la regresión OLS · cálculo local sin latencia
          </p>
        </div>

        <div
          role="group"
          aria-label="Multiplicador de duración"
          className="flex items-center gap-1 p-1 bg-slate-100 border border-slate-200 rounded-lg"
        >
          {MULTIPLIERS.map((m) => {
            const active = multiplier === m;
            return (
              <button
                key={m}
                type="button"
                onClick={() => setMultiplier(m)}
                className={`px-3 py-1.5 min-h-[36px] text-xs font-medium tabular-telemetry rounded-md transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-white text-sky-700 border border-sky-200 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900 border border-transparent'
                }`}
              >
                {m}x
              </button>
            );
          })}
        </div>
      </div>

      {/* 2x4 Thumb-Friendly Action Matrix (7 standardized presets + Multiplier summary tile) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {ACTIVITY_PRESETS.map((preset) => {
          const calcMin = Math.round(preset.defaultMinutes * multiplier);
          const calcDelta = Math.round(preset.baseDrainPct * multiplier * 10) / 10;
          const isPositive = calcDelta > 0;
          const isHeavy = calcDelta <= -6;

          return (
            <button
              key={preset.id}
              type="button"
              onClick={() => handlePresetTap(preset.id)}
              className={`min-h-[88px] p-3.5 text-left rounded-lg border transition-all active:scale-[0.98] flex flex-col justify-between focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 ${
                isPositive
                  ? 'bg-emerald-50/70 hover:bg-emerald-50 border-emerald-200'
                  : isHeavy
                  ? 'bg-sky-50/70 hover:bg-sky-50 border-sky-200'
                  : 'bg-slate-50/80 hover:bg-slate-100 border-slate-200 hover:border-slate-300'
              }`}
            >
              <div className="flex items-start justify-between gap-2 w-full">
                <span className="text-xs sm:text-sm font-semibold text-slate-900 leading-snug">
                  {preset.shortLabel}
                </span>
              </div>

              <div className="mt-3 flex items-baseline justify-between gap-2 w-full">
                <span className="text-xs tabular-telemetry text-slate-500">+{calcMin}m</span>
                <span
                  className={`text-sm font-semibold tabular-telemetry ${
                    isPositive
                      ? 'text-emerald-700'
                      : calcDelta <= -4
                      ? 'text-amber-700'
                      : 'text-sky-700'
                  }`}
                >
                  {calcDelta > 0 ? '+' : ''}
                  {calcDelta.toFixed(1)}%
                </span>
              </div>
            </button>
          );
        })}

        {/* 8th tile: Clean quick duration reference */}
        <div className="min-h-[88px] p-3.5 rounded-lg border border-dashed border-slate-300 bg-slate-50/50 flex flex-col justify-between">
          <span className="text-xs font-medium text-slate-500">Escala activa</span>
          <div>
            <p className="text-lg font-semibold tabular-telemetry text-slate-800">{multiplier}x</p>
            <p className="text-[11px] text-slate-500 leading-tight mt-0.5">
              Ajusta duración y delta antes de tocar
            </p>
          </div>
        </div>
      </div>

      {/* Gemini Natural Language Quick-Log Parser */}
      <div className="pt-4 border-t border-slate-200 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="nl-quick-log" className="text-xs font-medium text-slate-700">
            Registro rápido en lenguaje natural (Gemini AI)
          </label>
          <span className="text-[11px] text-slate-500">Opcional · extrae actividad y tensión</span>
        </div>

        <form onSubmit={handleParseNatural} className="flex gap-2">
          <input
            id="nl-quick-log"
            type="text"
            value={quickInput}
            onChange={(e) => setQuickInput(e.target.value)}
            placeholder='Ej: "Estudié cálculo 50 min súper concentrado, ojos cansados y cuello tenso"'
            className="flex-1 min-h-[44px] px-3.5 bg-slate-50 border border-slate-200 rounded-lg text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-sky-600 focus:bg-white"
          />
          <button
            type="submit"
            disabled={parsing || !quickInput.trim()}
            className="px-4 min-h-[44px] bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-sm font-medium rounded-lg transition-colors flex items-center gap-2 whitespace-nowrap shrink-0"
          >
            {parsing ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Send className="w-4 h-4" />
            )}
            <span>Analizar</span>
          </button>
        </form>

        {parseError && (
          <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
            {parseError}
          </p>
        )}

        {parsedPreview && previewPreset && (
          <div className="bg-sky-50/70 border border-sky-200 rounded-lg p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm text-slate-900 font-medium">
                {previewPreset.label}{' '}
                <span className="text-slate-500 font-normal">
                  · {parsedPreview.durationMin} min ({parsedPreview.multiplier}x) ·{' '}
                </span>
                <span className="tabular-telemetry text-sky-700 font-semibold">
                  {previewPreset.baseDrainPct * parsedPreview.multiplier > 0 ? '+' : ''}
                  {(previewPreset.baseDrainPct * parsedPreview.multiplier).toFixed(1)}%
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleConfirmParsed}
                  className="px-3 py-1.5 min-h-[36px] bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold rounded-md flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Check className="w-3.5 h-3.5" />
                  Confirmar
                </button>
                <button
                  type="button"
                  onClick={() => setParsedPreview(null)}
                  className="px-2.5 py-1.5 min-h-[36px] bg-white hover:bg-slate-100 border border-slate-200 text-slate-600 text-xs rounded-md"
                  aria-label="Descartar sugerencia"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
            <p className="text-xs text-slate-600">
              {parsedPreview.rationale}
              {parsedPreview.detectedSomatic && (
                <span className="text-amber-800 font-medium ml-1.5">
                  · También pre-cargará señales somáticas detectadas en el radar.
                </span>
              )}
            </p>
          </div>
        )}
      </div>
    </section>
  );
}
