export type SleepQuality = 'deep' | 'fragmented' | 'poor';
export type ParasiticLevel = 'none' | 'moderate' | 'high';
export type PowerMode = 'TURBO' | 'SCRIPTED' | 'EMBODIED' | 'SAFE_MODE';
export type TelemetryZone = 'NOMINAL' | 'YELLOW_WARNING' | 'RED_LINE';
export type AppView = 'cockpit' | 'analytics' | 'history' | 'sheets' | 'pilot';

export type ActivityTypeId =
  | 'deep_work'
  | 'tense_conv'
  | 'light_conv'
  | 'scripted_admin'
  | 'fragmentation'
  | 'embodied'
  | 'nsdr';

export type DurationMultiplier = 0.5 | 1 | 1.5 | 2;

export interface ActivityPreset {
  id: ActivityTypeId;
  label: string;
  shortLabel: string;
  defaultMinutes: number;
  baseDrainPct: number; // Negative = drain, Positive = recovery
  regressionTag: string;
  classification: string;
  suggestedMode: PowerMode;
}

export const ACTIVITY_PRESETS: ActivityPreset[] = [
  {
    id: 'deep_work',
    label: 'Trabajo Profundo',
    shortLabel: 'Trabajo Profundo',
    defaultMinutes: 45,
    baseDrainPct: -6.5,
    regressionTag: 'X_deep_min',
    classification: 'Modo Turbo: síntesis prefrontal y abstracción',
    suggestedMode: 'TURBO',
  },
  {
    id: 'tense_conv',
    label: 'Conversación Tensa',
    shortLabel: 'Conv. Tensa',
    defaultMinutes: 15,
    baseDrainPct: -4.0,
    regressionTag: 'X_conv_tense',
    classification: 'Control inhibitorio alto y regulación emocional',
    suggestedMode: 'SAFE_MODE',
  },
  {
    id: 'light_conv',
    label: 'Conversación Rutinaria',
    shortLabel: 'Conv. Rutinaria',
    defaultMinutes: 15,
    baseDrainPct: -1.5,
    regressionTag: 'X_conv_light',
    classification: 'Procesamiento social moderado',
    suggestedMode: 'SCRIPTED',
  },
  {
    id: 'scripted_admin',
    label: 'Admin / Ejecución',
    shortLabel: 'Admin Guiado',
    defaultMinutes: 30,
    baseDrainPct: -2.0,
    regressionTag: 'X_admin_min',
    classification: 'Ejecución de listas de bajo consumo basal',
    suggestedMode: 'SCRIPTED',
  },
  {
    id: 'fragmentation',
    label: 'Cambio de Contexto',
    shortLabel: 'Fragmentación',
    defaultMinutes: 15,
    baseDrainPct: -3.0,
    regressionTag: 'X_fragment_min',
    classification: 'Residuo atencional y sobreestimulación',
    suggestedMode: 'SCRIPTED',
  },
  {
    id: 'embodied',
    label: 'Ancla Corporal',
    shortLabel: 'Ancla Corporal',
    defaultMinutes: 45,
    baseDrainPct: -2.0,
    regressionTag: 'X_embodied_min',
    classification: 'Paseo con perros / Guitarra / Gym: frena rumiación',
    suggestedMode: 'EMBODIED',
  },
  {
    id: 'nsdr',
    label: 'Reseteo Somático / NSDR',
    shortLabel: 'Reseteo NSDR',
    defaultMinutes: 15,
    baseDrainPct: 4.0,
    regressionTag: 'X_recovery_min',
    classification: 'Freno vagal y recarga parasimpática aguda',
    suggestedMode: 'SAFE_MODE',
  },
];

export const MULTIPLIERS: DurationMultiplier[] = [0.5, 1, 1.5, 2];

export interface BasalDrainConfig {
  baseHourlyRatePct: number; // Default 1.5%/h for 0-14h
  thresholdHours: number; // Default 14h
  midAccelRatePct: number; // Default 2.75%/h for 14-16h
  lateAccelRatePct: number; // Default 4.0%/h for >16h
  redLinePct: number; // Default 45%
  yellowLinePct: number; // Default 50%
}

export const DEFAULT_BASAL_CONFIG: BasalDrainConfig = {
  baseHourlyRatePct: 1.5,
  thresholdHours: 14,
  midAccelRatePct: 2.75,
  lateAccelRatePct: 4.0,
  redLinePct: 45,
  yellowLinePct: 50,
};

export interface DailyBaseline {
  date: string; // YYYY-MM-DD
  wakeTimestamp: number; // Epoch ms
  timeWarpOffsetMin: number; // Pilot testing time offset in minutes
  prevEndBattery: number; // 0-100
  sleepHrs: number; // 4.0 - 9.5
  sleepQual: SleepQuality;
  morningSomatic: number; // 1-10
  parasiticLevel: ParasiticLevel;
  startBatteryB0: number; // 0-100
  targetMaxBlocks: number;
  contingencyMode: boolean;
  initialized: boolean;
}

export interface ActivityLog {
  id: string;
  timestamp: number; // Epoch ms
  date: string; // YYYY-MM-DD
  standardizedType: ActivityTypeId;
  durationMin: number;
  multiplier: DurationMultiplier;
  energyDelta: number;
  runningBattery: number;
  powerMode: PowerMode;
  rawNote: string;
  source?: 'preset' | 'ai_natural' | 'pilot_sim';
}

export interface SomaticCheckin {
  id: string;
  timestamp: number;
  date: string; // YYYY-MM-DD
  jawNeck: number; // 1-5
  breath: number; // 1-5
  eyes: number; // 1-5
  gut: number; // 1-5
  somaticTotalY: number; // 4-20
  wellnessScore: number; // 1-10
  runningBatteryAtCheck: number;
  awakeHoursAtCheck: number;
  note: string;
}

export interface RegressionBetaRow {
  variable: string;
  label: string;
  unitLabel: string;
  theoreticalPerUnit: number; // theoretical somatic / energy cost
  empiricalBeta: number; // empirical OLS delta Y per standard unit
  empiricalEnergyEquiv: number; // mapped empirical drain % per standard unit
  impactSharePct: number;
}

export interface RegressionInsight {
  id: string;
  runDate: string;
  sampleDaysN: number;
  rSquared: number;
  empiricalThresholdPct: number;
  thresholdConfidence: 'alta' | 'media' | 'preliminar';
  intercept: number;
  betas: {
    deep: number;
    convTense: number;
    convLight: number;
    fragment: number;
    parasitic: number;
    embodied: number;
    awakeBasal: number;
  };
  rows: RegressionBetaRow[];
  aiDiagnosticSummary: AiDiagnosticResult | null;
}

export interface AiParsedLog {
  activityType: ActivityTypeId;
  durationMin: number;
  multiplier: DurationMultiplier;
  cleanNote: string;
  detectedSomatic?: {
    jawNeck?: number;
    breath?: number;
    eyes?: number;
    gut?: number;
  };
  rationale: string;
}

export interface AiInterventionProtocol {
  title: string;
  targetAxis: string;
  durationSeconds: number;
  physiologicalReason: string;
  steps: Array<{
    phase: string;
    seconds: number;
    instruction: string;
  }>;
  postActionAdvice: string;
}

export interface AiDiagnosticResult {
  headline: string;
  summary: string;
  topDrainFinding: string;
  basalAwakeInsight: string;
  thresholdValidation: string;
  scheduleRules: string[];
  generatedAt: string;
}

export type StudentRecommendedMode =
  | 'ESTUDIO_PROFUNDO'
  | 'CLASES_Y_APUNTES'
  | 'PAUSA_ACTIVA'
  | 'DESCANSO_URGENTE';

export interface StudentCoachRecommendation {
  id: string;
  triggerLabel: string;
  statusHeadline: string;
  nextBestAction: string;
  studyPacing: string;
  microHabitNow: string;
  cautionFlag: string;
  recommendedMode: StudentRecommendedMode;
  batteryAtAnalysis: number;
  awakeHoursAtAnalysis: number;
  generatedAt: string;
}

export interface DailyWellnessSummary {
  date: string;
  avgWellnessIndex: number; // 0-100 composite daily average
  avgPerceivedWellness: number; // 1-10
  avgSomaticY: number; // 4-20
  peakSomaticY: number;
  startBatteryB0: number;
  avgBattery: number;
  endBattery: number;
  minBattery: number;
  totalAwakeHrs: number;
  totalBasalDrainPct: number;
  totalParasiticDrainPct: number;
  deepWorkMin: number;
  tenseConvMin: number;
  fragmentationMin: number;
  recoveryNsdrMin: number;
  activitiesCount: number;
  checkinsCount: number;
  dayStatus: 'Óptimo' | 'Estable' | 'Sobrecarga';
  closedAt: string;
  pillars?: {
    perceivedScore: number;
    somaticCalmScore: number;
    batteryHealthScore: number;
    hygieneScore: number;
  };
}

export type PilotArchetype = 'high_load' | 'sleep_debt' | 'balanced_nsdr';
export type ScenarioStatus = 'pending' | 'passed' | 'observation';

export interface PilotScenario {
  id: string;
  code: string;
  title: string;
  hypothesis: string;
  acceptanceCriteria: string;
  status: ScenarioStatus;
  notes: string;
}

export interface PersonalCompanionProfile {
  ownerName: string;
  dogNames: [string, string, string];
  emblemLabel: string;
}

export const DEFAULT_PERSONAL_PROFILE: PersonalCompanionProfile = {
  ownerName: 'Kevin (KF)',
  dogNames: ['Poodle', 'Husky Gris', 'Husky Negro'],
  emblemLabel: 'Guardabarranco KF',
};

export interface TelemetryAppState {
  baselines: Record<string, DailyBaseline>;
  activities: ActivityLog[];
  checkins: SomaticCheckin[];
  regressionHistory: RegressionInsight[];
  basalConfig: BasalDrainConfig;
  activeArchetype: PilotArchetype | null;
  scenarios: PilotScenario[];
  personalProfile?: PersonalCompanionProfile;
}

export interface IntradayPoint {
  timeMs: number;
  timeLabel: string;
  awakeHours: number;
  totalBattery: number;
  basalOnlyBattery: number;
  eventLabel: string;
  delta?: number;
  somaticY?: number;
}

export interface LiveTelemetrySnapshot {
  awakeMs: number;
  awakeHours: number;
  awakeFormatted: string;
  currentHourlyBasalRate: number;
  currentHourlyParasiticRate: number;
  isAcceleratedFatigue: boolean;
  startBatteryB0: number;
  basalDrainPct: number;
  parasiticDrainPct: number;
  activityNetDeltaPct: number;
  currentBattery: number;
  bufferAboveRedLine: number;
  latestSomaticY: number | null;
  latestCheckin: SomaticCheckin | null;
  zone: TelemetryZone;
  powerMode: PowerMode;
  contingencyMode: boolean;
  intradayCurve: IntradayPoint[];
}
