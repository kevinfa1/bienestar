import {
  ACTIVITY_PRESETS,
  ActivityLog,
  BasalDrainConfig,
  DailyBaseline,
  DEFAULT_BASAL_CONFIG,
  IntradayPoint,
  LiveTelemetrySnapshot,
  ParasiticLevel,
  PowerMode,
  SleepQuality,
  SomaticCheckin,
  TelemetryZone,
} from '../types/telemetry';

export function getTodayDateStr(nowMs: number = Date.now()): string {
  const d = new Date(nowMs);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getSleepBaseRecharge(sleepHrs: number): number {
  if (sleepHrs >= 7.5) return 52;
  if (sleepHrs >= 6.0) return 37;
  return 22;
}

export function getSleepQualityModifier(qual: SleepQuality): number {
  if (qual === 'deep') return 0;
  if (qual === 'fragmented') return -5;
  return -10;
}

export function getMorningSomaticModifier(heaviness: number): number {
  return heaviness > 3 ? -(heaviness - 3) : 0;
}

export function getParasiticHourlyRate(level: ParasiticLevel): number {
  if (level === 'moderate') return 0.5;
  if (level === 'high') return 1.0;
  return 0;
}

export function calculateStartingBatteryB0(params: {
  prevEndBattery: number;
  sleepHrs: number;
  sleepQual: SleepQuality;
  morningSomatic: number;
}): {
  startBatteryB0: number;
  rechargeSleep: number;
  qualityMod: number;
  somaticMod: number;
  contingencyMode: boolean;
  targetMaxBlocks: number;
} {
  const rechargeSleep = getSleepBaseRecharge(params.sleepHrs);
  const qualityMod = getSleepQualityModifier(params.sleepQual);
  const somaticMod = getMorningSomaticModifier(params.morningSomatic);

  const raw = params.prevEndBattery + rechargeSleep + qualityMod + somaticMod;
  const startBatteryB0 = Math.round(Math.max(20, Math.min(100, raw)) * 10) / 10;
  const contingencyMode = startBatteryB0 < 75;
  const targetMaxBlocks =
    startBatteryB0 >= 85 ? 4 : startBatteryB0 >= 75 ? 3 : startBatteryB0 >= 60 ? 2 : 1;

  return {
    startBatteryB0,
    rechargeSleep,
    qualityMod,
    somaticMod,
    contingencyMode,
    targetMaxBlocks,
  };
}

/**
 * Progressive Basal Drain Model (User Confirmed):
 * - Hours 0 to 14: -1.5% / hr (configurable base rate)
 * - Hours 14 to 16: -2.75% / hr (adenosine ramp)
 * - Hours > 16: -4.0% / hr (late-night cognitive penalty)
 */
export function calculateProgressiveBasalDrain(
  awakeHours: number,
  config: BasalDrainConfig = DEFAULT_BASAL_CONFIG
): {
  totalBasalDrainPct: number;
  currentHourlyRatePct: number;
  isAccelerated: boolean;
} {
  const h = Math.max(0, awakeHours);
  const t1 = config.thresholdHours; // 14h
  const t2 = t1 + 2; // 16h

  if (h <= t1) {
    return {
      totalBasalDrainPct: h * config.baseHourlyRatePct,
      currentHourlyRatePct: config.baseHourlyRatePct,
      isAccelerated: false,
    };
  }

  if (h <= t2) {
    const basePart = t1 * config.baseHourlyRatePct;
    const midPart = (h - t1) * config.midAccelRatePct;
    return {
      totalBasalDrainPct: basePart + midPart,
      currentHourlyRatePct: config.midAccelRatePct,
      isAccelerated: true,
    };
  }

  const basePart = t1 * config.baseHourlyRatePct;
  const midPart = 2 * config.midAccelRatePct;
  const latePart = (h - t2) * config.lateAccelRatePct;
  return {
    totalBasalDrainPct: basePart + midPart + latePart,
    currentHourlyRatePct: config.lateAccelRatePct,
    isAccelerated: true,
  };
}

export function formatAwakeDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export function formatTimeHHMM(epochMs: number): string {
  const d = new Date(epochMs);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function determineZoneAndMode(
  battery: number,
  latestSomaticY: number | null,
  contingencyMode: boolean,
  config: BasalDrainConfig = DEFAULT_BASAL_CONFIG
): { zone: TelemetryZone; powerMode: PowerMode } {
  const somaticHigh = latestSomaticY !== null && latestSomaticY >= 12;

  if (battery < config.redLinePct) {
    return { zone: 'RED_LINE', powerMode: 'SAFE_MODE' };
  }

  if (battery < config.yellowLinePct || somaticHigh) {
    return { zone: 'YELLOW_WARNING', powerMode: 'SAFE_MODE' };
  }

  if (battery >= 68 && !contingencyMode) {
    return { zone: 'NOMINAL', powerMode: 'TURBO' };
  }

  if (battery >= 56) {
    return { zone: 'NOMINAL', powerMode: 'SCRIPTED' };
  }

  return { zone: 'NOMINAL', powerMode: 'EMBODIED' };
}

export function createDefaultBaseline(dateStr: string, nowMs: number = Date.now()): DailyBaseline {
  // Default wake time to 07:00 local time (or 2 hours ago if before 07:30)
  const wakeDate = new Date(nowMs);
  wakeDate.setHours(7, 0, 0, 0);
  let wakeTimestamp = wakeDate.getTime();
  if (wakeTimestamp > nowMs - 15 * 60 * 1000) {
    wakeTimestamp = nowMs - 2 * 3600 * 1000;
  }

  const calc = calculateStartingBatteryB0({
    prevEndBattery: 48,
    sleepHrs: 7.5,
    sleepQual: 'deep',
    morningSomatic: 3,
  });

  return {
    date: dateStr,
    wakeTimestamp,
    timeWarpOffsetMin: 0,
    prevEndBattery: 48,
    sleepHrs: 7.5,
    sleepQual: 'deep',
    morningSomatic: 3,
    parasiticLevel: 'none',
    startBatteryB0: calc.startBatteryB0,
    targetMaxBlocks: calc.targetMaxBlocks,
    contingencyMode: calc.contingencyMode,
    initialized: false,
  };
}

export function computeLiveTelemetry(
  baseline: DailyBaseline,
  todayActivities: ActivityLog[],
  todayCheckins: SomaticCheckin[],
  nowMs: number,
  config: BasalDrainConfig = DEFAULT_BASAL_CONFIG
): LiveTelemetrySnapshot {
  const effectiveNowMs = nowMs + baseline.timeWarpOffsetMin * 60 * 1000;
  const awakeMs = Math.max(0, effectiveNowMs - baseline.wakeTimestamp);
  const awakeHours = awakeMs / 3600000;

  const basal = calculateProgressiveBasalDrain(awakeHours, config);
  const parasiticRate = getParasiticHourlyRate(baseline.parasiticLevel);
  const parasiticDrainPct = awakeHours * parasiticRate;

  const sortedActivities = [...todayActivities].sort((a, b) => a.timestamp - b.timestamp);
  const activityNetDeltaPct = sortedActivities.reduce((sum, item) => sum + item.energyDelta, 0);

  const rawBattery =
    baseline.startBatteryB0 - basal.totalBasalDrainPct - parasiticDrainPct + activityNetDeltaPct;
  const currentBattery = Math.round(Math.max(0, Math.min(100, rawBattery)) * 10) / 10;
  const bufferAboveRedLine = Math.round((currentBattery - config.redLinePct) * 10) / 10;

  const sortedCheckins = [...todayCheckins].sort((a, b) => a.timestamp - b.timestamp);
  const latestCheckin = sortedCheckins.length > 0 ? sortedCheckins[sortedCheckins.length - 1] : null;
  const latestSomaticY = latestCheckin ? latestCheckin.somaticTotalY : null;

  const { zone, powerMode } = determineZoneAndMode(
    currentBattery,
    latestSomaticY,
    baseline.contingencyMode,
    config
  );

  // Build Intraday Energy Curve (wake + hourly basal anchors + activity & checkin points + now)
  const curveRaw: Array<{ timeMs: number; label: string; delta?: number; somaticY?: number }> = [
    { timeMs: baseline.wakeTimestamp, label: 'Despertar (B0)' },
  ];

  // Add hourly reference ticks so the basal curve looks smooth even before activities
  const fullHours = Math.floor(awakeHours);
  for (let h = 1; h <= fullHours; h++) {
    const t = baseline.wakeTimestamp + h * 3600000;
    if (t < effectiveNowMs - 10 * 60 * 1000) {
      curveRaw.push({ timeMs: t, label: `Vigilia +${h}h` });
    }
  }

  for (const act of sortedActivities) {
    const preset = ACTIVITY_PRESETS.find((p) => p.id === act.standardizedType);
    curveRaw.push({
      timeMs: Math.max(baseline.wakeTimestamp + 1000, Math.min(act.timestamp, effectiveNowMs)),
      label: preset ? `${preset.shortLabel} (${act.durationMin}m)` : act.standardizedType,
      delta: act.energyDelta,
    });
  }

  for (const chk of sortedCheckins) {
    curveRaw.push({
      timeMs: Math.max(baseline.wakeTimestamp + 1000, Math.min(chk.timestamp, effectiveNowMs)),
      label: `Chequeo somático (Y=${chk.somaticTotalY})`,
      somaticY: chk.somaticTotalY,
    });
  }

  curveRaw.push({
    timeMs: effectiveNowMs,
    label: baseline.timeWarpOffsetMin > 0 ? 'Ahora (Simulado)' : 'Ahora',
  });

  curveRaw.sort((a, b) => a.timeMs - b.timeMs);

  let cumulativeActivities = 0;
  let actIdx = 0;

  const intradayCurve: IntradayPoint[] = curveRaw.map((pt) => {
    while (actIdx < sortedActivities.length && sortedActivities[actIdx].timestamp <= pt.timeMs) {
      cumulativeActivities += sortedActivities[actIdx].energyDelta;
      actIdx++;
    }
    const h = Math.max(0, (pt.timeMs - baseline.wakeTimestamp) / 3600000);
    const bDrain = calculateProgressiveBasalDrain(h, config).totalBasalDrainPct;
    const pDrain = h * parasiticRate;
    const basalOnly = Math.round(Math.max(0, Math.min(100, baseline.startBatteryB0 - bDrain - pDrain)) * 10) / 10;
    const total = Math.round(Math.max(0, Math.min(100, baseline.startBatteryB0 - bDrain - pDrain + cumulativeActivities)) * 10) / 10;

    return {
      timeMs: pt.timeMs,
      timeLabel: formatTimeHHMM(pt.timeMs),
      awakeHours: Math.round(h * 100) / 100,
      totalBattery: total,
      basalOnlyBattery: basalOnly,
      eventLabel: pt.label,
      delta: pt.delta,
      somaticY: pt.somaticY,
    };
  });

  return {
    awakeMs,
    awakeHours,
    awakeFormatted: formatAwakeDuration(awakeMs),
    currentHourlyBasalRate: basal.currentHourlyRatePct,
    currentHourlyParasiticRate: parasiticRate,
    isAcceleratedFatigue: basal.isAccelerated,
    startBatteryB0: baseline.startBatteryB0,
    basalDrainPct: Math.round(basal.totalBasalDrainPct * 10) / 10,
    parasiticDrainPct: Math.round(parasiticDrainPct * 10) / 10,
    activityNetDeltaPct: Math.round(activityNetDeltaPct * 10) / 10,
    currentBattery,
    bufferAboveRedLine,
    latestSomaticY,
    latestCheckin,
    zone,
    powerMode,
    contingencyMode: baseline.contingencyMode,
    intradayCurve,
  };
}
