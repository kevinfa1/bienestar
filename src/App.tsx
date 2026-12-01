import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { Undo2 } from 'lucide-react';
import {
  ACTIVITY_PRESETS,
  ActivityLog,
  ActivityTypeId,
  AiDiagnosticResult,
  AiParsedLog,
  AppView,
  BasalDrainConfig,
  DailyBaseline,
  DEFAULT_BASAL_CONFIG,
  DEFAULT_PERSONAL_PROFILE,
  DurationMultiplier,
  LiveTelemetrySnapshot,
  PersonalCompanionProfile,
  PilotArchetype,
  PilotScenario,
  SomaticCheckin,
  StudentCoachRecommendation,
  TelemetryAppState,
} from './types/telemetry';
import {
  computeLiveTelemetry,
  createDefaultBaseline,
  getTodayDateStr,
} from './lib/energyMath';
import { runOLSRegression } from './lib/olsEngine';
import { DEFAULT_PILOT_SCENARIOS, generatePilotDataset } from './lib/pilotSimulator';
import { TopNav } from './components/TopNav';
import { TelemetryHero } from './components/TelemetryHero';
import { PersonalCompanionBanner } from './components/PersonalCompanionBanner';
import { MorningCalibrationDrawer } from './components/MorningCalibrationDrawer';
import { ActivityMatrix } from './components/ActivityMatrix';
import { SomaticRadarPanel } from './components/SomaticRadarPanel';
import { IntradayChart } from './components/IntradayChart';
import { StudentCoachPanel } from './components/StudentCoachPanel';
import { GoogleSheetsSyncPanel } from './components/GoogleSheetsSyncPanel';
import { AnalyticsView } from './components/AnalyticsView';
import { HistoryView } from './components/HistoryView';
import { PilotLabView } from './components/PilotLabView';

const STORAGE_KEY = 'pulso_somatico_pilot_v1';

function loadInitialState(): TelemetryAppState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as TelemetryAppState;
      if (parsed && parsed.baselines && Array.isArray(parsed.activities)) {
        return {
          ...parsed,
          basalConfig: parsed.basalConfig ?? DEFAULT_BASAL_CONFIG,
          scenarios:
            Array.isArray(parsed.scenarios) && parsed.scenarios.length > 0
              ? parsed.scenarios
              : DEFAULT_PILOT_SCENARIOS,
          regressionHistory: Array.isArray(parsed.regressionHistory)
            ? parsed.regressionHistory
            : [],
          personalProfile: parsed.personalProfile ?? DEFAULT_PERSONAL_PROFILE,
        };
      }
    }
  } catch {
    // Fall through to fresh pilot seed
  }

  // Seed a realistic 14-day pilot dataset on first launch so regression, intraday curve, and basal clock are immediately testable
  const seeded = generatePilotDataset('high_load', Date.now());
  return {
    baselines: seeded.baselines,
    activities: seeded.activities,
    checkins: seeded.checkins,
    regressionHistory: [],
    basalConfig: DEFAULT_BASAL_CONFIG,
    activeArchetype: seeded.activeArchetype,
    scenarios: DEFAULT_PILOT_SCENARIOS,
    personalProfile: DEFAULT_PERSONAL_PROFILE,
  };
}

interface ToastMessage {
  id: number;
  text: string;
  undoActivityId?: string;
}

export default function App() {
  const [state, setState] = useState<TelemetryAppState>(loadInitialState);
  const [activeView, setActiveView] = useState<AppView>('cockpit');
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [calibrationOpen, setCalibrationOpen] = useState<boolean>(false);
  const [deepWorkNudge, setDeepWorkNudge] = useState<boolean>(false);
  const [prefillRadars, setPrefillRadars] = useState<AiParsedLog['detectedSomatic'] | null>(null);
  const [savedDiagnostic, setSavedDiagnostic] = useState<AiDiagnosticResult | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  // Live Student Coach AI state (auto-analyzes on every new data entry)
  const [autoCoachEnabled, setAutoCoachEnabled] = useState<boolean>(true);
  const [coachHistory, setCoachHistory] = useState<StudentCoachRecommendation[]>([]);
  const [coachLoading, setCoachLoading] = useState<boolean>(false);
  const [coachError, setCoachError] = useState<string | null>(null);
  const coachAbortRef = useRef<AbortController | null>(null);

  // Live 1-second awake clock tick
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  // Persist to localStorage
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore quota errors
    }
  }, [state]);

  // Auto-dismiss toast after 4.5 seconds
  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 4500);
    return () => window.clearTimeout(t);
  }, [toast]);

  const showToast = useCallback((text: string, undoActivityId?: string) => {
    setToast({ id: Date.now(), text, undoActivityId });
  }, []);

  const todayStr = getTodayDateStr(nowMs);
  const todayBaseline: DailyBaseline = useMemo(() => {
    return state.baselines[todayStr] ?? createDefaultBaseline(todayStr, nowMs);
  }, [state.baselines, todayStr, nowMs]);

  const todayActivities = useMemo(
    () => state.activities.filter((a) => a.date === todayStr),
    [state.activities, todayStr]
  );

  const todayCheckins = useMemo(
    () => state.checkins.filter((c) => c.date === todayStr),
    [state.checkins, todayStr]
  );

  const liveSnapshot = useMemo(
    () =>
      computeLiveTelemetry(
        todayBaseline,
        todayActivities,
        todayCheckins,
        nowMs,
        state.basalConfig
      ),
    [todayBaseline, todayActivities, todayCheckins, nowMs, state.basalConfig]
  );

  const olsResult = useMemo(
    () => runOLSRegression(state.baselines, state.activities, state.checkins),
    [state.baselines, state.activities, state.checkins]
  );

  const summaryStats = useMemo(() => {
    const days = Object.values(state.baselines);
    const contingencyDays = days.filter((d) => d.contingencyMode).length;
    const checkAwakeVals = state.checkins
      .map((c) => c.awakeHoursAtCheck)
      .filter((h) => typeof h === 'number' && h > 0);
    const avgAwake =
      checkAwakeVals.length > 0
        ? checkAwakeVals.reduce((s, h) => s + h, 0) / checkAwakeVals.length
        : liveSnapshot.awakeHours;
    return {
      totalDaysCount: days.length,
      contingencyDaysCount: contingencyDays,
      avgAwakeHours: avgAwake,
    };
  }, [state.baselines, state.checkins, liveSnapshot.awakeHours]);

  const requestStudentCoach = useCallback(
    async (
      triggerLabel: string,
      snapshotForAi: LiveTelemetrySnapshot,
      activitiesForDay: ActivityLog[],
      latestCheckinForAi: SomaticCheckin | null
    ) => {
      if (coachAbortRef.current) {
        coachAbortRef.current.abort();
      }
      const controller = new AbortController();
      coachAbortRef.current = controller;

      setCoachLoading(true);
      setCoachError(null);

      const totalDeepMin = activitiesForDay
        .filter((a) => a.standardizedType === 'deep_work')
        .reduce((s, a) => s + a.durationMin, 0);
      const totalTenseMin = activitiesForDay
        .filter((a) => a.standardizedType === 'tense_conv')
        .reduce((s, a) => s + a.durationMin, 0);
      const totalFragmentMin = activitiesForDay
        .filter((a) => a.standardizedType === 'fragmentation')
        .reduce((s, a) => s + a.durationMin, 0);
      const totalRecoveryMin = activitiesForDay
        .filter((a) => a.standardizedType === 'nsdr' || a.standardizedType === 'embodied')
        .reduce((s, a) => s + a.durationMin, 0);

      const recentEvents = [...activitiesForDay]
        .sort((a, b) => b.timestamp - a.timestamp)
        .slice(0, 5)
        .map((a) => {
          const p = ACTIVITY_PRESETS.find((pr) => pr.id === a.standardizedType);
          return `${p?.shortLabel ?? a.standardizedType} ${a.durationMin}m (${a.energyDelta > 0 ? '+' : ''}${a.energyDelta}%)`;
        });

      try {
        const res = await fetch('/api/ai/student-coach', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            triggerLabel,
            telemetry: {
              currentBattery: snapshotForAi.currentBattery,
              startBatteryB0: snapshotForAi.startBatteryB0,
              bufferAboveRedLine: snapshotForAi.bufferAboveRedLine,
              awakeHours: snapshotForAi.awakeHours,
              basalDrainPct: snapshotForAi.basalDrainPct,
              parasiticDrainPct: snapshotForAi.parasiticDrainPct,
              currentHourlyBasalRate: snapshotForAi.currentHourlyBasalRate,
              isAcceleratedFatigue: snapshotForAi.isAcceleratedFatigue,
              zone: snapshotForAi.zone,
              contingencyMode: snapshotForAi.contingencyMode,
            },
            todaySummary: {
              totalDeepMin,
              totalTenseMin,
              totalFragmentMin,
              totalRecoveryMin,
              recentEvents,
            },
            latestSomatic: latestCheckinForAi
              ? {
                  jawNeck: latestCheckinForAi.jawNeck,
                  breath: latestCheckinForAi.breath,
                  eyes: latestCheckinForAi.eyes,
                  gut: latestCheckinForAi.gut,
                  somaticTotalY: latestCheckinForAi.somaticTotalY,
                  wellnessScore: latestCheckinForAi.wellnessScore,
                }
              : null,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'No se pudo generar la recomendación diaria.');
        }
        setCoachHistory((prev) => [data as StudentCoachRecommendation, ...prev.slice(0, 9)]);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
        setCoachError(
          err instanceof Error ? err.message : 'Error de red al consultar recomendaciones.'
        );
      } finally {
        if (coachAbortRef.current === controller) {
          setCoachLoading(false);
        }
      }
    },
    []
  );

  const handleSaveBaseline = (updated: DailyBaseline) => {
    setState((prev) => ({
      ...prev,
      baselines: {
        ...prev.baselines,
        [updated.date]: updated,
      },
    }));
    setCalibrationOpen(false);
    showToast(`Día inicializado con B0 = ${updated.startBatteryB0.toFixed(1)}%`);

    if (autoCoachEnabled) {
      const nextSnap = computeLiveTelemetry(
        updated,
        todayActivities,
        todayCheckins,
        Date.now(),
        state.basalConfig
      );
      void requestStudentCoach(
        `Calibración matutina (B0 ${updated.startBatteryB0.toFixed(1)}%, sueño ${updated.sleepHrs}h)`,
        nextSnap,
        todayActivities,
        nextSnap.latestCheckin
      );
    }
  };

  const handleTimeWarp = (deltaMinutes: number) => {
    setState((prev) => {
      const curr = prev.baselines[todayStr] ?? createDefaultBaseline(todayStr, nowMs);
      return {
        ...prev,
        baselines: {
          ...prev.baselines,
          [todayStr]: {
            ...curr,
            timeWarpOffsetMin: curr.timeWarpOffsetMin + deltaMinutes,
          },
        },
      };
    });
    showToast(`Reloj de vigilia adelantado +${deltaMinutes / 60}h para prueba basal`);
  };

  const handleResetTimeWarp = () => {
    setState((prev) => {
      const curr = prev.baselines[todayStr] ?? createDefaultBaseline(todayStr, nowMs);
      return {
        ...prev,
        baselines: {
          ...prev.baselines,
          [todayStr]: {
            ...curr,
            timeWarpOffsetMin: 0,
          },
        },
      };
    });
    showToast('Reloj de vigilia restaurado a la hora real');
  };

  const handleLogActivity = (params: {
    type: ActivityTypeId;
    multiplier: DurationMultiplier;
    note?: string;
    source?: 'preset' | 'ai_natural';
    detectedSomatic?: AiParsedLog['detectedSomatic'];
  }) => {
    const preset = ACTIVITY_PRESETS.find((p) => p.id === params.type);
    if (!preset) return;

    const currentNow = Date.now();
    const effectiveTs = currentNow + todayBaseline.timeWarpOffsetMin * 60 * 1000;
    const durationMin = Math.round(preset.defaultMinutes * params.multiplier);
    const energyDelta = Math.round(preset.baseDrainPct * params.multiplier * 10) / 10;
    const nextBattery =
      Math.round(Math.max(0, Math.min(100, liveSnapshot.currentBattery + energyDelta)) * 10) / 10;

    const newAct: ActivityLog = {
      id: `act-${currentNow}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: effectiveTs,
      date: todayStr,
      standardizedType: params.type,
      durationMin,
      multiplier: params.multiplier,
      energyDelta,
      runningBattery: nextBattery,
      powerMode: preset.suggestedMode,
      rawNote: params.note || '',
      source: params.source ?? 'preset',
    };

    const nextTodayActivities = [...todayActivities, newAct];

    setState((prev) => ({
      ...prev,
      baselines: {
        ...prev.baselines,
        [todayStr]: prev.baselines[todayStr] ?? todayBaseline,
      },
      activities: [...prev.activities, newAct],
    }));

    if (params.type === 'deep_work') {
      setDeepWorkNudge(true);
    }

    if (params.detectedSomatic) {
      setPrefillRadars(params.detectedSomatic);
    }

    const labelText = `${preset.shortLabel} (${durationMin}m): ${energyDelta > 0 ? '+' : ''}${energyDelta.toFixed(1)}%`;
    showToast(labelText, newAct.id);

    if (autoCoachEnabled) {
      const nextSnap = computeLiveTelemetry(
        todayBaseline,
        nextTodayActivities,
        todayCheckins,
        currentNow,
        state.basalConfig
      );
      void requestStudentCoach(labelText, nextSnap, nextTodayActivities, nextSnap.latestCheckin);
    }
  };

  const handleLogSomatic = (params: {
    jawNeck: number;
    breath: number;
    eyes: number;
    gut: number;
    wellnessScore: number;
    note: string;
  }) => {
    const currentNow = Date.now();
    const effectiveTs = currentNow + todayBaseline.timeWarpOffsetMin * 60 * 1000;
    const totalY = params.jawNeck + params.breath + params.eyes + params.gut;

    const newCheck: SomaticCheckin = {
      id: `chk-${currentNow}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: effectiveTs,
      date: todayStr,
      jawNeck: params.jawNeck,
      breath: params.breath,
      eyes: params.eyes,
      gut: params.gut,
      somaticTotalY: totalY,
      wellnessScore: params.wellnessScore,
      runningBatteryAtCheck: liveSnapshot.currentBattery,
      awakeHoursAtCheck: Math.round(liveSnapshot.awakeHours * 100) / 100,
      note: params.note,
    };

    const nextTodayCheckins = [...todayCheckins, newCheck];

    setState((prev) => ({
      ...prev,
      baselines: {
        ...prev.baselines,
        [todayStr]: prev.baselines[todayStr] ?? todayBaseline,
      },
      checkins: [...prev.checkins, newCheck],
    }));

    setDeepWorkNudge(false);
    showToast(
      totalY >= 12
        ? `Chequeo somático Y=${totalY} registrado · Alerta amarilla activada`
        : `Chequeo somático Y=${totalY} registrado`
    );

    if (autoCoachEnabled) {
      const nextSnap = computeLiveTelemetry(
        todayBaseline,
        todayActivities,
        nextTodayCheckins,
        currentNow,
        state.basalConfig
      );
      void requestStudentCoach(
        `Chequeo somático (Y=${totalY}/20, Bienestar ${params.wellnessScore}/10)`,
        nextSnap,
        todayActivities,
        newCheck
      );
    }
  };

  const handleDeleteActivity = (id: string) => {
    setState((prev) => ({
      ...prev,
      activities: prev.activities.filter((a) => a.id !== id),
    }));
    setToast(null);
  };

  const handleDeleteCheckin = (id: string) => {
    setState((prev) => ({
      ...prev,
      checkins: prev.checkins.filter((c) => c.id !== id),
    }));
  };

  const handleLoadArchetype = (archetype: PilotArchetype) => {
    const dataset = generatePilotDataset(archetype, Date.now());
    setState((prev) => ({
      ...prev,
      baselines: dataset.baselines,
      activities: dataset.activities,
      checkins: dataset.checkins,
      activeArchetype: dataset.activeArchetype,
    }));
    setSavedDiagnostic(null);
    setCoachHistory([]);
    showToast(`Perfil piloto cargado (${Object.keys(dataset.baselines).length} días listos para OLS)`);
  };

  const handleResetCleanPilot = () => {
    const freshBaseline = createDefaultBaseline(todayStr, Date.now());
    setState((prev) => ({
      baselines: { [todayStr]: freshBaseline },
      activities: [],
      checkins: [],
      regressionHistory: [],
      basalConfig: DEFAULT_BASAL_CONFIG,
      activeArchetype: null,
      scenarios: DEFAULT_PILOT_SCENARIOS,
      personalProfile: prev.personalProfile ?? DEFAULT_PERSONAL_PROFILE,
    }));
    setSavedDiagnostic(null);
    setCoachHistory([]);
    setCalibrationOpen(true);
    setActiveView('cockpit');
    showToast('Piloto reiniciado desde cero. Calibra tu día para comenzar.');
  };

  const handleUpdatePersonalProfile = (next: PersonalCompanionProfile) => {
    setState((prev) => ({
      ...prev,
      personalProfile: next,
    }));
    showToast(`Perfil actualizado · Manada: ${next.dogNames.join(', ')}`);
  };

  const handleUpdateBasalConfig = (next: BasalDrainConfig) => {
    setState((prev) => ({ ...prev, basalConfig: next }));
  };

  const handleUpdateScenario = (
    id: string,
    patch: Partial<Pick<PilotScenario, 'status' | 'notes'>>
  ) => {
    setState((prev) => ({
      ...prev,
      scenarios: prev.scenarios.map((sc) => (sc.id === id ? { ...sc, ...patch } : sc)),
    }));
  };

  const handleSaveDiagnostic = (diag: AiDiagnosticResult) => {
    setSavedDiagnostic(diag);
    if (olsResult) {
      setState((prev) => ({
        ...prev,
        regressionHistory: [
          { ...olsResult, aiDiagnosticSummary: diag },
          ...prev.regressionHistory.slice(0, 14),
        ],
      }));
    }
    showToast('Diagnóstico OLS guardado en Historial');
  };

  const handleClearPrefill = useCallback(() => setPrefillRadars(null), []);

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900 pb-20 md:pb-12">
      <TopNav
        activeView={activeView}
        onSelectView={setActiveView}
        onOpenCalibration={() => {
          setActiveView('cockpit');
          setCalibrationOpen(true);
        }}
      />

      <main className="max-w-7xl mx-auto px-4 sm:px-6 pt-5 sm:pt-7 space-y-6">
        {activeView === 'cockpit' && (
          <>
            <MorningCalibrationDrawer
              baseline={todayBaseline}
              isOpen={calibrationOpen}
              onToggleOpen={() => setCalibrationOpen((o) => !o)}
              onSaveBaseline={handleSaveBaseline}
            />

            <PersonalCompanionBanner
              profile={state.personalProfile ?? DEFAULT_PERSONAL_PROFILE}
              snapshot={liveSnapshot}
              todayPackWalksCount={
                todayActivities.filter(
                  (a) => a.standardizedType === 'embodied' || a.standardizedType === 'nsdr'
                ).length
              }
              onUpdateProfile={handleUpdatePersonalProfile}
              onQuickLog={handleLogActivity}
            />

            {/* Asymmetric 2-Column Desktop Telemetry Cockpit (collapses cleanly on mobile) */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-7 space-y-6">
                <TelemetryHero
                  snapshot={liveSnapshot}
                  baseline={todayBaseline}
                  basalConfig={state.basalConfig}
                  onTimeWarp={handleTimeWarp}
                  onResetTimeWarp={handleResetTimeWarp}
                />

                <StudentCoachPanel
                  recommendation={coachHistory[0] ?? null}
                  history={coachHistory}
                  loading={coachLoading}
                  error={coachError}
                  autoAnalyze={autoCoachEnabled}
                  onToggleAutoAnalyze={() => setAutoCoachEnabled((v) => !v)}
                  onManualAnalyze={() =>
                    void requestStudentCoach(
                      'Evaluación manual de tu estado actual',
                      liveSnapshot,
                      todayActivities,
                      liveSnapshot.latestCheckin
                    )
                  }
                />

                <ActivityMatrix onLogActivity={handleLogActivity} />
              </div>

              <div className="lg:col-span-5 space-y-6">
                <SomaticRadarPanel
                  snapshot={liveSnapshot}
                  deepWorkNudge={deepWorkNudge}
                  prefillRadars={prefillRadars}
                  onClearPrefill={handleClearPrefill}
                  onLogSomatic={handleLogSomatic}
                  onCompleteNsdrReset={() =>
                    handleLogActivity({
                      type: 'nsdr',
                      multiplier: 1,
                      note: 'Reseteo guiado tras Alerta Amarilla',
                      source: 'preset',
                    })
                  }
                />

                <IntradayChart
                  points={liveSnapshot.intradayCurve}
                  basalConfig={state.basalConfig}
                />

                {/* Quick shortcut to End-of-Day Google Sheets Wellness Average */}
                <section className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">
                      Cierre del día en Google Sheets
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Genera y guarda el promedio de tu índice de bienestar con toda la telemetría de hoy
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveView('sheets')}
                    className="px-3.5 py-2 min-h-[40px] bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-lg transition-colors whitespace-nowrap"
                  >
                    Cerrar día en Sheets
                  </button>
                </section>
              </div>
            </div>
          </>
        )}

        {activeView === 'analytics' && (
          <AnalyticsView
            snapshot={liveSnapshot}
            basalConfig={state.basalConfig}
            regression={olsResult}
            totalDaysCount={summaryStats.totalDaysCount}
            avgAwakeHours={summaryStats.avgAwakeHours}
            contingencyDaysCount={summaryStats.contingencyDaysCount}
            savedDiagnostic={savedDiagnostic}
            onSaveDiagnostic={handleSaveDiagnostic}
            onJumpToPilot={() => setActiveView('pilot')}
          />
        )}

        {activeView === 'sheets' && (
          <GoogleSheetsSyncPanel state={state} nowMs={nowMs} onNotify={showToast} />
        )}

        {activeView === 'history' && (
          <HistoryView
            state={state}
            onDeleteActivity={handleDeleteActivity}
            onDeleteCheckin={handleDeleteCheckin}
          />
        )}

        {activeView === 'pilot' && (
          <PilotLabView
            activeArchetype={state.activeArchetype}
            scenarios={state.scenarios}
            basalConfig={state.basalConfig}
            timeWarpOffsetMin={todayBaseline.timeWarpOffsetMin}
            awakeHours={liveSnapshot.awakeHours}
            onLoadArchetype={handleLoadArchetype}
            onResetCleanPilot={handleResetCleanPilot}
            onTimeWarp={handleTimeWarp}
            onResetTimeWarp={handleResetTimeWarp}
            onUpdateBasalConfig={handleUpdateBasalConfig}
            onUpdateScenario={handleUpdateScenario}
          />
        )}
      </main>

      {/* Non-intrusive Action Confirmation Toast with Undo */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-16 md:bottom-6 right-4 left-4 md:left-auto md:w-auto z-50 bg-white border border-slate-200 text-slate-900 px-4 py-3 rounded-xl shadow-lg shadow-slate-900/10 flex items-center justify-between gap-4 text-xs sm:text-sm"
        >
          <span>{toast.text}</span>
          {toast.undoActivityId && (
            <button
              type="button"
              onClick={() => handleDeleteActivity(toast.undoActivityId!)}
              className="text-sky-700 hover:text-sky-800 font-semibold flex items-center gap-1 whitespace-nowrap shrink-0"
            >
              <Undo2 className="w-3.5 h-3.5" />
              Deshacer
            </button>
          )}
        </div>
      )}
    </div>
  );
}
