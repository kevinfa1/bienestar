import { useState, useEffect, useMemo } from 'react';
import { User } from 'firebase/auth';
import {
  CheckCircle2,
  ExternalLink,
  Loader2,
  LogOut,
  RefreshCw,
  Table2,
  AlertTriangle,
  UploadCloud,
  CalendarCheck2,
  X,
} from 'lucide-react';
import {
  DailyWellnessSummary,
  TelemetryAppState,
} from '../types/telemetry';
import {
  getAccessToken,
  googleSignIn,
  initAuth,
  logoutGoogle,
} from '../lib/googleAuth';
import { computeDailyWellnessSummary } from '../lib/dailyWellness';
import { createDefaultBaseline, getTodayDateStr } from '../lib/energyMath';

interface GoogleSheetsSyncPanelProps {
  state: TelemetryAppState;
  nowMs: number;
  onNotify: (msg: string) => void;
}

const SHEET_ID_STORAGE_KEY = 'pulso_somatico_sheet_id_v1';

function extractSpreadsheetId(input: string): string {
  const trimmed = input.trim();
  const match = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  return match ? match[1] : trimmed;
}

interface PendingConfirmAction {
  title: string;
  description: string;
  details: string[];
  confirmLabel: string;
  run: () => Promise<void>;
}

export function GoogleSheetsSyncPanel({
  state,
  nowMs,
  onNotify,
}: GoogleSheetsSyncPanelProps) {
  const [user, setUser] = useState<User | null>(null);
  const [needsAuth, setNeedsAuth] = useState<boolean>(true);
  const [isLoggingIn, setIsLoggingIn] = useState<boolean>(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [spreadsheetId, setSpreadsheetId] = useState<string>(() => {
    try {
      return localStorage.getItem(SHEET_ID_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  });
  const [sheetInput, setSheetInput] = useState<string>(spreadsheetId);
  const [spreadsheetTitle, setSpreadsheetTitle] = useState<string>('');
  const [sheetReady, setSheetReady] = useState<boolean>(false);

  const todayStr = getTodayDateStr(nowMs);
  const availableDates = useMemo(() => {
    const set = new Set([
      todayStr,
      ...Object.keys(state.baselines),
      ...state.activities.map((a) => a.date),
      ...state.checkins.map((c) => c.date),
    ]);
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [todayStr, state.baselines, state.activities, state.checkins]);

  const [selectedDate, setSelectedDate] = useState<string>(todayStr);

  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [apiError, setApiError] = useState<string | null>(null);
  const [lastSyncInfo, setLastSyncInfo] = useState<string | null>(null);
  const [remoteSummaries, setRemoteSummaries] = useState<DailyWellnessSummary[]>([]);
  const [loadingSummaries, setLoadingSummaries] = useState<boolean>(false);

  // Mandatory custom confirmation dialog state before any mutating Google Sheets API call
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirmAction | null>(null);

  useEffect(() => {
    const unsubscribe = initAuth(
      (authedUser) => {
        setUser(authedUser);
        setNeedsAuth(false);
      },
      () => {
        setUser(null);
        setNeedsAuth(true);
      }
    );
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    try {
      if (spreadsheetId) {
        localStorage.setItem(SHEET_ID_STORAGE_KEY, spreadsheetId);
      }
    } catch {
      // Ignore storage error
    }
  }, [spreadsheetId]);

  const selectedBaseline = useMemo(
    () => state.baselines[selectedDate] ?? createDefaultBaseline(selectedDate, nowMs),
    [state.baselines, selectedDate, nowMs]
  );

  const selectedDayActivities = useMemo(
    () => state.activities.filter((a) => a.date === selectedDate),
    [state.activities, selectedDate]
  );

  const selectedDayCheckins = useMemo(
    () => state.checkins.filter((c) => c.date === selectedDate),
    [state.checkins, selectedDate]
  );

  const livePreviewSummary = useMemo(
    () =>
      computeDailyWellnessSummary({
        date: selectedDate,
        baseline: selectedBaseline,
        activities: selectedDayActivities,
        checkins: selectedDayCheckins,
        basalConfig: state.basalConfig,
        referenceNowMs: nowMs,
      }),
    [selectedDate, selectedBaseline, selectedDayActivities, selectedDayCheckins, state.basalConfig, nowMs]
  );

  const handleGoogleLogin = async () => {
    setIsLoggingIn(true);
    setAuthError(null);
    setApiError(null);
    try {
      const result = await googleSignIn();
      setUser(result.user);
      setNeedsAuth(false);
      onNotify(`Sesión iniciada con ${result.user.email ?? 'Google'}`);
      if (spreadsheetId) {
        void fetchRemoteSummaries(spreadsheetId, result.accessToken);
      }
    } catch (err) {
      setAuthError(
        err instanceof Error
          ? err.message
          : 'No se pudo completar el inicio de sesión con Google.'
      );
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleSignOut = async () => {
    await logoutGoogle();
    setUser(null);
    setNeedsAuth(true);
    setSheetReady(false);
    setRemoteSummaries([]);
    onNotify('Sesión de Google cerrada');
  };

  const requireToken = (): string | null => {
    const token = getAccessToken();
    if (!token) {
      setNeedsAuth(true);
      setApiError('Tu sesión de Google Sheets expiró o no está activa. Inicia sesión nuevamente.');
      return null;
    }
    return token;
  };

  const fetchRemoteSummaries = async (targetId: string, overrideToken?: string) => {
    const token = overrideToken ?? requireToken();
    if (!token || !targetId) return;

    setLoadingSummaries(true);
    setApiError(null);
    try {
      const res = await fetch(
        `/api/sheets/summaries?spreadsheetId=${encodeURIComponent(targetId)}`,
        {
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      const data = await res.json();
      if (res.status === 401) {
        setNeedsAuth(true);
        throw new Error('Token de Google vencido. Vuelve a iniciar sesión con Google.');
      }
      if (!res.ok) {
        throw new Error(data.error || 'No se pudo leer la hoja Daily_Wellness_Summary.');
      }
      setSpreadsheetTitle(data.title || spreadsheetTitle);
      setSheetReady(true);
      setRemoteSummaries(Array.isArray(data.summaries) ? data.summaries : []);
    } catch (err) {
      setApiError(err instanceof Error ? err.message : 'Error leyendo Google Sheets.');
    } finally {
      setLoadingSummaries(false);
    }
  };

  const requestCreateNewSheet = () => {
    if (!requireToken()) return;
    setPendingConfirm({
      title: '¿Crear nueva hoja de cálculo en Google Sheets?',
      description:
        'Se creará un nuevo archivo en tu cuenta de Google Sheets con 5 pestañas estructuradas para registrar tus mediciones y promedios diarios de bienestar.',
      details: [
        'Nombre del archivo: Pulso Somático — Telemetría y Bienestar',
        'Pestañas creadas: Daily_Wellness_Summary, Daily_Baseline, Activity_Logs, Somatic_Checkins y Regression_Insights',
        'Encabezados escritos en la fila 1 de cada pestaña para análisis y pruebas futuras',
      ],
      confirmLabel: 'Confirmar y crear hoja',
      run: async () => {
        const token = requireToken();
        if (!token) return;
        setBusyAction('init');
        setApiError(null);
        try {
          const res = await fetch('/api/sheets/init', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({ title: 'Pulso Somático — Telemetría y Bienestar' }),
          });
          const data = await res.json();
          if (!res.ok) {
            throw new Error(data.error || 'Error al crear la hoja de cálculo.');
          }
          setSpreadsheetId(data.spreadsheetId);
          setSheetInput(data.spreadsheetId);
          setSpreadsheetTitle(data.title || 'Pulso Somático — Telemetría y Bienestar');
          setSheetReady(true);
          setRemoteSummaries([]);
          setLastSyncInfo(`Hoja creada y lista (${data.spreadsheetId.slice(0, 12)}…)`);
          onNotify('Hoja de cálculo de Pulso Somático creada en Google Sheets');
        } catch (err) {
          setApiError(err instanceof Error ? err.message : 'Error creando hoja en Google Sheets.');
        } finally {
          setBusyAction(null);
        }
      },
    });
  };

  const requestConnectExistingSheet = () => {
    const parsedId = extractSpreadsheetId(sheetInput);
    if (!parsedId) {
      setApiError('Ingresa el ID o la URL completa de una hoja de Google Sheets válida.');
      return;
    }
    if (!requireToken()) return;

    setPendingConfirm({
      title: '¿Conectar y preparar esta hoja de Google Sheets?',
      description:
        'El backend inspeccionará la hoja seleccionada y creará únicamente las pestañas faltantes de Pulso Somático (sin borrar tus datos existentes).',
      details: [
        `ID de hoja: ${parsedId}`,
        'Se verificarán o crearán las pestañas Daily_Wellness_Summary, Daily_Baseline, Activity_Logs, Somatic_Checkins y Regression_Insights',
        'Si alguna pestaña está vacía, se escribirán los encabezados en la fila 1',
      ],
      confirmLabel: 'Confirmar y conectar hoja',
      run: async () => {
        const token = requireToken();
        if (!token) return;
        setBusyAction('init');
        setApiError(null);
        try {
          const res = await fetch('/api/sheets/init', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({ spreadsheetId: parsedId }),
          });
          const data = await res.json();
          if (!res.ok) {
            throw new Error(data.error || 'No se pudo conectar la hoja indicada.');
          }
          setSpreadsheetId(data.spreadsheetId);
          setSheetInput(data.spreadsheetId);
          setSpreadsheetTitle(data.title || 'Hoja conectada');
          setSheetReady(true);
          setLastSyncInfo(`Conectado a "${data.title}"`);
          onNotify('Hoja de Google Sheets conectada y preparada');
          await fetchRemoteSummaries(data.spreadsheetId, token);
        } catch (err) {
          setApiError(err instanceof Error ? err.message : 'Error conectando hoja.');
        } finally {
          setBusyAction(null);
        }
      },
    });
  };

  const requestCloseDaySync = () => {
    if (!requireToken()) return;
    if (!spreadsheetId) {
      setApiError('Primero crea una hoja nueva o conecta el ID de tu Google Sheet.');
      return;
    }

    setPendingConfirm({
      title: `¿Cerrar el día ${selectedDate} y guardar en Google Sheets?`,
      description:
        'El servidor calculará el promedio final del índice de bienestar con todas las medidas de telemetría del día y actualizará tu hoja de Google Sheets.',
      details: [
        `Fecha a cerrar: ${selectedDate} · Índice de Bienestar Promedio: ${livePreviewSummary.avgWellnessIndex.toFixed(1)}/100 (${livePreviewSummary.dayStatus})`,
        `Pestaña Daily_Wellness_Summary: se escribirá o actualizará 1 fila de resumen para ${selectedDate}`,
        `Pestañas de telemetría: 1 fila en Daily_Baseline, ${selectedDayActivities.length} en Activity_Logs y ${selectedDayCheckins.length} en Somatic_Checkins`,
      ],
      confirmLabel: 'Confirmar cierre y guardar',
      run: async () => {
        const token = requireToken();
        if (!token) return;
        setBusyAction('close-day');
        setApiError(null);
        try {
          const res = await fetch('/api/sheets/close-day', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              spreadsheetId,
              days: [
                {
                  date: selectedDate,
                  baseline: selectedBaseline,
                  activities: selectedDayActivities,
                  checkins: selectedDayCheckins,
                },
              ],
              basalConfig: state.basalConfig,
              referenceNowMs: nowMs,
            }),
          });
          const data = await res.json();
          if (!res.ok) {
            throw new Error(data.error || 'No se pudo guardar el cierre diario en Google Sheets.');
          }
          const saved: DailyWellnessSummary | undefined = data.summaries?.[0];
          setLastSyncInfo(
            saved
              ? `Día ${saved.date} cerrado · Índice promedio ${saved.avgWellnessIndex.toFixed(1)}/100 guardado en Sheets`
              : `Día ${selectedDate} sincronizado con éxito`
          );
          onNotify(`Cierre del día ${selectedDate} guardado en Google Sheets`);
          await fetchRemoteSummaries(spreadsheetId, token);
        } catch (err) {
          setApiError(err instanceof Error ? err.message : 'Error al cerrar día en Sheets.');
        } finally {
          setBusyAction(null);
        }
      },
    });
  };

  const requestBatchSyncAllDays = () => {
    if (!requireToken()) return;
    if (!spreadsheetId) {
      setApiError('Primero crea una hoja nueva o conecta el ID de tu Google Sheet.');
      return;
    }

    const datesToSync = Object.keys(state.baselines).sort();
    if (datesToSync.length === 0) {
      setApiError('No hay días con calibración en tu historial local para sincronizar.');
      return;
    }

    setPendingConfirm({
      title: `¿Exportar y promediar ${datesToSync.length} días a Google Sheets?`,
      description:
        'Se calculará el promedio diario del índice de bienestar para cada día del piloto y se actualizarán las pestañas en tu hoja de cálculo.',
      details: [
        `Días a procesar: ${datesToSync.length} (${datesToSync[0]} hasta ${datesToSync[datesToSync.length - 1]})`,
        `Pestaña Daily_Wellness_Summary: se escribirán o actualizarán ${datesToSync.length} filas con promedios diarios`,
        `Telemetría completa: ${state.activities.length} actividades y ${state.checkins.length} chequeos somáticos`,
      ],
      confirmLabel: `Confirmar y subir ${datesToSync.length} días`,
      run: async () => {
        const token = requireToken();
        if (!token) return;
        setBusyAction('batch');
        setApiError(null);
        try {
          const daysPayload = datesToSync.map((d) => ({
            date: d,
            baseline: state.baselines[d],
            activities: state.activities.filter((a) => a.date === d),
            checkins: state.checkins.filter((c) => c.date === d),
          }));

          const res = await fetch('/api/sheets/close-day', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              spreadsheetId,
              days: daysPayload,
              basalConfig: state.basalConfig,
              referenceNowMs: nowMs,
            }),
          });
          const data = await res.json();
          if (!res.ok) {
            throw new Error(data.error || 'Error sincronizando lote en Google Sheets.');
          }
          setLastSyncInfo(
            `${datesToSync.length} días promediados y guardados en Daily_Wellness_Summary`
          );
          onNotify(`${datesToSync.length} días sincronizados con Google Sheets`);
          await fetchRemoteSummaries(spreadsheetId, token);
        } catch (err) {
          setApiError(err instanceof Error ? err.message : 'Error en sincronización masiva.');
        } finally {
          setBusyAction(null);
        }
      },
    });
  };

  const handleConfirmExecute = async () => {
    if (!pendingConfirm) return;
    const action = pendingConfirm;
    setPendingConfirm(null);
    await action.run();
  };

  const statusColor =
    livePreviewSummary.dayStatus === 'Óptimo'
      ? 'text-emerald-700'
      : livePreviewSummary.dayStatus === 'Estable'
      ? 'text-sky-700'
      : 'text-rose-600';

  const statusGlyph =
    livePreviewSummary.dayStatus === 'Óptimo'
      ? '●'
      : livePreviewSummary.dayStatus === 'Estable'
      ? '●'
      : '▲';

  return (
    <div className="space-y-6">
      {/* 1. Google Sheets Auth & Spreadsheet Connection Card */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-200">
          <div>
            <h2 className="text-base sm:text-lg font-semibold text-slate-900">
              Backend conectado a Google Sheets y Cierre Diario
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
              Consolida todas tus mediciones de telemetría del día en el servidor y guarda tu promedio diario del índice de bienestar para pruebas futuras.
            </p>
          </div>

          {needsAuth ? (
            <button
              type="button"
              onClick={handleGoogleLogin}
              disabled={isLoggingIn}
              className="inline-flex items-center gap-3 px-4 py-2.5 min-h-[44px] bg-white hover:bg-slate-50 border border-slate-300 rounded-lg text-sm font-medium text-slate-800 shadow-xs transition-colors whitespace-nowrap shrink-0"
            >
              {isLoggingIn ? (
                <Loader2 className="w-4 h-4 animate-spin text-sky-600" />
              ) : (
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 48 48" aria-hidden="true">
                  <path
                    fill="#EA4335"
                    d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                  />
                  <path
                    fill="#4285F4"
                    d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                  />
                  <path
                    fill="#34A853"
                    d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                  />
                </svg>
              )}
              <span>Iniciar sesión con Google</span>
            </button>
          ) : (
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <span className="text-emerald-700 font-semibold">
                ● Conectado · {user?.email || 'Cuenta de Google'}
              </span>
              <button
                type="button"
                onClick={handleSignOut}
                className="px-3 py-1.5 min-h-[36px] bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-700 rounded-lg flex items-center gap-1.5"
              >
                <LogOut className="w-3.5 h-3.5" />
                Salir
              </button>
            </div>
          )}
        </div>

        {authError && (
          <div className="text-xs sm:text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3.5 py-2.5">
            {authError}
          </div>
        )}

        {apiError && (
          <div className="text-xs sm:text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3.5 py-2.5">
            {apiError}
          </div>
        )}

        {/* Sheet Selector / Creator */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-end">
          <div className="lg:col-span-6 space-y-1.5">
            <label htmlFor="sheet-id-input" className="block text-xs font-medium text-slate-700">
              ID o enlace de tu Google Sheet (opcional si creas una nueva)
            </label>
            <input
              id="sheet-id-input"
              type="text"
              value={sheetInput}
              onChange={(e) => setSheetInput(e.target.value)}
              placeholder="Pega la URL de Google Sheets o su ID..."
              className="w-full h-11 px-3.5 bg-slate-50 border border-slate-200 rounded-lg text-sm tabular-telemetry text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-sky-600 focus:bg-white"
            />
          </div>

          <div className="lg:col-span-6 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={requestConnectExistingSheet}
              disabled={needsAuth || busyAction !== null || !sheetInput.trim()}
              className="px-4 py-2.5 min-h-[44px] bg-white hover:bg-slate-50 disabled:opacity-50 border border-slate-200 text-slate-800 text-xs sm:text-sm font-medium rounded-lg transition-colors whitespace-nowrap"
            >
              Conectar hoja existente
            </button>
            <button
              type="button"
              onClick={requestCreateNewSheet}
              disabled={needsAuth || busyAction !== null}
              className="px-4 py-2.5 min-h-[44px] bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white text-xs sm:text-sm font-semibold rounded-lg transition-colors flex items-center gap-2 whitespace-nowrap"
            >
              {busyAction === 'init' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Table2 className="w-4 h-4" />
              )}
              <span>Crear hoja nueva</span>
            </button>
          </div>
        </div>

        {spreadsheetId && (
          <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-slate-600">
              <span className="font-semibold text-slate-800">
                {spreadsheetTitle || 'Hoja configurada'}
              </span>
              <span className="text-slate-300" aria-hidden="true">
                ·
              </span>
              <span className="tabular-telemetry text-slate-500">ID: {spreadsheetId}</span>
              {lastSyncInfo && (
                <>
                  <span className="text-slate-300" aria-hidden="true">
                    ·
                  </span>
                  <span className="text-emerald-700 font-medium">{lastSyncInfo}</span>
                </>
              )}
            </div>

            <a
              href={`https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`}
              target="_blank"
              rel="noreferrer"
              className="text-sky-700 hover:text-sky-800 font-medium inline-flex items-center gap-1 whitespace-nowrap"
            >
              Abrir en Google Sheets
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        )}
      </section>

      {/* 2. End-of-Day Wellness Average Engine Preview + Sync Controls */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              Promedio del Índice de Bienestar al cierre del día
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Calculado con todas las mediciones detectadas durante la jornada (bienestar percibido, calma somática, reserva cognitiva y vigilia basal)
            </p>
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="close-date-select" className="text-xs text-slate-500">
              Día:
            </label>
            <select
              id="close-date-select"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="h-10 px-3 bg-slate-50 border border-slate-200 rounded-lg text-xs tabular-telemetry text-slate-900 focus:outline-none focus:border-sky-600"
            >
              {availableDates.map((d) => (
                <option key={d} value={d}>
                  {d} {d === todayStr ? '(Hoy)' : ''}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Main Wellness Index Hero + 4 Pillar Breakdown */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
          <div className="lg:col-span-4 space-y-2">
            <p className="text-xs font-medium text-slate-500">
              Índice de Bienestar Promedio ({selectedDate})
            </p>
            <div className="flex items-baseline gap-2">
              <span className={`text-5xl font-bold tabular-telemetry ${statusColor}`}>
                {livePreviewSummary.avgWellnessIndex.toFixed(1)}
              </span>
              <span className="text-sm font-mono text-slate-400">/ 100</span>
            </div>
            <p className={`text-sm font-semibold ${statusColor}`}>
              {statusGlyph} Jornada {livePreviewSummary.dayStatus}
            </p>
            <p className="text-xs text-slate-500 tabular-telemetry">
              {livePreviewSummary.activitiesCount} actividades · {livePreviewSummary.checkinsCount} chequeos somáticos · {livePreviewSummary.totalAwakeHrs.toFixed(1)}h vigilia
            </p>
          </div>

          <div className="lg:col-span-8 grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5">
              <p className="text-[11px] text-slate-500">Bienestar percibido (35%)</p>
              <p className="mt-1 text-lg font-bold tabular-telemetry text-slate-900">
                {livePreviewSummary.avgPerceivedWellness.toFixed(1)}
                <span className="text-xs font-normal text-slate-400"> /10</span>
              </p>
              <p className="text-[11px] tabular-telemetry text-sky-700 mt-0.5">
                {livePreviewSummary.pillars?.perceivedScore.toFixed(0)} pts
              </p>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5">
              <p className="text-[11px] text-slate-500">Calma somática (25%)</p>
              <p className="mt-1 text-lg font-bold tabular-telemetry text-slate-900">
                Y {livePreviewSummary.avgSomaticY.toFixed(1)}
                <span className="text-xs font-normal text-slate-400"> /20</span>
              </p>
              <p className="text-[11px] tabular-telemetry text-sky-700 mt-0.5">
                {livePreviewSummary.pillars?.somaticCalmScore.toFixed(0)} pts · Pico {livePreviewSummary.peakSomaticY}
              </p>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5">
              <p className="text-[11px] text-slate-500">Reserva cognitiva (25%)</p>
              <p className="mt-1 text-lg font-bold tabular-telemetry text-slate-900">
                {livePreviewSummary.avgBattery.toFixed(1)}%
              </p>
              <p className="text-[11px] tabular-telemetry text-slate-500 mt-0.5">
                Mín {livePreviewSummary.minBattery.toFixed(0)}% · Cierre {livePreviewSummary.endBattery.toFixed(0)}%
              </p>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5">
              <p className="text-[11px] text-slate-500">Higiene basal (15%)</p>
              <p className="mt-1 text-lg font-bold tabular-telemetry text-slate-900">
                -{livePreviewSummary.totalBasalDrainPct.toFixed(1)}%
              </p>
              <p className="text-[11px] tabular-telemetry text-emerald-700 mt-0.5">
                Recup. {livePreviewSummary.recoveryNsdrMin}m · {livePreviewSummary.pillars?.hygieneScore.toFixed(0)} pts
              </p>
            </div>
          </div>
        </div>

        {/* Action Bar */}
        <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-slate-500">
            Al guardar, el backend registra el promedio diario en <span className="font-mono text-slate-700">Daily_Wellness_Summary</span> junto con toda la telemetría del día.
          </p>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={requestBatchSyncAllDays}
              disabled={needsAuth || !spreadsheetId || busyAction !== null}
              className="px-4 py-2.5 min-h-[44px] bg-white hover:bg-slate-50 disabled:opacity-50 border border-slate-200 text-slate-800 text-xs sm:text-sm font-medium rounded-lg transition-colors flex items-center gap-2 whitespace-nowrap"
            >
              {busyAction === 'batch' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <UploadCloud className="w-4 h-4 text-sky-600" />
              )}
              <span>Subir todos los días ({Object.keys(state.baselines).length})</span>
            </button>

            <button
              type="button"
              onClick={requestCloseDaySync}
              disabled={needsAuth || !spreadsheetId || busyAction !== null}
              className="px-4 py-2.5 min-h-[44px] bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white text-xs sm:text-sm font-semibold rounded-lg transition-colors flex items-center gap-2 whitespace-nowrap"
            >
              {busyAction === 'close-day' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <CalendarCheck2 className="w-4 h-4" />
              )}
              <span>Cerrar día y guardar promedio</span>
            </button>
          </div>
        </div>
      </section>

      {/* 3. Persisted Longitudinal Wellness Averages Read Directly From Google Sheets */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              Promedios diarios guardados en Google Sheets (Daily_Wellness_Summary)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Dataset longitudinal listo para tus pruebas futuras y comparativas entre jornadas
            </p>
          </div>

          <button
            type="button"
            onClick={() => void fetchRemoteSummaries(spreadsheetId)}
            disabled={needsAuth || !spreadsheetId || loadingSummaries}
            className="px-3.5 py-2 min-h-[40px] bg-slate-50 hover:bg-slate-100 disabled:opacity-50 border border-slate-200 text-slate-700 text-xs font-medium rounded-lg flex items-center gap-1.5 whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingSummaries ? 'animate-spin' : ''}`} />
            <span>Actualizar desde Sheets</span>
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-xs text-slate-500 bg-slate-50">
                <th className="py-3 px-4 font-medium">Fecha</th>
                <th className="py-3 px-4 font-medium text-right">Índice Bienestar</th>
                <th className="py-3 px-4 font-medium text-right">Percibido (1-10)</th>
                <th className="py-3 px-4 font-medium text-right">Prom. Somático Y</th>
                <th className="py-3 px-4 font-medium text-right">B0 → Cierre</th>
                <th className="py-3 px-4 font-medium text-right">Vigilia / Basal</th>
                <th className="py-3 px-4 font-medium text-right">Estudio / NSDR</th>
                <th className="py-3 px-4 font-medium">Estado</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {!sheetReady || remoteSummaries.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-500 text-sm">
                    {needsAuth
                      ? 'Inicia sesión con Google para conectar tu hoja de cálculo y consultar tus promedios diarios.'
                      : !spreadsheetId
                      ? 'Crea una hoja nueva o conecta el ID de tu Google Sheet arriba.'
                      : 'Aún no hay cierres diarios guardados en Daily_Wellness_Summary. Pulsa "Cerrar día y guardar promedio".'}
                  </td>
                </tr>
              ) : (
                remoteSummaries.map((row) => (
                  <tr key={row.date} className="hover:bg-slate-50/80">
                    <td className="py-3 px-4 tabular-telemetry text-xs font-medium text-slate-800 whitespace-nowrap">
                      {row.date}
                    </td>
                    <td
                      className={`py-3 px-4 text-right tabular-telemetry font-bold ${
                        row.avgWellnessIndex >= 75
                          ? 'text-emerald-700'
                          : row.avgWellnessIndex >= 55
                          ? 'text-sky-700'
                          : 'text-rose-600'
                      }`}
                    >
                      {row.avgWellnessIndex.toFixed(1)} / 100
                    </td>
                    <td className="py-3 px-4 text-right tabular-telemetry text-slate-700">
                      {row.avgPerceivedWellness.toFixed(1)}
                    </td>
                    <td className="py-3 px-4 text-right tabular-telemetry text-slate-700">
                      {row.avgSomaticY.toFixed(1)} (pico {row.peakSomaticY})
                    </td>
                    <td className="py-3 px-4 text-right tabular-telemetry text-xs text-slate-700 whitespace-nowrap">
                      {row.startBatteryB0.toFixed(0)}% → {row.endBattery.toFixed(0)}%
                    </td>
                    <td className="py-3 px-4 text-right tabular-telemetry text-xs text-amber-700 whitespace-nowrap">
                      {row.totalAwakeHrs.toFixed(1)}h · -{row.totalBasalDrainPct.toFixed(1)}%
                    </td>
                    <td className="py-3 px-4 text-right tabular-telemetry text-xs text-slate-600 whitespace-nowrap">
                      {row.deepWorkMin}m / {row.recoveryNsdrMin}m
                    </td>
                    <td className="py-3 px-4 text-xs font-semibold whitespace-nowrap">
                      <span
                        className={
                          row.dayStatus === 'Óptimo'
                            ? 'text-emerald-700'
                            : row.dayStatus === 'Estable'
                            ? 'text-sky-700'
                            : 'text-rose-600'
                        }
                      >
                        {row.dayStatus}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* MANDATORY Explicit Confirmation Dialog for Mutating Google Sheets API Calls */}
      {pendingConfirm && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="sheets-confirm-title"
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="bg-white border border-slate-200 rounded-xl max-w-lg w-full p-6 shadow-xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0" />
                <h3 id="sheets-confirm-title" className="text-base font-semibold text-slate-900">
                  {pendingConfirm.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPendingConfirm(null)}
                className="p-1 text-slate-400 hover:text-slate-700 rounded"
                aria-label="Cerrar diálogo"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-sm text-slate-600 leading-relaxed">{pendingConfirm.description}</p>

            <ul className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-1.5 text-xs text-slate-700">
              {pendingConfirm.details.map((line, i) => (
                <li key={i} className="flex items-start gap-2">
                  <CheckCircle2 className="w-3.5 h-3.5 text-sky-600 shrink-0 mt-0.5" />
                  <span>{line}</span>
                </li>
              ))}
            </ul>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setPendingConfirm(null)}
                className="px-4 py-2 min-h-[42px] bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-sm font-medium rounded-lg"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmExecute()}
                className="px-4 py-2 min-h-[42px] bg-sky-600 hover:bg-sky-700 text-white text-sm font-semibold rounded-lg"
              >
                {pendingConfirm.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
