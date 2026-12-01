import { useState } from 'react';
import { Loader2, RefreshCw, ChevronDown, ChevronUp } from 'lucide-react';
import {
  StudentCoachRecommendation,
  StudentRecommendedMode,
} from '../types/telemetry';

interface StudentCoachPanelProps {
  recommendation: StudentCoachRecommendation | null;
  history: StudentCoachRecommendation[];
  loading: boolean;
  error: string | null;
  autoAnalyze: boolean;
  onToggleAutoAnalyze: () => void;
  onManualAnalyze: () => void;
}

const MODE_META: Record<
  StudentRecommendedMode,
  { glyph: string; label: string; colorClass: string }
> = {
  ESTUDIO_PROFUNDO: {
    glyph: '●',
    label: 'Estudio profundo',
    colorClass: 'text-sky-700',
  },
  CLASES_Y_APUNTES: {
    glyph: '●',
    label: 'Clases y tareas ligeras',
    colorClass: 'text-emerald-700',
  },
  PAUSA_ACTIVA: {
    glyph: '▲',
    label: 'Pausa activa / Recarga',
    colorClass: 'text-amber-700',
  },
  DESCANSO_URGENTE: {
    glyph: '✖',
    label: 'Descanso prioritario',
    colorClass: 'text-rose-600',
  },
};

export function StudentCoachPanel({
  recommendation,
  history,
  loading,
  error,
  autoAnalyze,
  onToggleAutoAnalyze,
  onManualAnalyze,
}: StudentCoachPanelProps) {
  const [showHistory, setShowHistory] = useState(false);

  const modeInfo = recommendation ? MODE_META[recommendation.recommendedMode] : null;
  const previousItems = history.slice(1, 5);

  return (
    <section
      aria-label="Asistente diario para estudiante con IA"
      className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
    >
      {/* Header Row */}
      <div className="flex flex-wrap items-start justify-between gap-3 pb-3.5 border-b border-slate-200">
        <div className="flex items-center gap-3">
          <img
            src="/assets/aistudio/guardabarranco_channel_avatar_lava_kf_v2_1795892457425_095415de.jpg"
            alt="Asistente Guardabarranco KF"
            referrerPolicy="no-referrer"
            className="w-9 h-9 rounded-lg object-cover border border-slate-200 bg-slate-950 shrink-0"
          />
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Recomendación en vivo para tu día (IA)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Analiza automáticamente cada registro y ajusta tu ritmo de estudio, pausas y vigilia
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            role="switch"
            aria-checked={autoAnalyze}
            onClick={onToggleAutoAnalyze}
            className={`px-3 py-1.5 min-h-[38px] text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
              autoAnalyze
                ? 'bg-sky-50 text-sky-800 border-sky-200'
                : 'bg-slate-50 text-slate-600 border-slate-200 hover:text-slate-900'
            }`}
          >
            Auto-análisis: {autoAnalyze ? 'Activo' : 'Manual'}
          </button>

          <button
            type="button"
            onClick={onManualAnalyze}
            disabled={loading}
            className="px-3.5 py-1.5 min-h-[38px] bg-sky-600 hover:bg-sky-700 disabled:opacity-60 text-white text-xs font-semibold rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap"
          >
            {loading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5" />
            )}
            <span>Analizar ahora</span>
          </button>
        </div>
      </div>

      {/* Error State */}
      {error && (
        <div className="text-xs sm:text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3.5 py-2.5">
          {error}
        </div>
      )}

      {/* Loading Indicator while refreshing */}
      {loading && !recommendation && (
        <div className="py-6 flex items-center justify-center gap-2.5 text-sm text-slate-500">
          <Loader2 className="w-4 h-4 animate-spin text-sky-600" />
          <span>Analizando tus datos y generando recomendaciones para tu día...</span>
        </div>
      )}

      {/* Empty State before first entry */}
      {!loading && !recommendation && !error && (
        <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs sm:text-sm text-slate-600">
            Registra una actividad, calibra tu mañana o haz un chequeo somático y el asistente analizará automáticamente tu estado. También puedes pedir un análisis inmediato.
          </p>
          <button
            type="button"
            onClick={onManualAnalyze}
            className="px-3.5 py-2 min-h-[40px] bg-white hover:bg-slate-100 border border-slate-200 text-slate-800 text-xs font-semibold rounded-lg whitespace-nowrap"
          >
            Evaluar mi estado actual
          </button>
        </div>
      )}

      {/* Active Recommendation Body */}
      {recommendation && modeInfo && (
        <div className={`space-y-4 transition-opacity ${loading ? 'opacity-60' : 'opacity-100'}`}>
          {/* Clean unboxed metadata strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className={`font-semibold ${modeInfo.colorClass}`}>
                {modeInfo.glyph} {modeInfo.label}
              </span>
              <span className="text-slate-300" aria-hidden="true">
                ·
              </span>
              <span className="text-slate-600">
                Tras: <span className="text-slate-900 font-medium">{recommendation.triggerLabel}</span>
              </span>
            </div>
            <span className="tabular-telemetry text-slate-500">
              {recommendation.batteryAtAnalysis.toFixed(1)}% · {recommendation.awakeHoursAtAnalysis.toFixed(1)}h vigilia ·{' '}
              {new Date(recommendation.generatedAt).toLocaleTimeString('es-ES', {
                hour: '2-digit',
                minute: '2-digit',
              })}
            </span>
          </div>

          {/* Primary Headline + Next 30-60m Action */}
          <div className="bg-sky-50/70 border border-sky-200 rounded-lg p-4 space-y-1.5">
            <p className="text-sm font-semibold text-slate-900">{recommendation.statusHeadline}</p>
            <p className="text-sm text-slate-700 leading-relaxed">
              <span className="font-semibold text-sky-800">Próximos 30–60 min:</span>{' '}
              {recommendation.nextBestAction}
            </p>
          </div>

          {/* 2-Column Practical Student Guidance */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-1">
              <p className="text-xs font-semibold text-slate-800">Ritmo de estudio y clases</p>
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                {recommendation.studyPacing}
              </p>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-1">
              <p className="text-xs font-semibold text-emerald-800">Micro-hábito ahora</p>
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                {recommendation.microHabitNow}
              </p>
            </div>
          </div>

          {/* Caution / Protection line */}
          <div className="pt-2 border-t border-slate-100 text-xs text-slate-600 flex items-start gap-2">
            <span className="font-semibold text-amber-700 shrink-0">Cuidado hoy:</span>
            <span>{recommendation.cautionFlag}</span>
          </div>

          {/* Collapsible Recent Recommendations Trail */}
          {previousItems.length > 0 && (
            <div className="pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowHistory((s) => !s)}
                className="text-xs font-medium text-slate-500 hover:text-slate-800 flex items-center gap-1"
              >
                {showHistory ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
                <span>
                  {showHistory
                    ? 'Ocultar recomendaciones previas de hoy'
                    : `Ver ${previousItems.length} recomendación(es) previa(s) de hoy`}
                </span>
              </button>

              {showHistory && (
                <ul className="mt-2.5 space-y-2">
                  {previousItems.map((item) => (
                    <li
                      key={item.id}
                      className="text-xs bg-slate-50 border border-slate-200 rounded-md px-3 py-2 space-y-0.5"
                    >
                      <div className="flex items-center justify-between gap-2 text-slate-500">
                        <span className="font-medium text-slate-700 truncate">
                          {item.triggerLabel}
                        </span>
                        <span className="tabular-telemetry shrink-0">
                          {item.batteryAtAnalysis.toFixed(1)}% ·{' '}
                          {new Date(item.generatedAt).toLocaleTimeString('es-ES', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                      <p className="text-slate-600">{item.nextBestAction}</p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
