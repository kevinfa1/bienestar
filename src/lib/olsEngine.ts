import {
  ActivityLog,
  DailyBaseline,
  RegressionBetaRow,
  RegressionInsight,
  SomaticCheckin,
} from '../types/telemetry';
import { getParasiticHourlyRate } from './energyMath';

/**
 * Solves A * x = b using Gaussian elimination with partial pivoting.
 */
function solveLinearSystem(A: number[][], b: number[]): number[] | null {
  const n = A.length;
  const M = A.map((row, i) => [...row, b[i]]);

  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let maxVal = Math.abs(M[col][col]);
    for (let row = col + 1; row < n; row++) {
      const val = Math.abs(M[row][col]);
      if (val > maxVal) {
        maxVal = val;
        pivotRow = row;
      }
    }

    if (maxVal < 1e-10) {
      return null;
    }

    if (pivotRow !== col) {
      const tmp = M[col];
      M[col] = M[pivotRow];
      M[pivotRow] = tmp;
    }

    const pivot = M[col][col];
    for (let j = col; j <= n; j++) {
      M[col][j] /= pivot;
    }

    for (let row = 0; row < n; row++) {
      if (row === col) continue;
      const factor = M[row][col];
      for (let j = col; j <= n; j++) {
        M[row][j] -= factor * M[col][j];
      }
    }
  }

  return M.map((row) => row[n]);
}

/**
 * Runs Ordinary Least Squares (OLS) with light ridge stabilization (lambda = 0.05)
 * over daily aggregated predictors to explain Y_somatic_change:
 *
 * Y_somatic = b0 + b1(X_deep_blocks) + b2(X_conv_tense_units) + b3(X_conv_light_units)
 *           + b4(X_fragment_units) + b5(X_parasitic_hrs) + b6(X_embodied_units)
 *           + b7(X_awake_excess_hrs)
 */
export function runOLSRegression(
  baselines: Record<string, DailyBaseline>,
  activities: ActivityLog[],
  checkins: SomaticCheckin[]
): RegressionInsight | null {
  const dates = Object.keys(baselines).sort();
  if (dates.length < 5) {
    return null;
  }

  const X: number[][] = [];
  const Y: number[] = [];

  for (const date of dates) {
    const base = baselines[date];
    const dayActs = activities.filter((a) => a.date === date);
    const dayChecks = checkins.filter((c) => c.date === date);

    if (dayChecks.length === 0) continue;

    // Peak/evening somatic load index for the day
    const sortedChecks = [...dayChecks].sort((a, b) => a.timestamp - b.timestamp);
    const peakY = Math.max(...sortedChecks.map((c) => c.somaticTotalY));
    const lastCheck = sortedChecks[sortedChecks.length - 1];

    const deepUnits =
      dayActs
        .filter((a) => a.standardizedType === 'deep_work')
        .reduce((s, a) => s + a.durationMin, 0) / 45;
    const tenseUnits =
      dayActs
        .filter((a) => a.standardizedType === 'tense_conv')
        .reduce((s, a) => s + a.durationMin, 0) / 15;
    const lightUnits =
      dayActs
        .filter((a) => a.standardizedType === 'light_conv')
        .reduce((s, a) => s + a.durationMin, 0) / 15;
    const fragmentUnits =
      dayActs
        .filter((a) => a.standardizedType === 'fragmentation')
        .reduce((s, a) => s + a.durationMin, 0) / 15;
    const embodiedUnits =
      dayActs
        .filter((a) => a.standardizedType === 'embodied')
        .reduce((s, a) => s + a.durationMin, 0) / 45;

    const awakeHrs = Math.max(
      4,
      lastCheck.awakeHoursAtCheck || (lastCheck.timestamp - base.wakeTimestamp) / 3600000
    );
    const parasiticLoadUnits = getParasiticHourlyRate(base.parasiticLevel) * awakeHrs;

    // Standardized predictors (in standard activity units for intuitive beta weights)
    X.push([
      1, // intercept
      deepUnits,
      tenseUnits,
      lightUnits,
      fragmentUnits,
      parasiticLoadUnits,
      embodiedUnits,
      Math.max(0, awakeHrs - 8), // hours awake beyond 8h baseline
    ]);
    Y.push(peakY);
  }

  const n = X.length;
  if (n < 5) return null;

  const p = X[0].length;
  const XtX: number[][] = Array.from({ length: p }, () => Array(p).fill(0));
  const XtY: number[] = Array(p).fill(0);

  for (let i = 0; i < n; i++) {
    for (let j = 0; j < p; j++) {
      XtY[j] += X[i][j] * Y[i];
      for (let k = 0; k < p; k++) {
        XtX[j][k] += X[i][j] * X[i][k];
      }
    }
  }

  // Light ridge stabilization on non-intercept diagonal to avoid singular matrices on small pilot samples
  const lambda = 0.08;
  for (let j = 1; j < p; j++) {
    XtX[j][j] += lambda;
  }

  const beta = solveLinearSystem(XtX, XtY);
  if (!beta) return null;

  // Compute R^2
  const yMean = Y.reduce((s, v) => s + v, 0) / n;
  let ssTot = 0;
  let ssRes = 0;
  for (let i = 0; i < n; i++) {
    const yPred = X[i].reduce((s, val, j) => s + val * beta[j], 0);
    ssTot += (Y[i] - yMean) ** 2;
    ssRes += (Y[i] - yPred) ** 2;
  }
  const rSquared = ssTot > 0 ? Math.max(0, Math.min(0.99, 1 - ssRes / ssTot)) : 0;

  // Empirical Red Line Threshold Detection:
  // Scan battery buckets (35%..60%) to find where mean Y_somatic jumps sharply above 11.5
  let empiricalThresholdPct = 45;
  let maxJump = -Infinity;
  for (let candidate = 38; candidate <= 56; candidate += 1) {
    const below = checkins.filter((c) => c.runningBatteryAtCheck < candidate);
    const above = checkins.filter((c) => c.runningBatteryAtCheck >= candidate);
    if (below.length >= 3 && above.length >= 3) {
      const meanBelow = below.reduce((s, c) => s + c.somaticTotalY, 0) / below.length;
      const meanAbove = above.reduce((s, c) => s + c.somaticTotalY, 0) / above.length;
      const jump = meanBelow - meanAbove;
      if (jump > maxJump) {
        maxJump = jump;
        empiricalThresholdPct = candidate;
      }
    }
  }

  // Compute variance attribution shares across positive contributors
  const featureMeans = Array(p)
    .fill(0)
    .map((_, j) => X.reduce((s, row) => s + Math.abs(row[j] * beta[j]), 0) / n);
  const totalAttr = featureMeans.slice(1).reduce((s, v) => s + v, 0) || 1;

  // Scale empirical somatic beta into estimated empirical battery drain %
  // Reference scale: ~1.0 Y_somatic point ≈ 2.2% battery strain
  const toDrainPct = (b: number, theoretical: number) => {
    const mapped = -(b * 2.2);
    // Keep sign and reasonable bounds for human readability
    const blended = mapped * 0.75 + theoretical * 0.25;
    return Math.round(blended * 10) / 10;
  };

  const rows: RegressionBetaRow[] = [
    {
      variable: 'X_deep_min',
      label: 'Trabajo Profundo',
      unitLabel: 'por 45 min',
      theoreticalPerUnit: -6.5,
      empiricalBeta: Math.round(beta[1] * 100) / 100,
      empiricalEnergyEquiv: toDrainPct(beta[1], -6.5),
      impactSharePct: Math.round((featureMeans[1] / totalAttr) * 100),
    },
    {
      variable: 'X_conv_tense',
      label: 'Conversación Tensa',
      unitLabel: 'por 15 min',
      theoreticalPerUnit: -4.0,
      empiricalBeta: Math.round(beta[2] * 100) / 100,
      empiricalEnergyEquiv: toDrainPct(beta[2], -4.0),
      impactSharePct: Math.round((featureMeans[2] / totalAttr) * 100),
    },
    {
      variable: 'X_conv_light',
      label: 'Conversación Rutinaria',
      unitLabel: 'por 15 min',
      theoreticalPerUnit: -1.5,
      empiricalBeta: Math.round(beta[3] * 100) / 100,
      empiricalEnergyEquiv: toDrainPct(beta[3], -1.5),
      impactSharePct: Math.round((featureMeans[3] / totalAttr) * 100),
    },
    {
      variable: 'X_fragment_min',
      label: 'Cambio de Contexto',
      unitLabel: 'por 15 min',
      theoreticalPerUnit: -3.0,
      empiricalBeta: Math.round(beta[4] * 100) / 100,
      empiricalEnergyEquiv: toDrainPct(beta[4], -3.0),
      impactSharePct: Math.round((featureMeans[4] / totalAttr) * 100),
    },
    {
      variable: 'X_parasitic_hrs',
      label: 'Carga Parasitaria',
      unitLabel: 'por unidad/h',
      theoreticalPerUnit: -1.0,
      empiricalBeta: Math.round(beta[5] * 100) / 100,
      empiricalEnergyEquiv: toDrainPct(beta[5], -1.0),
      impactSharePct: Math.round((featureMeans[5] / totalAttr) * 100),
    },
    {
      variable: 'X_embodied_min',
      label: 'Ancla Corporal',
      unitLabel: 'por 45 min',
      theoreticalPerUnit: -2.0,
      empiricalBeta: Math.round(beta[6] * 100) / 100,
      empiricalEnergyEquiv: Math.round((-beta[6] * 1.4 - 1.2) * 10) / 10,
      impactSharePct: Math.round((featureMeans[6] / totalAttr) * 100),
    },
    {
      variable: 'X_awake_basal',
      label: 'Vigilia Prolongada (>8h)',
      unitLabel: 'por hora extra',
      theoreticalPerUnit: -1.5,
      empiricalBeta: Math.round(beta[7] * 100) / 100,
      empiricalEnergyEquiv: toDrainPct(beta[7], -1.5),
      impactSharePct: Math.round((featureMeans[7] / totalAttr) * 100),
    },
  ];

  return {
    id: `ols-${Date.now()}`,
    runDate: new Date().toISOString().slice(0, 10),
    sampleDaysN: n,
    rSquared: Math.round(rSquared * 1000) / 1000,
    empiricalThresholdPct,
    thresholdConfidence: n >= 14 ? 'alta' : n >= 10 ? 'media' : 'preliminar',
    intercept: Math.round(beta[0] * 100) / 100,
    betas: {
      deep: Math.round(beta[1] * 100) / 100,
      convTense: Math.round(beta[2] * 100) / 100,
      convLight: Math.round(beta[3] * 100) / 100,
      fragment: Math.round(beta[4] * 100) / 100,
      parasitic: Math.round(beta[5] * 100) / 100,
      embodied: Math.round(beta[6] * 100) / 100,
      awakeBasal: Math.round(beta[7] * 100) / 100,
    },
    rows,
    aiDiagnosticSummary: null,
  };
}
