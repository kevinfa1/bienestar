import { useState } from 'react';
import { Loader2, Sparkles, FlaskConical } from 'lucide-react';
import {
  AiDiagnosticResult,
  BasalDrainConfig,
  LiveTelemetrySnapshot,
  RegressionInsight,
} from '../types/telemetry';
import { IntradayChart } from './IntradayChart';

interface AnalyticsViewProps {
  snapshot: LiveTelemetrySnapshot;
  basalConfig: BasalDrainConfig;
  regression: RegressionInsight | null;
  totalDaysCount: number;
  avgAwakeHours: number;
  contingencyDaysCount: number;
  savedDiagnostic: AiDiagnosticResult | null;
  onSaveDiagnostic: (diag: AiDiagnosticResult) => void;
  onJumpToPilot: () => void;
}

export function AnalyticsView({
  snapshot,
  basalConfig,
  regression,
  totalDaysCount,
  avgAwakeHours,
  contingencyDaysCount,
  savedDiagnostic,
  onSaveDiagnostic,
  onJumpToPilot,
}: AnalyticsViewProps) {
  const [loadingAi, setLoadingAi] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  const handleRunDiagnostic = async () => {
    if (!regression || loadingAi) return;
    setLoadingAi(true);
    setAiError(null);
    try {
      const res = await fetch('/api/ai/diagnose', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          regression,
          basalSummary: {
            avgAwakeHours: Number(avgAwakeHours.toFixed(1)),
            contingencyDays: contingencyDaysCount,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Error al ejecutar el diagnóstico estadístico.');
      }
      onSaveDiagnostic(data as AiDiagnosticResult);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Error de red al consultar Gemini.');
    } finally {
      setLoadingAi(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Intraday Energy Curve */}
      <IntradayChart points={snapshot.intradayCurve} basalConfig={basalConfig} />

      {/* OLS Statistical Engine Section */}
      {!regression ? (
        <section className="bg-white border border-slate-200 rounded-xl p-6 text-center space-y-4">
          <h2 className="text-lg font-semibold text-slate-900">
            Motor de Regresión Lineal Múltiple (OLS)
          </h2>
          <p className="text-sm text-slate-600 max-w-xl mx-auto">
            Actualmente tienes{' '}
            <span className="tabular-telemetry text-slate-900 font-semibold">{totalDaysCount}</span>{' '}
            día(s) registrado(s). Se requieren al menos 5 días (óptimo 14 días) con chequeos somáticos para invertir la matriz{' '}
            <span className="font-mono text-slate-800">(XᵀX)⁻¹XᵀY</span> y calibrar tus coeficientes personales.
          </p>
          <button
            type="button"
            onClick={onJumpToPilot}
            className="px-4 py-2.5 min-h-[44px] bg-sky-600 hover:bg-sky-700 text-white font-semibold text-sm rounded-lg transition-colors inline-flex items-center gap-2"
          >
            <FlaskConical className="w-4 h-4" />
            Cargar simulador de 14 días en Piloto
          </button>
        </section>
      ) : (
        <>
          {/* Summary KPI Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <p className="text-xs font-medium text-slate-500">Ajuste del modelo (R²)</p>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="text-3xl font-bold tabular-telemetry text-sky-700">
                  {(regression.rSquared * 100).toFixed(1)}%
                </span>
                <span className="text-xs text-slate-500 font-mono">
                  N = {regression.sampleDaysN} días
                </span>
              </div>
              <p className="mt-1.5 text-xs text-slate-500">
                Varianza explicada de la carga somática vespertina
              </p>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <p className="text-xs font-medium text-slate-500">Línea Roja empírica detectada</p>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="text-3xl font-bold tabular-telemetry text-rose-600">
                  {regression.empiricalThresholdPct}%
                </span>
                <span className="text-xs text-slate-500">
                  confianza {regression.thresholdConfidence}
                </span>
              </div>
              <p className="mt-1.5 text-xs text-slate-500">
                Punto de batería donde Y somático salta abruptamente
              </p>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <p className="text-xs font-medium text-slate-500">Promedio vigilia registrada</p>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="text-3xl font-bold tabular-telemetry text-amber-700">
                  {avgAwakeHours.toFixed(1)}
                </span>
                <span className="text-xs text-slate-500 font-mono">h/día</span>
              </div>
              <p className="mt-1.5 text-xs text-slate-500">
                {contingencyDaysCount} día(s) iniciados en Modo Contingencia (&lt;75%)
              </p>
            </div>
          </div>

          {/* Empirical Beta Weights Table */}
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="p-5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Coeficientes empíricos OLS vs. pesos teóricos
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Regresión local β = (XᵀX + λI)⁻¹XᵀY · incluye impacto de vigilia prolongada (&gt;8h)
                </p>
              </div>
              <button
                type="button"
                onClick={handleRunDiagnostic}
                disabled={loadingAi}
                className="px-4 py-2 min-h-[44px] bg-sky-600 hover:bg-sky-700 disabled:opacity-60 text-white font-semibold text-xs sm:text-sm rounded-lg transition-colors flex items-center gap-2 whitespace-nowrap"
              >
                {loadingAi ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Sparkles className="w-4 h-4" />
                )}
                <span>Ejecutar diagnóstico IA</span>
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-xs text-slate-500 bg-slate-50">
                    <th className="py-3 px-4 font-medium">Predictor</th>
                    <th className="py-3 px-4 font-medium">Unidad</th>
                    <th className="py-3 px-4 font-medium text-right">Teórico ΔB</th>
                    <th className="py-3 px-4 font-medium text-right">Beta OLS (ΔY)</th>
                    <th className="py-3 px-4 font-medium text-right">Costo Empírico</th>
                    <th className="py-3 px-4 font-medium text-right">Peso en Varianza</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {regression.rows.map((row) => {
                    const higherThanExpected =
                      row.empiricalEnergyEquiv < row.theoreticalPerUnit - 0.8;
                    return (
                      <tr key={row.variable} className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-3 px-4">
                          <div className="font-medium text-slate-900">{row.label}</div>
                          <div className="text-xs font-mono text-slate-500">{row.variable}</div>
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-500 whitespace-nowrap">
                          {row.unitLabel}
                        </td>
                        <td className="py-3 px-4 text-right tabular-telemetry text-slate-500">
                          {row.theoreticalPerUnit.toFixed(1)}%
                        </td>
                        <td className="py-3 px-4 text-right tabular-telemetry text-slate-800">
                          {row.empiricalBeta >= 0 ? '+' : ''}
                          {row.empiricalBeta.toFixed(2)}
                        </td>
                        <td
                          className={`py-3 px-4 text-right tabular-telemetry font-semibold ${
                            row.empiricalEnergyEquiv >= 0
                              ? 'text-emerald-700'
                              : higherThanExpected
                              ? 'text-amber-700'
                              : 'text-sky-700'
                          }`}
                        >
                          {row.empiricalEnergyEquiv >= 0 ? '+' : ''}
                          {row.empiricalEnergyEquiv.toFixed(1)}%
                        </td>
                        <td className="py-3 px-4 text-right tabular-telemetry text-slate-700">
                          {row.impactSharePct}%
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          {aiError && (
            <div className="text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-xl p-4">
              {aiError}
            </div>
          )}

          {/* Weekly Regression & Drift Interpreter Report (Gemini AI) */}
          {savedDiagnostic && (
            <section className="bg-white border border-sky-200 rounded-xl p-6 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-2 pb-4 border-b border-slate-200">
                <div>
                  <p className="text-xs text-sky-700 font-semibold">
                    Intérprete semanal de regresión y deriva (Gemini AI)
                  </p>
                  <h3 className="text-lg font-semibold text-slate-900 mt-1">
                    {savedDiagnostic.headline}
                  </h3>
                </div>
                <span className="text-xs tabular-telemetry text-slate-500">
                  {new Date(savedDiagnostic.generatedAt).toLocaleString('es-ES', {
                    dateStyle: 'short',
                    timeStyle: 'short',
                  })}
                </span>
              </div>

              <p className="text-sm text-slate-700 leading-relaxed">{savedDiagnostic.summary}</p>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-1">
                  <h4 className="text-xs font-semibold text-amber-800">Mayor drenaje empírico</h4>
                  <p className="text-xs sm:text-sm text-slate-700 leading-relaxed">
                    {savedDiagnostic.topDrainFinding}
                  </p>
                </div>
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-1">
                  <h4 className="text-xs font-semibold text-sky-800">Impacto de vigilia basal</h4>
                  <p className="text-xs sm:text-sm text-slate-700 leading-relaxed">
                    {savedDiagnostic.basalAwakeInsight}
                  </p>
                </div>
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-1">
                  <h4 className="text-xs font-semibold text-rose-700">Validación de Línea Roja</h4>
                  <p className="text-xs sm:text-sm text-slate-700 leading-relaxed">
                    {savedDiagnostic.thresholdValidation}
                  </p>
                </div>
              </div>

              <div className="space-y-2 pt-2">
                <h4 className="text-sm font-semibold text-slate-900">
                  Reglas accionables para tu agenda semanal
                </h4>
                <ul className="space-y-2">
                  {savedDiagnostic.scheduleRules.map((rule, idx) => (
                    <li
                      key={idx}
                      className="text-sm text-slate-800 flex items-start gap-2.5 bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5"
                    >
                      <span className="tabular-telemetry text-sky-700 font-semibold shrink-0">
                        0{idx + 1}.
                      </span>
                      <span>{rule}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
