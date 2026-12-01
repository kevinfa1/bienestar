import { useState } from 'react';
import { Download, Trash2 } from 'lucide-react';
import { ACTIVITY_PRESETS, TelemetryAppState } from '../types/telemetry';
import { buildBlueprintCsvTables } from '../lib/pilotSimulator';

interface HistoryViewProps {
  state: TelemetryAppState;
  onDeleteActivity: (id: string) => void;
  onDeleteCheckin: (id: string) => void;
}

type TableTab = 'Activity_Logs' | 'Somatic_Checkins' | 'Daily_Baseline' | 'Regression_Insights';

function triggerDownload(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function HistoryView({ state, onDeleteActivity, onDeleteCheckin }: HistoryViewProps) {
  const [activeTab, setActiveTab] = useState<TableTab>('Activity_Logs');
  const [dateFilter, setDateFilter] = useState<string>('all');

  const availableDates = Array.from(
    new Set([
      ...Object.keys(state.baselines),
      ...state.activities.map((a) => a.date),
      ...state.checkins.map((c) => c.date),
    ])
  ).sort((a, b) => b.localeCompare(a));

  const filteredActivities = [...state.activities]
    .filter((a) => dateFilter === 'all' || a.date === dateFilter)
    .sort((a, b) => b.timestamp - a.timestamp);

  const filteredCheckins = [...state.checkins]
    .filter((c) => dateFilter === 'all' || c.date === dateFilter)
    .sort((a, b) => b.timestamp - a.timestamp);

  const baselinesList = Object.values(state.baselines)
    .filter((b) => dateFilter === 'all' || b.date === dateFilter)
    .sort((a, b) => b.date.localeCompare(a.date));

  const handleExportCsv = () => {
    const csvMap = buildBlueprintCsvTables(state);
    triggerDownload(`${activeTab}.csv`, csvMap[activeTab] || '', 'text/csv;charset=utf-8;');
  };

  const handleExportJson = () => {
    triggerDownload(
      `pulso_somatico_piloto_${new Date().toISOString().slice(0, 10)}.json`,
      JSON.stringify(state, null, 2),
      'application/json'
    );
  };

  const TABS: Array<{ id: TableTab; label: string; count: number }> = [
    { id: 'Activity_Logs', label: 'Actividades', count: state.activities.length },
    { id: 'Somatic_Checkins', label: 'Radar Somático', count: state.checkins.length },
    { id: 'Daily_Baseline', label: 'Base Diaria', count: Object.keys(state.baselines).length },
    { id: 'Regression_Insights', label: 'Regresión OLS', count: state.regressionHistory.length },
  ];

  return (
    <div className="space-y-5">
      {/* Toolbar: Segmented Tab Bar + Date Filter + Export Actions */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 border border-slate-200 rounded-lg">
          {TABS.map((t) => {
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`px-3 py-2 min-h-[38px] text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-white text-sky-700 border border-sky-200 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900 border border-transparent'
                }`}
              >
                {t.label}{' '}
                <span className="tabular-telemetry text-[11px] opacity-75">({t.count})</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filtrar por fecha"
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
            className="h-10 px-3 bg-slate-50 border border-slate-200 rounded-lg text-xs tabular-telemetry text-slate-800 focus:outline-none focus:border-sky-600"
          >
            <option value="all">Todas las fechas</option>
            {availableDates.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={handleExportCsv}
            className="px-3.5 py-2 min-h-[40px] bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-xs font-medium rounded-lg flex items-center gap-1.5 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            CSV tabla
          </button>
          <button
            type="button"
            onClick={handleExportJson}
            className="px-3.5 py-2 min-h-[40px] bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-xs font-medium rounded-lg flex items-center gap-1.5 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            JSON completo
          </button>
        </div>
      </div>

      {/* Table Content */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          {activeTab === 'Activity_Logs' && (
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs text-slate-500 bg-slate-50">
                  <th className="py-3 px-4 font-medium">Fecha / Hora</th>
                  <th className="py-3 px-4 font-medium">Actividad</th>
                  <th className="py-3 px-4 font-medium text-right">Duración</th>
                  <th className="py-3 px-4 font-medium text-right">Delta</th>
                  <th className="py-3 px-4 font-medium text-right">Batería</th>
                  <th className="py-3 px-4 font-medium">Nota</th>
                  <th className="py-3 px-4 font-medium text-right">Acción</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredActivities.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-slate-500 text-sm">
                      Sin actividades registradas para el filtro actual.
                    </td>
                  </tr>
                ) : (
                  filteredActivities.map((act) => {
                    const preset = ACTIVITY_PRESETS.find((p) => p.id === act.standardizedType);
                    return (
                      <tr key={act.id} className="hover:bg-slate-50/80">
                        <td className="py-3 px-4 tabular-telemetry text-xs text-slate-500 whitespace-nowrap">
                          {act.date} ·{' '}
                          {new Date(act.timestamp).toLocaleTimeString('es-ES', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </td>
                        <td className="py-3 px-4 font-medium text-slate-900 whitespace-nowrap">
                          {preset?.label ?? act.standardizedType}
                        </td>
                        <td className="py-3 px-4 text-right tabular-telemetry text-slate-700">
                          {act.durationMin}m ({act.multiplier}x)
                        </td>
                        <td
                          className={`py-3 px-4 text-right tabular-telemetry font-semibold ${
                            act.energyDelta > 0 ? 'text-emerald-700' : 'text-sky-700'
                          }`}
                        >
                          {act.energyDelta > 0 ? '+' : ''}
                          {act.energyDelta.toFixed(1)}%
                        </td>
                        <td className="py-3 px-4 text-right tabular-telemetry text-slate-800">
                          {act.runningBattery.toFixed(1)}%
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-500 max-w-xs truncate">
                          {act.rawNote || '—'}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => onDeleteActivity(act.id)}
                            className="p-2 text-slate-400 hover:text-rose-600 transition-colors"
                            aria-label="Eliminar registro"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          )}

          {activeTab === 'Somatic_Checkins' && (
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs text-slate-500 bg-slate-50">
                  <th className="py-3 px-4 font-medium">Fecha / Hora</th>
                  <th className="py-3 px-4 font-medium text-right">Mandíbula</th>
                  <th className="py-3 px-4 font-medium text-right">Resp.</th>
                  <th className="py-3 px-4 font-medium text-right">Ojos</th>
                  <th className="py-3 px-4 font-medium text-right">Víscera</th>
                  <th className="py-3 px-4 font-medium text-right">Total Y</th>
                  <th className="py-3 px-4 font-medium text-right">Bienestar</th>
                  <th className="py-3 px-4 font-medium text-right">Batería / Vigilia</th>
                  <th className="py-3 px-4 font-medium text-right">Acción</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredCheckins.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-8 text-center text-slate-500 text-sm">
                      Sin chequeos somáticos registrados.
                    </td>
                  </tr>
                ) : (
                  filteredCheckins.map((chk) => (
                    <tr key={chk.id} className="hover:bg-slate-50/80">
                      <td className="py-3 px-4 tabular-telemetry text-xs text-slate-500 whitespace-nowrap">
                        {chk.date} ·{' '}
                        {new Date(chk.timestamp).toLocaleTimeString('es-ES', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </td>
                      <td className="py-3 px-4 text-right tabular-telemetry text-slate-700">
                        {chk.jawNeck}
                      </td>
                      <td className="py-3 px-4 text-right tabular-telemetry text-slate-700">
                        {chk.breath}
                      </td>
                      <td className="py-3 px-4 text-right tabular-telemetry text-slate-700">
                        {chk.eyes}
                      </td>
                      <td className="py-3 px-4 text-right tabular-telemetry text-slate-700">
                        {chk.gut}
                      </td>
                      <td
                        className={`py-3 px-4 text-right tabular-telemetry font-semibold ${
                          chk.somaticTotalY >= 12 ? 'text-amber-700' : 'text-sky-700'
                        }`}
                      >
                        {chk.somaticTotalY}
                      </td>
                      <td className="py-3 px-4 text-right tabular-telemetry text-slate-700">
                        {chk.wellnessScore}/10
                      </td>
                      <td className="py-3 px-4 text-right tabular-telemetry text-xs text-slate-700 whitespace-nowrap">
                        {chk.runningBatteryAtCheck.toFixed(1)}% · {chk.awakeHoursAtCheck.toFixed(1)}h
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => onDeleteCheckin(chk.id)}
                          className="p-2 text-slate-400 hover:text-rose-600 transition-colors"
                          aria-label="Eliminar chequeo"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}

          {activeTab === 'Daily_Baseline' && (
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs text-slate-500 bg-slate-50">
                  <th className="py-3 px-4 font-medium">Fecha</th>
                  <th className="py-3 px-4 font-medium text-right">B_prev</th>
                  <th className="py-3 px-4 font-medium text-right">Sueño</th>
                  <th className="py-3 px-4 font-medium">Calidad</th>
                  <th className="py-3 px-4 font-medium text-right">Pesadez</th>
                  <th className="py-3 px-4 font-medium">Carga Parasitaria</th>
                  <th className="py-3 px-4 font-medium text-right">Inicio B0</th>
                  <th className="py-3 px-4 font-medium text-right">Meta Bloques</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {baselinesList.map((b) => (
                  <tr key={b.date} className="hover:bg-slate-50/80">
                    <td className="py-3 px-4 tabular-telemetry text-xs text-slate-700 font-medium">
                      {b.date}
                    </td>
                    <td className="py-3 px-4 text-right tabular-telemetry text-slate-500">
                      {b.prevEndBattery}%
                    </td>
                    <td className="py-3 px-4 text-right tabular-telemetry text-slate-800">
                      {b.sleepHrs.toFixed(1)}h
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-700 capitalize">{b.sleepQual}</td>
                    <td className="py-3 px-4 text-right tabular-telemetry text-slate-700">
                      {b.morningSomatic}/10
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-700 capitalize">
                      {b.parasiticLevel}
                    </td>
                    <td
                      className={`py-3 px-4 text-right tabular-telemetry font-semibold ${
                        b.contingencyMode ? 'text-amber-700' : 'text-sky-700'
                      }`}
                    >
                      {b.startBatteryB0.toFixed(1)}%
                    </td>
                    <td className="py-3 px-4 text-right tabular-telemetry text-slate-700">
                      {b.targetMaxBlocks}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {activeTab === 'Regression_Insights' && (
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs text-slate-500 bg-slate-50">
                  <th className="py-3 px-4 font-medium">Fecha</th>
                  <th className="py-3 px-4 font-medium text-right">Días (N)</th>
                  <th className="py-3 px-4 font-medium text-right">R²</th>
                  <th className="py-3 px-4 font-medium text-right">Umbral Emp.</th>
                  <th className="py-3 px-4 font-medium text-right">β Profundo</th>
                  <th className="py-3 px-4 font-medium text-right">β Tensa</th>
                  <th className="py-3 px-4 font-medium text-right">β Vigilia</th>
                  <th className="py-3 px-4 font-medium">Diagnóstico IA</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {state.regressionHistory.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-slate-500 text-sm">
                      Ejecuta el diagnóstico IA en la pestaña Analítica OLS para archivar corridas aquí.
                    </td>
                  </tr>
                ) : (
                  state.regressionHistory.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50/80">
                      <td className="py-3 px-4 tabular-telemetry text-xs text-slate-700 font-medium">
                        {r.runDate}
                      </td>
                      <td className="py-3 px-4 text-right tabular-telemetry text-slate-700">
                        {r.sampleDaysN}
                      </td>
                      <td className="py-3 px-4 text-right tabular-telemetry text-sky-700 font-semibold">
                        {(r.rSquared * 100).toFixed(1)}%
                      </td>
                      <td className="py-3 px-4 text-right tabular-telemetry text-rose-600 font-semibold">
                        {r.empiricalThresholdPct}%
                      </td>
                      <td className="py-3 px-4 text-right tabular-telemetry text-slate-800">
                        {r.betas.deep}
                      </td>
                      <td className="py-3 px-4 text-right tabular-telemetry text-slate-800">
                        {r.betas.convTense}
                      </td>
                      <td className="py-3 px-4 text-right tabular-telemetry text-amber-700">
                        {r.betas.awakeBasal}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-700 max-w-xs truncate">
                        {r.aiDiagnosticSummary?.headline || '—'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}
        </div>
      </section>
    </div>
  );
}
