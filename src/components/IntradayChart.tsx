import { useState } from 'react';
import { BasalDrainConfig, IntradayPoint } from '../types/telemetry';

interface IntradayChartProps {
  points: IntradayPoint[];
  basalConfig: BasalDrainConfig;
}

export function IntradayChart({ points, basalConfig }: IntradayChartProps) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const width = 680;
  const height = 240;
  const padLeft = 42;
  const padRight = 18;
  const padTop = 18;
  const padBottom = 34;

  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const safePoints = points.length > 0 ? points : [];
  const maxAwake = Math.max(8, ...safePoints.map((p) => p.awakeHours), 1);

  const toX = (awakeHrs: number) => padLeft + (awakeHrs / maxAwake) * plotW;
  const toY = (batteryPct: number) =>
    padTop + ((100 - Math.max(0, Math.min(100, batteryPct))) / 100) * plotH;

  const totalPath = safePoints
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${toX(p.awakeHours).toFixed(1)} ${toY(p.totalBattery).toFixed(1)}`)
    .join(' ');

  const basalPath = safePoints
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${toX(p.awakeHours).toFixed(1)} ${toY(p.basalOnlyBattery).toFixed(1)}`)
    .join(' ');

  const areaPath =
    safePoints.length > 1
      ? `${totalPath} L ${toX(safePoints[safePoints.length - 1].awakeHours).toFixed(1)} ${toY(0).toFixed(1)} L ${toX(
          safePoints[0].awakeHours
        ).toFixed(1)} ${toY(0).toFixed(1)} Z`
      : '';

  const redY = toY(basalConfig.redLinePct);
  const yellowY = toY(basalConfig.yellowLinePct);

  const activePoint =
    hoveredIdx !== null && safePoints[hoveredIdx]
      ? safePoints[hoveredIdx]
      : safePoints[safePoints.length - 1];

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm sm:text-base font-semibold text-slate-900">
            Curva intradía vs. Línea Roja ({basalConfig.redLinePct}%)
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Línea sólida: batería total · Línea punteada: solo drenaje basal y parasitario
          </p>
        </div>

        {/* Crosshair HUD Readout */}
        {activePoint && (
          <div className="text-right tabular-telemetry text-xs space-y-0.5">
            <div className="text-slate-800 font-semibold">
              {activePoint.timeLabel} · {activePoint.awakeHours.toFixed(1)}h despierto
            </div>
            <div className="text-slate-500">
              Total <span className="text-sky-700 font-semibold">{activePoint.totalBattery.toFixed(1)}%</span> · Basal{' '}
              <span className="text-amber-700 font-medium">{activePoint.basalOnlyBattery.toFixed(1)}%</span>
            </div>
          </div>
        )}
      </div>

      <div className="relative w-full overflow-x-auto">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-auto min-w-[320px] select-none cursor-crosshair"
          role="img"
          aria-label="Gráfica de energía cognitiva intradía y curva de drenaje basal"
          onMouseLeave={() => setHoveredIdx(null)}
        >
          <defs>
            <linearGradient id="batteryFillLight" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#0284C7" stopOpacity="0.16" />
              <stop offset="100%" stopColor="#0284C7" stopOpacity="0.0" />
            </linearGradient>
          </defs>

          {/* Horizontal Y gridlines */}
          {[25, 50, 75, 100].map((val) => {
            const y = toY(val);
            return (
              <g key={val}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={width - padRight}
                  y2={y}
                  stroke="#E2E8F0"
                  strokeWidth="1"
                />
                <text
                  x={padLeft - 8}
                  y={y + 4}
                  textAnchor="end"
                  className="fill-slate-500 text-[10px] font-mono"
                >
                  {val}%
                </text>
              </g>
            );
          })}

          {/* 50% Yellow Warning Line */}
          <line
            x1={padLeft}
            y1={yellowY}
            x2={width - padRight}
            y2={yellowY}
            stroke="#D97706"
            strokeOpacity="0.55"
            strokeDasharray="3 4"
            strokeWidth="1"
          />

          {/* 45% Red Line Floor */}
          <line
            x1={padLeft}
            y1={redY}
            x2={width - padRight}
            y2={redY}
            stroke="#E11D48"
            strokeOpacity="0.85"
            strokeDasharray="5 4"
            strokeWidth="1.5"
          />
          <text
            x={width - padRight - 4}
            y={redY - 5}
            textAnchor="end"
            className="fill-rose-600 text-[10px] font-mono font-medium"
          >
            Línea Roja {basalConfig.redLinePct}%
          </text>

          {/* 14h Basal Acceleration Vertical Marker */}
          {maxAwake >= basalConfig.thresholdHours && (
            <g>
              <line
                x1={toX(basalConfig.thresholdHours)}
                y1={padTop}
                x2={toX(basalConfig.thresholdHours)}
                y2={height - padBottom}
                stroke="#D97706"
                strokeOpacity="0.5"
                strokeDasharray="2 3"
                strokeWidth="1"
              />
              <text
                x={toX(basalConfig.thresholdHours) - 4}
                y={padTop + 12}
                textAnchor="end"
                className="fill-amber-700 text-[10px] font-mono"
              >
                {basalConfig.thresholdHours}h aceleración
              </text>
            </g>
          )}

          {/* Subtle gradient under Total Battery */}
          {areaPath && <path d={areaPath} fill="url(#batteryFillLight)" />}

          {/* Basal-only reference curve (dashed amber) */}
          {basalPath && (
            <path
              d={basalPath}
              fill="none"
              stroke="#D97706"
              strokeWidth="1.5"
              strokeDasharray="4 4"
              strokeOpacity="0.8"
            />
          )}

          {/* Total Battery primary solid line */}
          {totalPath && (
            <path
              d={totalPath}
              fill="none"
              stroke="#0284C7"
              strokeWidth="2.5"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          )}

          {/* Interactive hover vertical crosshair */}
          {hoveredIdx !== null && safePoints[hoveredIdx] && (
            <line
              x1={toX(safePoints[hoveredIdx].awakeHours)}
              y1={padTop}
              x2={toX(safePoints[hoveredIdx].awakeHours)}
              y2={height - padBottom}
              stroke="#64748B"
              strokeOpacity="0.45"
              strokeWidth="1"
            />
          )}

          {/* Data nodes */}
          {safePoints.map((pt, i) => {
            const cx = toX(pt.awakeHours);
            const cy = toY(pt.totalBattery);
            const isEvent =
              pt.delta !== undefined || pt.somaticY !== undefined || i === safePoints.length - 1;
            const isHovered = hoveredIdx === i;

            return (
              <g key={`${pt.timeMs}-${i}`}>
                {isEvent && (
                  <circle
                    cx={cx}
                    cy={cy}
                    r={isHovered ? 5.5 : 3.5}
                    className={
                      pt.totalBattery < basalConfig.redLinePct
                        ? 'fill-rose-600 stroke-white'
                        : pt.somaticY && pt.somaticY >= 12
                        ? 'fill-amber-500 stroke-white'
                        : 'fill-sky-600 stroke-white'
                    }
                    strokeWidth="1.75"
                  />
                )}
                <circle
                  cx={cx}
                  cy={cy}
                  r={14}
                  fill="transparent"
                  onMouseEnter={() => setHoveredIdx(i)}
                  onClick={() => setHoveredIdx(i)}
                />
              </g>
            );
          })}

          {/* X Axis labels (hours awake) */}
          {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
            const h = maxAwake * frac;
            return (
              <text
                key={frac}
                x={toX(h)}
                y={height - 10}
                textAnchor="middle"
                className="fill-slate-500 text-[10px] font-mono"
              >
                {h.toFixed(0)}h
              </text>
            );
          })}
        </svg>
      </div>

      {activePoint && (
        <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
          <span className="truncate">
            Punto seleccionado:{' '}
            <span className="text-slate-900 font-medium">{activePoint.eventLabel}</span>
          </span>
          {activePoint.delta !== undefined && (
            <span
              className={`tabular-telemetry font-semibold ml-2 shrink-0 ${
                activePoint.delta > 0 ? 'text-emerald-700' : 'text-sky-700'
              }`}
            >
              {activePoint.delta > 0 ? '+' : ''}
              {activePoint.delta.toFixed(1)}%
            </span>
          )}
        </div>
      )}
    </div>
  );
}
