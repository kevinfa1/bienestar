import { useState, useEffect } from 'react';
import { Loader2, Play, Pause, RotateCcw, CheckCircle2 } from 'lucide-react';
import {
  AiInterventionProtocol,
  LiveTelemetrySnapshot,
} from '../types/telemetry';

interface SomaticRadarPanelProps {
  snapshot: LiveTelemetrySnapshot;
  deepWorkNudge: boolean;
  prefillRadars?: { jawNeck?: number; breath?: number; eyes?: number; gut?: number } | null;
  onClearPrefill: () => void;
  onLogSomatic: (params: {
    jawNeck: number;
    breath: number;
    eyes: number;
    gut: number;
    wellnessScore: number;
    note: string;
  }) => void;
  onCompleteNsdrReset: () => void;
}

const AXES = [
  { key: 'jawNeck', label: 'Mandíbula / Cuello', short: 'Mandíbula' },
  { key: 'breath', label: 'Respiración superficial', short: 'Respiración' },
  { key: 'eyes', label: 'Fatiga ocular / Túnel', short: 'Ojos' },
  { key: 'gut', label: 'Inquietud visceral', short: 'Víscera' },
] as const;

type AxisKey = (typeof AXES)[number]['key'];

export function SomaticRadarPanel({
  snapshot,
  deepWorkNudge,
  prefillRadars,
  onClearPrefill,
  onLogSomatic,
  onCompleteNsdrReset,
}: SomaticRadarPanelProps) {
  const [radars, setRadars] = useState<Record<AxisKey, number>>({
    jawNeck: snapshot.latestCheckin?.jawNeck ?? 2,
    breath: snapshot.latestCheckin?.breath ?? 2,
    eyes: snapshot.latestCheckin?.eyes ?? 2,
    gut: snapshot.latestCheckin?.gut ?? 1,
  });
  const [wellnessScore, setWellnessScore] = useState<number>(
    snapshot.latestCheckin?.wellnessScore ?? 7
  );
  const [note, setNote] = useState('');

  // Yellow Light Gemini Intervention state
  const [protocol, setProtocol] = useState<AiInterventionProtocol | null>(null);
  const [loadingProtocol, setLoadingProtocol] = useState(false);
  const [protocolError, setProtocolError] = useState<string | null>(null);
  const [remainingSec, setRemainingSec] = useState<number>(180);
  const [timerRunning, setTimerRunning] = useState(false);

  useEffect(() => {
    if (prefillRadars) {
      setRadars((prev) => ({
        jawNeck: prefillRadars.jawNeck ?? prev.jawNeck,
        breath: prefillRadars.breath ?? prev.breath,
        eyes: prefillRadars.eyes ?? prev.eyes,
        gut: prefillRadars.gut ?? prev.gut,
      }));
      onClearPrefill();
    }
  }, [prefillRadars, onClearPrefill]);

  useEffect(() => {
    if (!timerRunning) return;
    if (remainingSec <= 0) {
      setTimerRunning(false);
      return;
    }
    const id = window.setInterval(() => {
      setRemainingSec((s) => (s > 0 ? s - 1 : 0));
    }, 1000);
    return () => window.clearInterval(id);
  }, [timerRunning, remainingSec]);

  const draftTotalY = radars.jawNeck + radars.breath + radars.eyes + radars.gut;
  const isYellowTriggered =
    draftTotalY >= 12 || snapshot.zone === 'YELLOW_WARNING' || snapshot.zone === 'RED_LINE';

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onLogSomatic({
      ...radars,
      wellnessScore,
      note: note.trim(),
    });
    setNote('');
  };

  const handleRequestIntervention = async () => {
    setLoadingProtocol(true);
    setProtocolError(null);
    try {
      const res = await fetch('/api/ai/intervention', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          battery: snapshot.currentBattery,
          awakeHours: snapshot.awakeHours,
          somaticTotalY: Math.max(draftTotalY, snapshot.latestSomaticY ?? draftTotalY),
          radars,
          note,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'No se pudo generar el protocolo somático.');
      }
      setProtocol(data as AiInterventionProtocol);
      setRemainingSec(data.durationSeconds || 180);
      setTimerRunning(false);
    } catch (err) {
      setProtocolError(err instanceof Error ? err.message : 'Error de red al consultar Gemini.');
    } finally {
      setLoadingProtocol(false);
    }
  };

  // SVG 4-Axis Radar Geometry
  const cx = 86;
  const cy = 86;
  const maxR = 54;
  const rVal = (v: number) => (v / 5) * maxR;
  const polygonPoints = [
    `${cx},${cy - rVal(radars.jawNeck)}`,
    `${cx + rVal(radars.breath)},${cy}`,
    `${cx},${cy + rVal(radars.eyes)}`,
    `${cx - rVal(radars.gut)},${cy}`,
  ].join(' ');

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  return (
    <section
      aria-label="Radar somático de 4 ejes"
      className={`bg-white border rounded-xl p-5 space-y-5 transition-colors ${
        isYellowTriggered ? 'border-amber-300' : 'border-slate-200'
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Chequeo somático de 4 ejes (10 s)
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Variable objetivo Y (4–20) · dispara Luz Amarilla artificial en Y &ge; 12
          </p>
        </div>

        <div className="text-right tabular-telemetry">
          <span
            className={`text-lg font-bold ${
              draftTotalY >= 12 ? 'text-amber-700' : 'text-sky-700'
            }`}
          >
            Y = {draftTotalY}
          </span>
          <span className="text-xs text-slate-400 ml-1">/ 20</span>
        </div>
      </div>

      {deepWorkNudge && (
        <div className="bg-sky-50 border border-sky-200 rounded-lg px-3.5 py-2.5 text-xs text-sky-900">
          Bloque de Trabajo Profundo registrado. Puntúa tus 4 señales somáticas ahora para calibrar el impacto real en tu regresión OLS.
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-center">
          {/* 4 Horizontal 1-5 Selector Rows */}
          <div className="xl:col-span-8 space-y-3">
            {AXES.map((axis) => (
              <div
                key={axis.key}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-2"
              >
                <span className="text-xs sm:text-sm text-slate-700 font-medium">{axis.label}</span>
                <div className="grid grid-cols-5 gap-1.5 sm:w-56">
                  {[1, 2, 3, 4, 5].map((score) => {
                    const active = radars[axis.key] === score;
                    const high = score >= 4;
                    return (
                      <button
                        key={score}
                        type="button"
                        onClick={() => setRadars((prev) => ({ ...prev, [axis.key]: score }))}
                        className={`min-h-[40px] rounded-md text-xs font-semibold tabular-telemetry border transition-colors ${
                          active
                            ? high
                              ? 'bg-amber-100 text-amber-900 border-amber-300'
                              : 'bg-sky-100 text-sky-900 border-sky-300'
                            : 'bg-slate-50 text-slate-600 border-slate-200 hover:border-slate-300 hover:text-slate-900'
                        }`}
                      >
                        {score}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>

          {/* 4-Axis Scientific Polygon Radar SVG */}
          <div className="xl:col-span-4 flex justify-center">
            <svg
              viewBox="0 0 172 172"
              className="w-40 h-40 shrink-0"
              role="img"
              aria-label="Polígono radar somático de 4 ejes"
            >
              {[1, 2, 3, 4, 5].map((lvl) => {
                const r = (lvl / 5) * maxR;
                const pts = `${cx},${cy - r} ${cx + r},${cy} ${cx},${cy + r} ${cx - r},${cy}`;
                return (
                  <polygon
                    key={lvl}
                    points={pts}
                    fill="none"
                    stroke={lvl === 3 ? '#CBD5E1' : '#E2E8F0'}
                    strokeWidth="1"
                  />
                );
              })}
              <line x1={cx} y1={cy - maxR} x2={cx} y2={cy + maxR} stroke="#E2E8F0" strokeWidth="1" />
              <line x1={cx - maxR} y1={cy} x2={cx + maxR} y2={cy} stroke="#E2E8F0" strokeWidth="1" />

              <polygon
                points={polygonPoints}
                fill={draftTotalY >= 12 ? 'rgba(217, 119, 6, 0.22)' : 'rgba(2, 132, 199, 0.18)'}
                stroke={draftTotalY >= 12 ? '#D97706' : '#0284C7'}
                strokeWidth="2"
              />

              <text x={cx} y={16} textAnchor="middle" className="fill-slate-500 text-[9px] font-mono">
                MANDÍBULA
              </text>
              <text x={166} y={cy + 3} textAnchor="end" className="fill-slate-500 text-[9px] font-mono">
                RESP
              </text>
              <text x={cx} y={162} textAnchor="middle" className="fill-slate-500 text-[9px] font-mono">
                OJOS
              </text>
              <text x={6} y={cy + 3} textAnchor="start" className="fill-slate-500 text-[9px] font-mono">
                VÍSCERA
              </text>
            </svg>
          </div>
        </div>

        {/* Perceived Wellness Slider + 1-line note */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-slate-100">
          <div className="space-y-1">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="wellness-score" className="text-slate-700 font-medium">
                Bienestar percibido (1–10)
              </label>
              <span className="tabular-telemetry text-slate-900 font-semibold">
                {wellnessScore} / 10
              </span>
            </div>
            <input
              id="wellness-score"
              type="range"
              min={1}
              max={10}
              value={wellnessScore}
              onChange={(e) => setWellnessScore(Number(e.target.value))}
              className="w-full accent-sky-600 h-8 cursor-pointer"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="somatic-note" className="block text-xs text-slate-700 font-medium">
              Nota breve (opcional)
            </label>
            <input
              id="somatic-note"
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Ej: cuello rígido tras 90m frente a pantalla"
              className="w-full h-10 px-3 bg-slate-50 border border-slate-200 rounded-lg text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-sky-600 focus:bg-white"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className={`text-xs font-medium ${draftTotalY >= 12 ? 'text-amber-700' : 'text-slate-500'}`}>
            {draftTotalY >= 12
              ? '▲ Carga somática elevada: cambia a Modo Seguro o realiza pausa vagal'
              : '● Señales somáticas dentro del rango nominal'}
          </span>
          <button
            type="submit"
            className="px-4 py-2.5 min-h-[44px] bg-sky-600 hover:bg-sky-700 text-white font-semibold text-sm rounded-lg transition-colors whitespace-nowrap"
          >
            Registrar estado somático
          </button>
        </div>
      </form>

      {/* Real-Time "Yellow Light" Intervention (Gemini 3.1 Flash-Lite) */}
      {isYellowTriggered && (
        <div className="pt-4 border-t border-amber-200 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm font-semibold text-amber-800">
                ▲ Intervención de Luz Amarilla (Reseteo 3 min)
              </p>
              <p className="text-xs text-slate-600 mt-0.5">
                Genera un protocolo autonómico dirigido al eje con mayor tensión activa.
              </p>
            </div>
            <button
              type="button"
              onClick={handleRequestIntervention}
              disabled={loadingProtocol}
              className="px-4 py-2 min-h-[44px] bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white font-semibold text-xs sm:text-sm rounded-lg transition-colors flex items-center gap-2 whitespace-nowrap"
            >
              {loadingProtocol && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>{protocol ? 'Regenerar protocolo' : 'Generar reseteo 3 min (IA)'}</span>
            </button>
          </div>

          {protocolError && (
            <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
              {protocolError}
            </p>
          )}

          {protocol && (
            <div className="bg-amber-50/60 border border-amber-200 rounded-lg p-4 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-amber-950">{protocol.title}</h3>
                  <p className="text-xs text-amber-900/80 mt-0.5">
                    Eje prioritario: {protocol.targetAxis} · {protocol.physiologicalReason}
                  </p>
                </div>

                {/* Built-in 3-min countdown timer */}
                <div className="flex items-center gap-2">
                  <span className="text-xl font-bold tabular-telemetry text-amber-800 mr-1">
                    {formatTimer(remainingSec)}
                  </span>
                  <button
                    type="button"
                    onClick={() => setTimerRunning((r) => !r)}
                    className="min-h-[36px] min-w-[36px] flex items-center justify-center bg-amber-100 hover:bg-amber-200 border border-amber-300 rounded-md text-amber-900"
                    aria-label={timerRunning ? 'Pausar temporizador' : 'Iniciar temporizador'}
                  >
                    {timerRunning ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTimerRunning(false);
                      setRemainingSec(protocol.durationSeconds || 180);
                    }}
                    className="min-h-[36px] min-w-[36px] flex items-center justify-center bg-white hover:bg-slate-100 border border-slate-200 rounded-md text-slate-600"
                    aria-label="Reiniciar temporizador"
                  >
                    <RotateCcw className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <ol className="space-y-2">
                {protocol.steps.map((st, idx) => (
                  <li
                    key={idx}
                    className="text-xs sm:text-sm text-slate-800 flex items-start gap-2.5 bg-white border border-amber-200/80 rounded-md px-3 py-2"
                  >
                    <span className="tabular-telemetry text-amber-700 font-semibold shrink-0">
                      0{idx + 1}. ({st.seconds}s)
                    </span>
                    <div>
                      <span className="font-semibold text-slate-900">{st.phase}:</span>{' '}
                      <span className="text-slate-700">{st.instruction}</span>
                    </div>
                  </li>
                ))}
              </ol>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-amber-200/80">
                <p className="text-xs text-slate-600">{protocol.postActionAdvice}</p>
                <button
                  type="button"
                  onClick={() => {
                    onCompleteNsdrReset();
                    setProtocol(null);
                    setTimerRunning(false);
                  }}
                  className="px-3.5 py-2 min-h-[40px] bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-lg flex items-center gap-1.5 whitespace-nowrap"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  Registrar NSDR completado (+4.0%)
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
