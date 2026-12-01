import { FastForward, RotateCcw, Trash2, CheckCircle2, AlertTriangle, Circle } from 'lucide-react';
import {
  BasalDrainConfig,
  PilotArchetype,
  PilotScenario,
  ScenarioStatus,
} from '../types/telemetry';
import { ARCHETYPE_METADATA } from '../lib/pilotSimulator';

interface PilotLabViewProps {
  activeArchetype: PilotArchetype | null;
  scenarios: PilotScenario[];
  basalConfig: BasalDrainConfig;
  timeWarpOffsetMin: number;
  awakeHours: number;
  onLoadArchetype: (archetype: PilotArchetype) => void;
  onResetCleanPilot: () => void;
  onTimeWarp: (deltaMin: number) => void;
  onResetTimeWarp: () => void;
  onUpdateBasalConfig: (next: BasalDrainConfig) => void;
  onUpdateScenario: (id: string, patch: Partial<Pick<PilotScenario, 'status' | 'notes'>>) => void;
}

const ARCHETYPES: PilotArchetype[] = ['high_load', 'sleep_debt', 'balanced_nsdr'];

export function PilotLabView({
  activeArchetype,
  scenarios,
  basalConfig,
  timeWarpOffsetMin,
  awakeHours,
  onLoadArchetype,
  onResetCleanPilot,
  onTimeWarp,
  onResetTimeWarp,
  onUpdateBasalConfig,
  onUpdateScenario,
}: PilotLabViewProps) {
  const passedCount = scenarios.filter((s) => s.status === 'passed').length;

  const cycleStatus = (current: ScenarioStatus): ScenarioStatus => {
    if (current === 'pending') return 'passed';
    if (current === 'passed') return 'observation';
    return 'pending';
  };

  return (
    <div className="space-y-6">
      {/* 1. Synthetic 14-Day / 21-Day Dataset Archetypes */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base sm:text-lg font-semibold text-slate-900">
              Simulador de pruebas piloto (14–21 días)
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 mt-1">
              Carga un historial realista en 1 clic para validar el motor OLS, la detección de Línea Roja y el diagnóstico IA sin esperar dos semanas.
            </p>
          </div>
          <button
            type="button"
            onClick={onResetCleanPilot}
            className="px-3.5 py-2 min-h-[40px] bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-medium rounded-lg flex items-center gap-1.5 whitespace-nowrap"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Reiniciar piloto en cero
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {ARCHETYPES.map((key) => {
            const meta = ARCHETYPE_METADATA[key];
            const isSelected = activeArchetype === key;
            return (
              <div
                key={key}
                className={`p-4 rounded-xl border flex flex-col justify-between space-y-4 transition-colors ${
                  isSelected
                    ? 'bg-sky-50/70 border-sky-300'
                    : 'bg-slate-50 border-slate-200'
                }`}
              >
                <div className="space-y-1.5">
                  <h3 className="text-sm font-semibold text-slate-900">{meta.title}</h3>
                  <p className="text-xs text-sky-700 font-medium">{meta.subtitle}</p>
                  <p className="text-xs text-slate-600 leading-relaxed pt-1">{meta.description}</p>
                  <p className="text-[11px] text-slate-500 pt-1">{meta.highlight}</p>
                </div>

                <button
                  type="button"
                  onClick={() => onLoadArchetype(key)}
                  className={`w-full py-2.5 min-h-[44px] rounded-lg text-xs font-semibold transition-colors ${
                    isSelected
                      ? 'bg-sky-600 text-white hover:bg-sky-700'
                      : 'bg-white text-slate-800 hover:bg-slate-100 border border-slate-200'
                  }`}
                >
                  {isSelected ? 'Recargar perfil activo' : 'Cargar perfil piloto'}
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {/* 2. Basal Awake Curve Tuner & Live Clock Time-Warp */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Pruebas de reloj de vigilia y curva de drenaje basal
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Adelanta el reloj interno del día actual para observar el quiebre de aceleración tras {basalConfig.thresholdHours} h despierto.
            </p>
          </div>
          <div className="text-right tabular-telemetry text-xs">
            <div className="text-slate-900 font-semibold">Vigilia actual: {awakeHours.toFixed(2)} h</div>
            <div className="text-slate-500">
              Desfase simulado: +{(timeWarpOffsetMin / 60).toFixed(1)} h
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {[60, 180, 360].map((mins) => (
            <button
              key={mins}
              type="button"
              onClick={() => onTimeWarp(mins)}
              className="px-3.5 py-2 min-h-[44px] bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-800 text-xs font-medium tabular-telemetry rounded-lg flex items-center gap-1.5"
            >
              <FastForward className="w-3.5 h-3.5 text-sky-600" />+{mins / 60} horas
            </button>
          ))}
          <button
            type="button"
            onClick={onResetTimeWarp}
            className="px-3.5 py-2 min-h-[44px] bg-white hover:bg-slate-50 border border-slate-200 text-slate-600 text-xs font-medium rounded-lg flex items-center gap-1.5"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Restaurar hora real
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-4 border-t border-slate-200">
          <div className="space-y-1.5">
            <div className="flex justify-between text-xs">
              <label htmlFor="basal-base-rate" className="text-slate-700 font-medium">
                Tasa base (0–{basalConfig.thresholdHours}h)
              </label>
              <span className="tabular-telemetry text-sky-700 font-semibold">
                -{basalConfig.baseHourlyRatePct.toFixed(2)}%/h
              </span>
            </div>
            <input
              id="basal-base-rate"
              type="range"
              min={0.5}
              max={3.0}
              step={0.1}
              value={basalConfig.baseHourlyRatePct}
              onChange={(e) =>
                onUpdateBasalConfig({ ...basalConfig, baseHourlyRatePct: Number(e.target.value) })
              }
              className="w-full accent-sky-600 h-8 cursor-pointer"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex justify-between text-xs">
              <label htmlFor="basal-threshold-hrs" className="text-slate-700 font-medium">
                Umbral de aceleración
              </label>
              <span className="tabular-telemetry text-amber-700 font-semibold">
                {basalConfig.thresholdHours} h despierto
              </span>
            </div>
            <input
              id="basal-threshold-hrs"
              type="range"
              min={10}
              max={16}
              step={1}
              value={basalConfig.thresholdHours}
              onChange={(e) =>
                onUpdateBasalConfig({ ...basalConfig, thresholdHours: Number(e.target.value) })
              }
              className="w-full accent-amber-600 h-8 cursor-pointer"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex justify-between text-xs">
              <label htmlFor="basal-accel-rate" className="text-slate-700 font-medium">
                Tasa acelerada (14–16h)
              </label>
              <span className="tabular-telemetry text-amber-700 font-semibold">
                -{basalConfig.midAccelRatePct.toFixed(2)}%/h
              </span>
            </div>
            <input
              id="basal-accel-rate"
              type="range"
              min={1.8}
              max={4.5}
              step={0.25}
              value={basalConfig.midAccelRatePct}
              onChange={(e) =>
                onUpdateBasalConfig({
                  ...basalConfig,
                  midAccelRatePct: Number(e.target.value),
                  lateAccelRatePct: Number((Number(e.target.value) + 1.25).toFixed(2)),
                })
              }
              className="w-full accent-amber-600 h-8 cursor-pointer"
            />
          </div>
        </div>
      </section>

      {/* 3. Structured Pilot Test Protocol Checklist */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Protocolo de validación del piloto ({passedCount}/{scenarios.length} aprobados)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Marca cada caso al verificarlo en la app y registra observaciones del participante.
            </p>
          </div>
        </div>

        <div className="divide-y divide-slate-100">
          {scenarios.map((sc) => {
            const StatusIcon =
              sc.status === 'passed'
                ? CheckCircle2
                : sc.status === 'observation'
                ? AlertTriangle
                : Circle;
            const statusText =
              sc.status === 'passed'
                ? 'Aprobado'
                : sc.status === 'observation'
                ? 'Observación'
                : 'Pendiente';
            const statusColor =
              sc.status === 'passed'
                ? 'text-emerald-700 bg-emerald-50 border-emerald-200'
                : sc.status === 'observation'
                ? 'text-amber-800 bg-amber-50 border-amber-200'
                : 'text-slate-600 bg-slate-50 border-slate-200';

            return (
              <div key={sc.id} className="py-4 first:pt-1 last:pb-0 space-y-2.5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1 max-w-2xl">
                    <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                      <span className="tabular-telemetry text-xs text-sky-700">{sc.code}</span>
                      <span>{sc.title}</span>
                    </div>
                    <p className="text-xs text-slate-600">{sc.hypothesis}</p>
                    <p className="text-xs text-slate-700">
                      <span className="text-slate-500">Criterio:</span> {sc.acceptanceCriteria}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => onUpdateScenario(sc.id, { status: cycleStatus(sc.status) })}
                    className={`px-3 py-2 min-h-[40px] border rounded-lg text-xs font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${statusColor}`}
                  >
                    <StatusIcon className="w-4 h-4" />
                    <span>{statusText}</span>
                  </button>
                </div>

                <input
                  type="text"
                  value={sc.notes}
                  onChange={(e) => onUpdateScenario(sc.id, { notes: e.target.value })}
                  placeholder="Anota hallazgos o fricciones detectadas durante esta prueba piloto..."
                  className="w-full h-9 px-3 bg-slate-50 border border-slate-200 focus:border-sky-600 focus:bg-white rounded-md text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none"
                />
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
