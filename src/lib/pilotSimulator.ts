import {
  ACTIVITY_PRESETS,
  ActivityLog,
  ActivityTypeId,
  DailyBaseline,
  DEFAULT_BASAL_CONFIG,
  DurationMultiplier,
  ParasiticLevel,
  PilotArchetype,
  PilotScenario,
  SleepQuality,
  SomaticCheckin,
  TelemetryAppState,
} from '../types/telemetry';
import {
  calculateProgressiveBasalDrain,
  calculateStartingBatteryB0,
  determineZoneAndMode,
  getParasiticHourlyRate,
  getTodayDateStr,
} from './energyMath';

export const DEFAULT_PILOT_SCENARIOS: PilotScenario[] = [
  {
    id: 'sc-1',
    code: 'PT-01',
    title: 'Calibración matutina y Modo Contingencia (< 75%)',
    hypothesis: 'Dormir <= 5.5 h o con sueño fragmentado activa el banner de Contingencia y limita los bloques profundos sugeridos.',
    acceptanceCriteria: 'Configurar 5.5 h + Fragmentado en Calibración y verificar B0 < 75% con aviso explícito.',
    status: 'pending',
    notes: '',
  },
  {
    id: 'sc-2',
    code: 'PT-02',
    title: 'Contador de vigilia y aceleración basal (> 14 h)',
    hypothesis: 'El drenaje basal se mantiene en -1.5%/h hasta la hora 14 y acelera automáticamente a -2.75%/h (14–16 h) y -4.0%/h (> 16 h).',
    acceptanceCriteria: 'Usar el avance rápido de reloj en Laboratorio Piloto hasta > 14.5 h y comprobar cambio de tasa horaria y curva.',
    status: 'pending',
    notes: '',
  },
  {
    id: 'sc-3',
    code: 'PT-03',
    title: 'Luz Amarilla Artificial (Y >= 12 o Batería < 50%)',
    hypothesis: 'Un pico somático (Y >= 12) fuerza el cambio visual de Teal a Ámbar y habilita la intervención guiada de 3 min con Gemini.',
    acceptanceCriteria: 'Registrar radar somático con suma >= 12 y generar un protocolo de reseteo de 3 min con temporizador.',
    status: 'pending',
    notes: '',
  },
  {
    id: 'sc-4',
    code: 'PT-04',
    title: 'Registro rápido en lenguaje natural (< 15 s)',
    hypothesis: 'Describir un evento en español cotidiano clasifica actividad, duración y señales somáticas sin escribir formularios largos.',
    acceptanceCriteria: 'Ingresar una nota libre en la barra de Registro Natural y confirmar que descuenta el delta correcto.',
    status: 'pending',
    notes: '',
  },
  {
    id: 'sc-5',
    code: 'PT-05',
    title: 'Amortiguación por Reseteo NSDR (+4.0%)',
    hypothesis: 'Registrar 15 min de NSDR incrementa la reserva aguda y aleja la batería de la Línea Roja del 45%.',
    acceptanceCriteria: 'Pulsar Reseteo NSDR y validar el repunte positivo en la curva intradía y el margen sobre 45%.',
    status: 'pending',
    notes: '',
  },
  {
    id: 'sc-6',
    code: 'PT-06',
    title: 'Calibración empírica OLS con 14 días e intérprete IA',
    hypothesis: 'Con >= 14 días cargados, el motor OLS converge (R² estable), detecta el umbral real y genera reglas semanales accionables.',
    acceptanceCriteria: 'Cargar perfil de 14 días, revisar tabla de coeficientes β y ejecutar el Diagnóstico IA en Analítica OLS.',
    status: 'pending',
    notes: '',
  },
];

export const ARCHETYPE_METADATA: Record<
  PilotArchetype,
  {
    title: string;
    subtitle: string;
    description: string;
    highlight: string;
  }
> = {
  high_load: {
    title: 'Alta Demanda Cognitiva (14 días)',
    subtitle: 'Bloques profundos intensos + conversaciones tensas',
    description:
      'Simula 14 jornadas con 2–4 bloques profundos, fricción interpersonal frecuente y jornadas de 14–16 h despierto que presionan la Línea Roja.',
    highlight: 'Ideal para probar sensibilidad de β2 (Conv. Tensa) y fatiga basal > 14 h.',
  },
  sleep_debt: {
    title: 'Deuda de Sueño y Carga Parasitaria (14 días)',
    subtitle: 'B0 bajo (< 75%) + bucles abiertos moderados/altos',
    description:
      'Modela dos semanas con noches fragmentadas (5.5–6.5 h), arranques en Modo Contingencia y drenaje parasitario continuo.',
    highlight: 'Ideal para observar la deriva temprana del umbral del 45% y alertas amarillas.',
  },
  balanced_nsdr: {
    title: 'Piloto Equilibrado con NSDR (21 días)',
    subtitle: 'Anclas corporales + pausas de reseteo parasimpático',
    description:
      'Genera 21 días completos con calibración consistente, descansos NSDR preventivos y contraste claro entre días densos y días recuperadores.',
    highlight: 'Ideal para máxima precisión estadística (N = 21) y validación de R².',
  },
};

function mulberry32(seed: number) {
  let a = seed;
  return function () {
    let t = (a += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function generatePilotDataset(
  archetype: PilotArchetype,
  nowMs: number = Date.now()
): Pick<TelemetryAppState, 'baselines' | 'activities' | 'checkins' | 'activeArchetype'> {
  const daysCount = archetype === 'balanced_nsdr' ? 21 : 14;
  const seed = archetype === 'high_load' ? 4201 : archetype === 'sleep_debt' ? 7709 : 9113;
  const rng = mulberry32(seed);

  const baselines: Record<string, DailyBaseline> = {};
  const activities: ActivityLog[] = [];
  const checkins: SomaticCheckin[] = [];

  let prevEndBattery = archetype === 'sleep_debt' ? 38 : 49;

  for (let offset = daysCount - 1; offset >= 0; offset--) {
    const dayDate = new Date(nowMs - offset * 86400000);
    const dateStr = getTodayDateStr(dayDate.getTime());
    const isToday = offset === 0;

    // Wake time around 06:30 - 07:45
    const wakeHour = 6 + Math.floor(rng() * 2);
    const wakeMin = Math.floor(rng() * 45);
    const wakeDate = new Date(dayDate);
    wakeDate.setHours(wakeHour, wakeMin, 0, 0);
    let wakeTimestamp = wakeDate.getTime();
    if (isToday && wakeTimestamp > nowMs - 4 * 3600000) {
      wakeTimestamp = nowMs - 5.5 * 3600000;
    }

    let sleepHrs = 7.5;
    let sleepQual: SleepQuality = 'deep';
    let morningSomatic = 3;
    let parasiticLevel: ParasiticLevel = 'none';

    if (archetype === 'high_load') {
      sleepHrs = Math.round((6.0 + rng() * 2.2) * 2) / 2;
      sleepQual = rng() < 0.55 ? 'deep' : rng() < 0.85 ? 'fragmented' : 'poor';
      morningSomatic = Math.min(8, Math.max(2, Math.round(3 + rng() * 3)));
      parasiticLevel = rng() < 0.4 ? 'none' : rng() < 0.8 ? 'moderate' : 'high';
    } else if (archetype === 'sleep_debt') {
      sleepHrs = Math.round((5.0 + rng() * 2.0) * 2) / 2;
      sleepQual = rng() < 0.25 ? 'deep' : rng() < 0.7 ? 'fragmented' : 'poor';
      morningSomatic = Math.min(9, Math.max(4, Math.round(5 + rng() * 3)));
      parasiticLevel = rng() < 0.2 ? 'none' : rng() < 0.65 ? 'moderate' : 'high';
    } else {
      sleepHrs = Math.round((6.8 + rng() * 1.8) * 2) / 2;
      sleepQual = rng() < 0.72 ? 'deep' : 'fragmented';
      morningSomatic = Math.min(6, Math.max(1, Math.round(2 + rng() * 2.5)));
      parasiticLevel = rng() < 0.6 ? 'none' : 'moderate';
    }

    const b0Calc = calculateStartingBatteryB0({
      prevEndBattery,
      sleepHrs,
      sleepQual,
      morningSomatic,
    });

    const baseline: DailyBaseline = {
      date: dateStr,
      wakeTimestamp,
      timeWarpOffsetMin: 0,
      prevEndBattery: Math.round(prevEndBattery),
      sleepHrs,
      sleepQual,
      morningSomatic,
      parasiticLevel,
      startBatteryB0: b0Calc.startBatteryB0,
      targetMaxBlocks: b0Calc.targetMaxBlocks,
      contingencyMode: b0Calc.contingencyMode,
      initialized: true,
    };
    baselines[dateStr] = baseline;

    // Generate realistic intraday activity timeline
    const maxHours = isToday
      ? Math.max(2, (nowMs - wakeTimestamp) / 3600000 - 0.3)
      : archetype === 'high_load'
      ? 14.5 + rng() * 2.5
      : archetype === 'sleep_debt'
      ? 15.0 + rng() * 2.0
      : 13.0 + rng() * 2.0;

    const scheduleTemplates: Array<{
      hourOffset: number;
      type: ActivityTypeId;
      mult: DurationMultiplier;
      note: string;
    }> = [];

    // Morning deep block
    scheduleTemplates.push({
      hourOffset: 1.5,
      type: 'deep_work',
      mult: rng() < 0.4 ? 1.5 : 1,
      note: 'Síntesis y diseño arquitectónico matutino',
    });

    if (maxHours > 3.5) {
      scheduleTemplates.push({
        hourOffset: 3.3,
        type: rng() < (archetype === 'high_load' ? 0.65 : 0.35) ? 'tense_conv' : 'light_conv',
        mult: rng() < 0.35 ? 1.5 : 1,
        note:
          archetype === 'high_load'
            ? 'Revisión de entregables con presión de plazo'
            : 'Sincronización operativa del equipo',
      });
    }

    if (maxHours > 5.5) {
      scheduleTemplates.push({
        hourOffset: 5.0,
        type: 'scripted_admin',
        mult: 1,
        note: 'Correos, pendientes y seguimiento guiado',
      });
    }

    if (maxHours > 7.5) {
      scheduleTemplates.push({
        hourOffset: 7.2,
        type: archetype === 'balanced_nsdr' && rng() < 0.7 ? 'nsdr' : 'deep_work',
        mult: 1,
        note:
          archetype === 'balanced_nsdr'
            ? 'Pausa horizontal NSDR de recuperación vagal'
            : 'Segundo bloque cognitivo vespertino',
      });
    }

    if (maxHours > 9.5) {
      scheduleTemplates.push({
        hourOffset: 9.2,
        type: rng() < 0.55 ? 'fragmentation' : 'tense_conv',
        mult: rng() < 0.45 ? 1.5 : 1,
        note: 'Multitarea, mensajes urgentes y cambio de contexto',
      });
    }

    if (maxHours > 11.5) {
      scheduleTemplates.push({
        hourOffset: 11.4,
        type: rng() < (archetype === 'balanced_nsdr' ? 0.75 : 0.4) ? 'embodied' : 'fragmentation',
        mult: 1,
        note: 'Entrenamiento Zona 2 / desconexión motora',
      });
    }

    if (maxHours > 13.5 && rng() < 0.65) {
      scheduleTemplates.push({
        hourOffset: 13.4,
        type: archetype === 'balanced_nsdr' ? 'nsdr' : 'scripted_admin',
        mult: 1,
        note: 'Cierre de jornada y desaceleración',
      });
    }

    let cumActDelta = 0;
    let deepUnits = 0;
    let tenseUnits = 0;
    let lightUnits = 0;
    let fragUnits = 0;
    let embodiedUnits = 0;

    for (let idx = 0; idx < scheduleTemplates.length; idx++) {
      const item = scheduleTemplates[idx];
      if (item.hourOffset >= maxHours) continue;

      const preset = ACTIVITY_PRESETS.find((p) => p.id === item.type)!;
      const ts = Math.round(wakeTimestamp + item.hourOffset * 3600000);
      const energyDelta = Math.round(preset.baseDrainPct * item.mult * 10) / 10;
      const durationMin = Math.round(preset.defaultMinutes * item.mult);
      cumActDelta += energyDelta;

      if (item.type === 'deep_work') deepUnits += item.mult;
      if (item.type === 'tense_conv') tenseUnits += item.mult;
      if (item.type === 'light_conv') lightUnits += item.mult;
      if (item.type === 'fragmentation') fragUnits += item.mult;
      if (item.type === 'embodied') embodiedUnits += item.mult;

      const basalDrain = calculateProgressiveBasalDrain(item.hourOffset, DEFAULT_BASAL_CONFIG).totalBasalDrainPct;
      const parasDrain = item.hourOffset * getParasiticHourlyRate(parasiticLevel);
      const runningBattery =
        Math.round(Math.max(5, Math.min(100, b0Calc.startBatteryB0 - basalDrain - parasDrain + cumActDelta)) * 10) / 10;

      const { powerMode } = determineZoneAndMode(runningBattery, null, b0Calc.contingencyMode);

      activities.push({
        id: `sim-act-${dateStr}-${idx}`,
        timestamp: ts,
        date: dateStr,
        standardizedType: item.type,
        durationMin,
        multiplier: item.mult,
        energyDelta,
        runningBattery,
        powerMode,
        rawNote: item.note,
        source: 'pilot_sim',
      });
    }

    // Generate 2 somatic check-ins per historical day (midday & evening) so OLS has rich ground truth
    const checkOffsets = isToday ? [Math.min(maxHours - 0.2, 4.2)] : [5.8, maxHours];
    let finalDayBattery = b0Calc.startBatteryB0;

    for (let ci = 0; ci < checkOffsets.length; ci++) {
      const chHrs = Math.max(1.2, checkOffsets[ci]);
      const ts = Math.round(wakeTimestamp + chHrs * 3600000);
      const basalDrain = calculateProgressiveBasalDrain(chHrs, DEFAULT_BASAL_CONFIG).totalBasalDrainPct;
      const parasDrain = chHrs * getParasiticHourlyRate(parasiticLevel);
      const actsUpToNow = activities
        .filter((a) => a.date === dateStr && a.timestamp <= ts)
        .reduce((s, a) => s + a.energyDelta, 0);

      const batAtCheck =
        Math.round(Math.max(8, Math.min(100, b0Calc.startBatteryB0 - basalDrain - parasDrain + actsUpToNow)) * 10) / 10;
      finalDayBattery = batAtCheck;

      // Ground-truth generative somatic model (so OLS discovers real meaningful coefficients!)
      const scale = ci === 0 && checkOffsets.length > 1 ? 0.55 : 1.0;
      const parasiticSignal = getParasiticHourlyRate(parasiticLevel) * chHrs * 0.45;
      const thresholdJump = batAtCheck < 46 ? 3.4 : batAtCheck < 52 ? 1.5 : 0;
      const noise = (rng() - 0.5) * 1.8;

      const trueTotalY = Math.round(
        Math.max(
          4,
          Math.min(
            20,
            4.5 +
              deepUnits * scale * 1.45 +
              tenseUnits * scale * 2.35 +
              lightUnits * scale * 0.45 +
              fragUnits * scale * 1.6 -
              embodiedUnits * scale * 0.95 +
              parasiticSignal +
              Math.max(0, chHrs - 8) * 0.48 +
              thresholdJump +
              noise
          )
        )
      );

      // Distribute trueTotalY across the 4 somatic axes (each 1..5)
      const basePerAxis = Math.max(1, Math.min(5, Math.floor(trueTotalY / 4)));
      const axes = [basePerAxis, basePerAxis, basePerAxis, basePerAxis];
      let rem = trueTotalY - basePerAxis * 4;
      let cursor = archetype === 'high_load' ? 0 : 2;
      while (rem > 0) {
        if (axes[cursor % 4] < 5) {
          axes[cursor % 4]++;
          rem--;
        }
        cursor++;
        if (cursor > 20) break;
      }

      const somaticTotalY = axes[0] + axes[1] + axes[2] + axes[3];
      const wellnessScore = Math.max(
        1,
        Math.min(10, Math.round(11 - somaticTotalY * 0.45 + (rng() - 0.5)))
      );

      checkins.push({
        id: `sim-chk-${dateStr}-${ci}`,
        timestamp: ts,
        date: dateStr,
        jawNeck: axes[0],
        breath: axes[1],
        eyes: axes[2],
        gut: axes[3],
        somaticTotalY,
        wellnessScore,
        runningBatteryAtCheck: batAtCheck,
        awakeHoursAtCheck: Math.round(chHrs * 100) / 100,
        note:
          somaticTotalY >= 12
            ? 'Tensión suboccipital y fatiga ocular perceptibles tras bloque sostenido'
            : 'Estado somático estable dentro de banda nominal',
      });
    }

    prevEndBattery = Math.max(22, Math.min(62, finalDayBattery));
  }

  return {
    baselines,
    activities,
    checkins,
    activeArchetype: archetype,
  };
}

function escapeCsv(val: string | number | boolean | null | undefined): string {
  const s = String(val ?? '');
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function buildBlueprintCsvTables(state: TelemetryAppState): Record<string, string> {
  const baselineHeaders = [
    'Date',
    'Prev_End_Bat',
    'Sleep_Hrs',
    'Sleep_Qual',
    'Morning_Somatic',
    'Parasitic_Level',
    'Start_Battery_B0',
    'Target_Max_Blocks',
  ];
  const baselineRows = Object.values(state.baselines)
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((b) =>
      [
        b.date,
        b.prevEndBattery,
        b.sleepHrs,
        b.sleepQual,
        b.morningSomatic,
        b.parasiticLevel,
        b.startBatteryB0,
        b.targetMaxBlocks,
      ]
        .map(escapeCsv)
        .join(',')
    );

  const actHeaders = [
    'Timestamp',
    'Date',
    'Event_ID',
    'Standardized_Type',
    'Duration_Min',
    'Multiplier',
    'Energy_Delta',
    'Running_Battery',
    'Power_Mode',
    'Raw_Note',
  ];
  const actRows = [...state.activities]
    .sort((a, b) => a.timestamp - b.timestamp)
    .map((a) =>
      [
        new Date(a.timestamp).toISOString(),
        a.date,
        a.id,
        a.standardizedType,
        a.durationMin,
        a.multiplier,
        a.energyDelta,
        a.runningBattery,
        a.powerMode,
        a.rawNote,
      ]
        .map(escapeCsv)
        .join(',')
    );

  const chkHeaders = [
    'Timestamp',
    'Date',
    'Jaw_Neck_1_5',
    'Breath_1_5',
    'Eyes_1_5',
    'Gut_1_5',
    'Somatic_Total_Y',
    'Wellness_Score_1_10',
    'Running_Battery_At_Check',
    'Awake_Hours_At_Check',
  ];
  const chkRows = [...state.checkins]
    .sort((a, b) => a.timestamp - b.timestamp)
    .map((c) =>
      [
        new Date(c.timestamp).toISOString(),
        c.date,
        c.jawNeck,
        c.breath,
        c.eyes,
        c.gut,
        c.somaticTotalY,
        c.wellnessScore,
        c.runningBatteryAtCheck,
        c.awakeHoursAtCheck,
      ]
        .map(escapeCsv)
        .join(',')
    );

  const regHeaders = [
    'Run_Date',
    'Sample_Days_N',
    'R_Squared',
    'Empirical_Threshold_Pct',
    'Beta_Deep',
    'Beta_ConvTense',
    'Beta_ConvLight',
    'Beta_Fragment',
    'Beta_Parasitic',
    'Beta_Embodied',
    'Beta_AwakeBasal',
    'AI_Diagnostic_Summary',
  ];
  const regRows = state.regressionHistory.map((r) =>
    [
      r.runDate,
      r.sampleDaysN,
      r.rSquared,
      r.empiricalThresholdPct,
      r.betas.deep,
      r.betas.convTense,
      r.betas.convLight,
      r.betas.fragment,
      r.betas.parasitic,
      r.betas.embodied,
      r.betas.awakeBasal,
      r.aiDiagnosticSummary?.headline ?? '',
    ]
      .map(escapeCsv)
      .join(',')
  );

  return {
    Daily_Baseline: [baselineHeaders.join(','), ...baselineRows].join('\n'),
    Activity_Logs: [actHeaders.join(','), ...actRows].join('\n'),
    Somatic_Checkins: [chkHeaders.join(','), ...chkRows].join('\n'),
    Regression_Insights: [regHeaders.join(','), ...regRows].join('\n'),
  };
}
