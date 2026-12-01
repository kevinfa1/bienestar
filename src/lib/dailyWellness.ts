import type {
  ActivityLog,
  BasalDrainConfig,
  DailyBaseline,
  DailyWellnessSummary,
  SomaticCheckin,
} from '../types/telemetry';
import {
  calculateProgressiveBasalDrain,
  getParasiticHourlyRate,
} from './energyMath';

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

function round2(val: number): number {
  return Math.round(val * 100) / 100;
}

/**
 * Computes the end-of-day averaged Wellness Index (0–100) and complete daily telemetry
 * metrics from all measurements detected throughout the day.
 *
 * Shared cleanly between frontend preview and Express backend (/api/sheets/close-day).
 */
export function computeDailyWellnessSummary(params: {
  date: string;
  baseline: DailyBaseline;
  activities: ActivityLog[];
  checkins: SomaticCheckin[];
  basalConfig: BasalDrainConfig;
  referenceNowMs?: number;
}): DailyWellnessSummary {
  const { date, baseline, activities, checkins, basalConfig } = params;

  const sortedActs = [...activities].sort((a, b) => a.timestamp - b.timestamp);
  const sortedChecks = [...checkins].sort((a, b) => a.timestamp - b.timestamp);

  // Determine end-of-day reference timestamp: latest recorded telemetry or effective now
  const latestActTs = sortedActs.length > 0 ? sortedActs[sortedActs.length - 1].timestamp : 0;
  const latestChkTs = sortedChecks.length > 0 ? sortedChecks[sortedChecks.length - 1].timestamp : 0;
  const effectiveNowMs =
    (params.referenceNowMs ?? Date.now()) + (baseline.timeWarpOffsetMin || 0) * 60 * 1000;

  const isToday = new Date(params.referenceNowMs ?? Date.now()).toISOString().slice(0, 10) === date;
  const endTs = isToday
    ? Math.max(effectiveNowMs, latestActTs, latestChkTs)
    : Math.max(latestActTs, latestChkTs, baseline.wakeTimestamp + 12 * 3600000);

  const totalAwakeHrs = round2(Math.max(0.1, (endTs - baseline.wakeTimestamp) / 3600000));
  const basalInfo = calculateProgressiveBasalDrain(totalAwakeHrs, basalConfig);
  const totalBasalDrainPct = round1(basalInfo.totalBasalDrainPct);
  const parasiticRate = getParasiticHourlyRate(baseline.parasiticLevel);
  const totalParasiticDrainPct = round1(totalAwakeHrs * parasiticRate);

  const netActDelta = sortedActs.reduce((s, a) => s + a.energyDelta, 0);
  const endBattery = round1(
    clamp(
      baseline.startBatteryB0 - totalBasalDrainPct - totalParasiticDrainPct + netActDelta,
      0,
      100
    )
  );

  // Collect all detected battery readings across the day
  const batterySamples: number[] = [
    baseline.startBatteryB0,
    ...sortedActs.map((a) => a.runningBattery),
    ...sortedChecks.map((c) => c.runningBatteryAtCheck),
    endBattery,
  ];
  const avgBattery = round1(
    batterySamples.reduce((s, v) => s + v, 0) / Math.max(1, batterySamples.length)
  );
  const minBattery = round1(Math.min(...batterySamples));

  // Perceived wellness & somatic load averages across all check-ins
  const avgPerceivedWellness =
    sortedChecks.length > 0
      ? round2(sortedChecks.reduce((s, c) => s + c.wellnessScore, 0) / sortedChecks.length)
      : round2(clamp(10 - (baseline.morningSomatic - 1) * 0.7 - (minBattery < 45 ? 1.8 : 0), 1, 10));

  const avgSomaticY =
    sortedChecks.length > 0
      ? round2(sortedChecks.reduce((s, c) => s + c.somaticTotalY, 0) / sortedChecks.length)
      : round2(clamp(4 + baseline.morningSomatic * 0.8, 4, 20));

  const peakSomaticY =
    sortedChecks.length > 0
      ? Math.max(...sortedChecks.map((c) => c.somaticTotalY))
      : Math.round(avgSomaticY);

  // Activity duration breakdown
  const deepWorkMin = sortedActs
    .filter((a) => a.standardizedType === 'deep_work')
    .reduce((s, a) => s + a.durationMin, 0);
  const tenseConvMin = sortedActs
    .filter((a) => a.standardizedType === 'tense_conv')
    .reduce((s, a) => s + a.durationMin, 0);
  const fragmentationMin = sortedActs
    .filter((a) => a.standardizedType === 'fragmentation')
    .reduce((s, a) => s + a.durationMin, 0);
  const recoveryNsdrMin = sortedActs
    .filter((a) => a.standardizedType === 'nsdr' || a.standardizedType === 'embodied')
    .reduce((s, a) => s + a.durationMin, 0);

  // 4-Pillar Composite Daily Wellness Index (0–100)
  // 1. Perceived Wellness Average (35%)
  const perceivedScore = clamp((avgPerceivedWellness / 10) * 100, 0, 100);
  // 2. Somatic Calm Average (25%) — Y=4 is 100, Y=20 is 0
  const somaticCalmScore = clamp(((20 - avgSomaticY) / 16) * 100, 0, 100);
  // 3. Cognitive Battery & Red Line Floor Protection (25%)
  const redLinePenalty = minBattery < basalConfig.redLinePct ? (basalConfig.redLinePct - minBattery) * 1.4 : 0;
  const batteryHealthScore = clamp(avgBattery - redLinePenalty, 0, 100);
  // 4. Basal Awake Hygiene & Recovery Buffer (15%)
  const awakeOvertimePenalty = Math.max(0, totalAwakeHrs - basalConfig.thresholdHours) * 12;
  const recoveryBonus = Math.min(20, recoveryNsdrMin * 0.45);
  const hygieneScore = clamp(85 - awakeOvertimePenalty + recoveryBonus, 0, 100);

  const avgWellnessIndex = round1(
    clamp(
      perceivedScore * 0.35 +
        somaticCalmScore * 0.25 +
        batteryHealthScore * 0.25 +
        hygieneScore * 0.15,
      0,
      100
    )
  );

  const dayStatus: DailyWellnessSummary['dayStatus'] =
    avgWellnessIndex >= 75 ? 'Óptimo' : avgWellnessIndex >= 55 ? 'Estable' : 'Sobrecarga';

  return {
    date,
    avgWellnessIndex,
    avgPerceivedWellness,
    avgSomaticY,
    peakSomaticY,
    startBatteryB0: round1(baseline.startBatteryB0),
    avgBattery,
    endBattery,
    minBattery,
    totalAwakeHrs,
    totalBasalDrainPct,
    totalParasiticDrainPct,
    deepWorkMin,
    tenseConvMin,
    fragmentationMin,
    recoveryNsdrMin,
    activitiesCount: sortedActs.length,
    checkinsCount: sortedChecks.length,
    dayStatus,
    closedAt: new Date().toISOString(),
    pillars: {
      perceivedScore: round1(perceivedScore),
      somaticCalmScore: round1(somaticCalmScore),
      batteryHealthScore: round1(batteryHealthScore),
      hygieneScore: round1(hygieneScore),
    },
  };
}
