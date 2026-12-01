import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { computeDailyWellnessSummary } from './src/lib/dailyWellness.ts';
import { DEFAULT_BASAL_CONFIG } from './src/types/telemetry.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'No se encontró GEMINI_API_KEY configurada en el servidor. Revisa tu clave en Settings > Secrets.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function formatApiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('GEMINI_API_KEY')) {
    return { status: 503, message: raw };
  }
  if (raw.includes('403') || raw.includes('PERMISSION_DENIED') || raw.includes('API_KEY_INVALID')) {
    return {
      status: 403,
      message:
        'La clave de Gemini API fue rechazada o es inválida. Verifica tu clave en Settings > Secrets.',
    };
  }
  if (raw.includes('429') || raw.includes('RESOURCE_EXHAUSTED')) {
    return {
      status: 429,
      message: 'Se alcanzó el límite de cuota de Gemini API. Intenta de nuevo en unos momentos.',
    };
  }
  return {
    status: 500,
    message: `Error al consultar Gemini API: ${raw}`,
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  /**
   * 1. Natural Language Quick-Log Parser (gemini-4-hydrogen + strict JSON schema)
   */
  app.post('/api/ai/parse-log', async (req, res) => {
    try {
      const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
      if (!text || text.length > 600) {
        return res
          .status(400)
          .json({ error: 'Ingresa una descripción válida (entre 1 y 600 caracteres).' });
      }

      const ai = getAiClient();
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Analiza esta nota rápida del usuario y clasifícala en el esquema de telemetría cognitiva: "${text}"`,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          systemInstruction:
            'Eres un analizador de telemetría cognitiva en español. Clasifica el texto en exactamente uno de estos IDs de actividad: ' +
            'deep_work (45m base, trabajo profundo/concentración/código/escritura), ' +
            'tense_conv (15m base, conversación tensa/conflicto/negociación/llamada estresante), ' +
            'light_conv (15m base, conversación social/rutinaria/café), ' +
            'scripted_admin (30m base, administración/correos/trámites/listas), ' +
            'fragmentation (15m base, cambio de contexto/scroll/redes/multitarea), ' +
            'embodied (45m base, ejercicio/gimnasio/caminata/música/ancla corporal), ' +
            'nsdr (15m base, descanso horizontal/NSDR/respiración/reseteo somático). ' +
            'Elige multiplier más cercano entre 0.5, 1, 1.5, 2 según la duración mencionada. ' +
            'Si el texto menciona síntomas físicos (mandíbula/cuello, respiración, vista/ojos, estómago/inquietud), estima valores 1-5 solo para los mencionados (0 si no se menciona). Responde en español conciso.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              activityType: {
                type: Type.STRING,
                enum: [
                  'deep_work',
                  'tense_conv',
                  'light_conv',
                  'scripted_admin',
                  'fragmentation',
                  'embodied',
                  'nsdr',
                ],
              },
              durationMin: { type: Type.INTEGER },
              multiplier: { type: Type.NUMBER },
              cleanNote: { type: Type.STRING },
              jawNeck: { type: Type.INTEGER },
              breath: { type: Type.INTEGER },
              eyes: { type: Type.INTEGER },
              gut: { type: Type.INTEGER },
              rationale: { type: Type.STRING },
            },
            required: ['activityType', 'durationMin', 'multiplier', 'cleanNote', 'rationale'],
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim());
      const allowedMults = [0.5, 1, 1.5, 2];
      const closestMult = allowedMults.reduce((prev, curr) =>
        Math.abs(curr - Number(parsed.multiplier || 1)) < Math.abs(prev - Number(parsed.multiplier || 1))
          ? curr
          : prev
      );

      const detectedSomatic: Record<string, number> = {};
      if (parsed.jawNeck >= 1 && parsed.jawNeck <= 5) detectedSomatic.jawNeck = parsed.jawNeck;
      if (parsed.breath >= 1 && parsed.breath <= 5) detectedSomatic.breath = parsed.breath;
      if (parsed.eyes >= 1 && parsed.eyes <= 5) detectedSomatic.eyes = parsed.eyes;
      if (parsed.gut >= 1 && parsed.gut <= 5) detectedSomatic.gut = parsed.gut;

      return res.json({
        activityType: parsed.activityType,
        durationMin: Math.max(5, Math.min(240, Number(parsed.durationMin) || 15)),
        multiplier: closestMult,
        cleanNote: parsed.cleanNote || text,
        detectedSomatic: Object.keys(detectedSomatic).length > 0 ? detectedSomatic : undefined,
        rationale: parsed.rationale || 'Clasificado automáticamente según duración y contexto.',
      });
    } catch (err) {
      const { status, message } = formatApiError(err);
      return res.status(status).json({ error: message });
    }
  });

  /**
   * 2. Real-Time "Yellow Light" Somatic Intervention (gemini-3.1-flash-lite)
   */
  app.post('/api/ai/intervention', async (req, res) => {
    try {
      const { battery, awakeHours, somaticTotalY, radars, note } = req.body ?? {};
      const ai = getAiClient();

      const prompt = `Estado actual de telemetría:
- Batería cognitiva actual: ${Number(battery ?? 48).toFixed(1)}% (Línea Roja en 45%)
- Horas despierto acumuladas: ${Number(awakeHours ?? 8).toFixed(1)} h
- Índice Somático Y: ${Number(somaticTotalY ?? 12)} / 20
- Radares (1-5): Mandíbula/Cuello=${radars?.jawNeck ?? 3}, Respiración=${radars?.breath ?? 3}, Fatiga Ocular=${radars?.eyes ?? 3}, Inquietud Visceral=${radars?.gut ?? 3}
- Nota adicional: ${typeof note === 'string' && note.trim() ? note.trim() : 'Sin nota'}

Diseña un protocolo de reseteo somático de exactamente 180 segundos (3 pasos concretos que sumen 180 segundos) dirigido al eje con mayor tensión.`;

      const response = await ai.models.generateContent({
        model: 'gemini-3.1-flash-lite',
        contents: prompt,
        config: {
          systemInstruction:
            'Eres un especialista en regulación autonómica y neurofisiología aplicada. Responde en español claro, clínico y directo (sin tono místico ni exageraciones). Genera exactamente 3 pasos breves y accionables que sumen 180 segundos (ej. 45s + 75s + 60s) para activar el freno vagal y reducir el pico somático detectado.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              targetAxis: { type: Type.STRING },
              durationSeconds: { type: Type.INTEGER },
              physiologicalReason: { type: Type.STRING },
              steps: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    phase: { type: Type.STRING },
                    seconds: { type: Type.INTEGER },
                    instruction: { type: Type.STRING },
                  },
                  required: ['phase', 'seconds', 'instruction'],
                },
              },
              postActionAdvice: { type: Type.STRING },
            },
            required: [
              'title',
              'targetAxis',
              'durationSeconds',
              'physiologicalReason',
              'steps',
              'postActionAdvice',
            ],
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim());
      return res.json({
        ...parsed,
        durationSeconds: 180,
      });
    } catch (err) {
      const { status, message } = formatApiError(err);
      return res.status(status).json({ error: message });
    }
  });

  /**
   * 3. Weekly OLS Regression & Drift Interpreter (gemini-4-hydrogen + ThinkingLevel.HIGH)
   */
  app.post('/api/ai/diagnose', async (req, res) => {
    try {
      const { regression, basalSummary } = req.body ?? {};
      if (!regression || !Array.isArray(regression.rows)) {
        return res
          .status(400)
          .json({ error: 'Se requieren resultados válidos de la regresión OLS para diagnosticar.' });
      }

      const ai = getAiClient();
      const prompt = `Interpreta los siguientes resultados empíricos de regresión lineal múltiple (OLS) del piloto de telemetría cognitiva:
- Días analizados (N): ${regression.sampleDaysN}
- R² (varianza explicada de carga somática Y): ${regression.rSquared}
- Umbral empírico de salto somático detectado: ${regression.empiricalThresholdPct}% (referencia teórica: 45%)
- Promedio horas despierto registradas: ${basalSummary?.avgAwakeHours ?? 'N/A'} h
- Días con arranque en Modo Contingencia (<75%): ${basalSummary?.contingencyDays ?? 0}

Tabla de coeficientes empíricos:
${JSON.stringify(regression.rows, null, 2)}

Traduce estos pesos beta, R², drenaje basal por vigilia y umbral empírico en un diagnóstico ejecutivo en español con 4 reglas operativas concretas para la agenda semanal.`;

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.HIGH },
          systemInstruction:
            'Eres un científico de datos especializado en fisiología cognitiva y diseño de pilotos de bienestar. Escribe en español técnico, claro y accionable. Fundamenta cada conclusión exclusivamente en los números provistos (betas, R², umbral y horas despierto). Mantén cada campo conciso y sin relleno.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              headline: { type: Type.STRING },
              summary: { type: Type.STRING },
              topDrainFinding: { type: Type.STRING },
              basalAwakeInsight: { type: Type.STRING },
              thresholdValidation: { type: Type.STRING },
              scheduleRules: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
            },
            required: [
              'headline',
              'summary',
              'topDrainFinding',
              'basalAwakeInsight',
              'thresholdValidation',
              'scheduleRules',
            ],
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim());
      return res.json({
        ...parsed,
        generatedAt: new Date().toISOString(),
      });
    } catch (err) {
      const { status, message } = formatApiError(err);
      return res.status(status).json({ error: message });
    }
  });

  /**
   * 4. Real-Time Student Daily Coach (triggered automatically on each data entry or manually)
   */
  app.post('/api/ai/student-coach', async (req, res) => {
    try {
      const { triggerLabel, telemetry, todaySummary, latestSomatic } = req.body ?? {};
      if (!telemetry || typeof telemetry.currentBattery !== 'number') {
        return res
          .status(400)
          .json({ error: 'Se requieren datos de telemetría válidos para analizar tu día.' });
      }

      const ai = getAiClient();

      const prompt = `Soy un estudiante universitario/académico usando esta app para gestionar mi energía cognitiva y llevar mi día de la mejor forma. Acabo de registrar un nuevo dato:

- Evento recién ingresado: ${typeof triggerLabel === 'string' ? triggerLabel : 'Actualización de estado'}
- Batería cognitiva actual: ${Number(telemetry.currentBattery).toFixed(1)}% (Inicio B0: ${Number(telemetry.startBatteryB0 ?? 80).toFixed(1)}%, Margen sobre Línea Roja 45%: ${Number(telemetry.bufferAboveRedLine ?? 0).toFixed(1)}%)
- Tiempo despierto acumulado: ${Number(telemetry.awakeHours ?? 0).toFixed(2)} horas (Drenaje basal acumulado: -${Number(telemetry.basalDrainPct ?? 0).toFixed(1)}%, tasa actual: -${Number(telemetry.currentHourlyBasalRate ?? 1.5).toFixed(2)}%/h, aceleración >14h activa: ${telemetry.isAcceleratedFatigue ? 'Sí' : 'No'})
- Carga parasitaria acumulada: -${Number(telemetry.parasiticDrainPct ?? 0).toFixed(1)}%
- Zona actual: ${telemetry.zone ?? 'NOMINAL'} · Modo Contingencia: ${telemetry.contingencyMode ? 'Sí (<75% al despertar)' : 'No'}
- Resumen de hoy: ${Number(todaySummary?.totalDeepMin ?? 0)} min de estudio/trabajo profundo, ${Number(todaySummary?.totalTenseMin ?? 0)} min de tensión social, ${Number(todaySummary?.totalFragmentMin ?? 0)} min de distracción/scroll, ${Number(todaySummary?.totalRecoveryMin ?? 0)} min de pausas NSDR/corporales.
- Actividades recientes hoy: ${Array.isArray(todaySummary?.recentEvents) && todaySummary.recentEvents.length > 0 ? todaySummary.recentEvents.join('; ') : 'Ninguna aún'}
- Último radar somático: ${latestSomatic ? `Y=${latestSomatic.somaticTotalY}/20 (Mandíbula=${latestSomatic.jawNeck}, Respiración=${latestSomatic.breath}, Ojos=${latestSomatic.eyes}, Víscera=${latestSomatic.gut}), Bienestar=${latestSomatic.wellnessScore}/10` : 'Sin chequeo somático hoy'}

Analiza mi estado exacto en este momento y dame recomendaciones concretas y prácticas de estudiante para llevar el resto de mi día (estudio, clases, tareas, pausas y sueño) sin cruzar la Línea Roja del 45%.`;

      const response = await ai.models.generateContent({
        model: 'gemini-3.1-flash-lite',
        contents: prompt,
        config: {
          systemInstruction:
            'Eres un mentor de rendimiento cognitivo y bienestar para un estudiante. Hablas en español natural de tú (cercano, claro, práctico y directo, sin clichés motivacionales vacíos). Cada recomendación debe apoyarse en los datos exactos del estudiante (batería actual, horas despierto, drenaje basal, señales somáticas y bloques acumulados hoy). Mantén cada campo breve (1 a 2 frases concretas).',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              statusHeadline: {
                type: Type.STRING,
                description: 'Diagnóstico breve de 1 línea sobre cómo está el estudiante justo ahora.',
              },
              nextBestAction: {
                type: Type.STRING,
                description: 'Acción concreta recomendada para los próximos 30 a 60 minutos.',
              },
              studyPacing: {
                type: Type.STRING,
                description: 'Cómo organizar bloques de estudio, clases o tareas mecánicas el resto del día.',
              },
              microHabitNow: {
                type: Type.STRING,
                description: 'Un micro-hábito físico o mental inmediato (agua, pausa visual, respiración, caminata o corte de pantalla).',
              },
              cautionFlag: {
                type: Type.STRING,
                description: 'Advertencia clave sobre Línea Roja 45%, horas despierto >14h o tensión somática, o confirmación positiva si va bien.',
              },
              recommendedMode: {
                type: Type.STRING,
                enum: [
                  'ESTUDIO_PROFUNDO',
                  'CLASES_Y_APUNTES',
                  'PAUSA_ACTIVA',
                  'DESCANSO_URGENTE',
                ],
              },
            },
            required: [
              'statusHeadline',
              'nextBestAction',
              'studyPacing',
              'microHabitNow',
              'cautionFlag',
              'recommendedMode',
            ],
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim());
      return res.json({
        id: `coach-${Date.now()}`,
        triggerLabel: typeof triggerLabel === 'string' ? triggerLabel : 'Análisis manual',
        ...parsed,
        batteryAtAnalysis: Number(telemetry.currentBattery),
        awakeHoursAtAnalysis: Number(telemetry.awakeHours ?? 0),
        generatedAt: new Date().toISOString(),
      });
    } catch (err) {
      const { status, message } = formatApiError(err);
      return res.status(status).json({ error: message });
    }
  });

  // =========================================================================
  // Google Sheets Backend Integration (End-of-Day Wellness Average & Sync)
  // =========================================================================

  const SHEETS_API_BASE = 'https://sheets.googleapis.com/v4/spreadsheets';

  const SHEET_SCHEMAS: Record<string, string[]> = {
    Daily_Wellness_Summary: [
      'Date',
      'Avg_Wellness_Index_0_100',
      'Avg_Perceived_Wellness_1_10',
      'Avg_Somatic_Y_4_20',
      'Peak_Somatic_Y',
      'Start_Battery_B0',
      'Avg_Battery_Day',
      'End_Battery',
      'Min_Battery',
      'Total_Awake_Hrs',
      'Total_Basal_Drain_Pct',
      'Total_Parasitic_Drain_Pct',
      'Deep_Work_Min',
      'Tense_Conv_Min',
      'Fragmentation_Min',
      'Recovery_NSDR_Min',
      'Activities_Count',
      'Checkins_Count',
      'Day_Status',
      'Closed_At',
    ],
    Daily_Baseline: [
      'Date',
      'Prev_End_Bat',
      'Sleep_Hrs',
      'Sleep_Qual',
      'Morning_Somatic',
      'Parasitic_Level',
      'Start_Battery_B0',
      'Target_Max_Blocks',
    ],
    Activity_Logs: [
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
    ],
    Somatic_Checkins: [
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
    ],
    Regression_Insights: [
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
    ],
  };

  function extractBearerToken(req: express.Request): string | null {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
    const token = authHeader.slice(7).trim();
    return token.length > 10 ? token : null;
  }

  async function sheetsApiRequest(
    token: string,
    url: string,
    options: RequestInit = {}
  ): Promise<{ ok: boolean; status: number; data: any }> {
    const response = await fetch(url, {
      ...options,
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        ...(options.headers || {}),
      },
    });
    const text = await response.text();
    let data: any = {};
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      data = { raw: text };
    }
    return { ok: response.ok, status: response.status, data };
  }

  async function ensureTabsAndHeaders(token: string, spreadsheetId: string) {
    const metaRes = await sheetsApiRequest(
      token,
      `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}?fields=properties.title,sheets.properties.title`
    );
    if (!metaRes.ok) {
      throw {
        status: metaRes.status,
        message:
          metaRes.data?.error?.message ||
          'No se pudo acceder a la hoja de Google Sheets. Verifica el ID y los permisos.',
      };
    }

    const title: string = metaRes.data?.properties?.title || 'Pulso Somático';
    const existingTabs = new Set<string>(
      (metaRes.data?.sheets || []).map((s: any) => s?.properties?.title).filter(Boolean)
    );

    const missingTabs = Object.keys(SHEET_SCHEMAS).filter((tab) => !existingTabs.has(tab));
    if (missingTabs.length > 0) {
      const addRes = await sheetsApiRequest(
        token,
        `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
        {
          method: 'POST',
          body: JSON.stringify({
            requests: missingTabs.map((tabName) => ({
              addSheet: { properties: { title: tabName } },
            })),
          }),
        }
      );
      if (!addRes.ok) {
        throw {
          status: addRes.status,
          message: addRes.data?.error?.message || 'Error al crear pestañas faltantes en la hoja.',
        };
      }
    }

    // Write headers only on tabs where row 1 is currently empty
    for (const [tabName, headers] of Object.entries(SHEET_SCHEMAS)) {
      const checkRes = await sheetsApiRequest(
        token,
        `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(
          `${tabName}!A1:A1`
        )}`
      );
      const hasHeader =
        checkRes.ok && Array.isArray(checkRes.data?.values) && checkRes.data.values.length > 0;
      if (!hasHeader) {
        await sheetsApiRequest(
          token,
          `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(
            `${tabName}!A1`
          )}?valueInputOption=RAW`,
          {
            method: 'PUT',
            body: JSON.stringify({ values: [headers] }),
          }
        );
      }
    }

    return { title, tabs: Object.keys(SHEET_SCHEMAS) };
  }

  /**
   * 5. Initialize or Create Structured Google Sheet for Pulso Somático
   */
  app.post('/api/sheets/init', async (req, res) => {
    const token = extractBearerToken(req);
    if (!token) {
      return res.status(401).json({ error: 'Token de autorización de Google requerido.' });
    }

    try {
      const requestedId =
        typeof req.body?.spreadsheetId === 'string' ? req.body.spreadsheetId.trim() : '';

      if (requestedId) {
        const info = await ensureTabsAndHeaders(token, requestedId);
        return res.json({
          spreadsheetId: requestedId,
          title: info.title,
          tabs: info.tabs,
          spreadsheetUrl: `https://docs.google.com/spreadsheets/d/${requestedId}/edit`,
        });
      }

      const newTitle =
        typeof req.body?.title === 'string' && req.body.title.trim()
          ? req.body.title.trim().slice(0, 120)
          : 'Pulso Somático — Telemetría y Bienestar';

      const createRes = await sheetsApiRequest(token, SHEETS_API_BASE, {
        method: 'POST',
        body: JSON.stringify({
          properties: { title: newTitle },
          sheets: Object.keys(SHEET_SCHEMAS).map((tabName) => ({
            properties: { title: tabName },
          })),
        }),
      });

      if (!createRes.ok) {
        return res.status(createRes.status).json({
          error:
            createRes.data?.error?.message ||
            'No se pudo crear la hoja en Google Sheets. Revisa tus permisos.',
        });
      }

      const spreadsheetId: string = createRes.data.spreadsheetId;
      await ensureTabsAndHeaders(token, spreadsheetId);

      return res.json({
        spreadsheetId,
        title: newTitle,
        tabs: Object.keys(SHEET_SCHEMAS),
        spreadsheetUrl:
          createRes.data.spreadsheetUrl ||
          `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`,
      });
    } catch (err: any) {
      const status = typeof err?.status === 'number' ? err.status : 500;
      const message = err?.message || 'Error al configurar Google Sheets.';
      return res.status(status).json({ error: message });
    }
  });

  /**
   * 6. End-of-Day Wellness Average Calculation & Deduplicated Sync to Google Sheets
   */
  app.post('/api/sheets/close-day', async (req, res) => {
    const token = extractBearerToken(req);
    if (!token) {
      return res.status(401).json({ error: 'Token de autorización de Google requerido.' });
    }

    try {
      const spreadsheetId =
        typeof req.body?.spreadsheetId === 'string' ? req.body.spreadsheetId.trim() : '';
      const days = Array.isArray(req.body?.days) ? req.body.days : [];
      const basalConfig = req.body?.basalConfig ?? DEFAULT_BASAL_CONFIG;
      const referenceNowMs =
        typeof req.body?.referenceNowMs === 'number' ? req.body.referenceNowMs : Date.now();

      if (!spreadsheetId || days.length === 0) {
        return res
          .status(400)
          .json({ error: 'Se requiere un spreadsheetId válido y al menos un día para cerrar.' });
      }

      await ensureTabsAndHeaders(token, spreadsheetId);

      // Read existing keys to prevent duplicate rows on repeated end-of-day closes
      const [existingSummaryDatesRes, existingBaselineDatesRes, existingActIdsRes, existingChkTsRes] =
        await Promise.all([
          sheetsApiRequest(
            token,
            `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(
              'Daily_Wellness_Summary!A:A'
            )}`
          ),
          sheetsApiRequest(
            token,
            `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(
              'Daily_Baseline!A:A'
            )}`
          ),
          sheetsApiRequest(
            token,
            `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(
              'Activity_Logs!C:C'
            )}`
          ),
          sheetsApiRequest(
            token,
            `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(
              'Somatic_Checkins!A:A'
            )}`
          ),
        ]);

      const summaryDateToRow = new Map<string, number>();
      (existingSummaryDatesRes.data?.values || []).forEach((r: string[], idx: number) => {
        if (idx > 0 && r?.[0]) summaryDateToRow.set(String(r[0]), idx + 1);
      });

      const baselineDateToRow = new Map<string, number>();
      (existingBaselineDatesRes.data?.values || []).forEach((r: string[], idx: number) => {
        if (idx > 0 && r?.[0]) baselineDateToRow.set(String(r[0]), idx + 1);
      });

      const existingEventIds = new Set<string>(
        (existingActIdsRes.data?.values || [])
          .slice(1)
          .map((r: string[]) => String(r?.[0] || ''))
          .filter(Boolean)
      );

      const existingCheckTs = new Set<string>(
        (existingChkTsRes.data?.values || [])
          .slice(1)
          .map((r: string[]) => String(r?.[0] || ''))
          .filter(Boolean)
      );

      const computedSummaries = [];
      const summaryRowsToAppend: any[][] = [];
      const baselineRowsToAppend: any[][] = [];
      const activityRowsToAppend: any[][] = [];
      const checkinRowsToAppend: any[][] = [];

      for (const dayEntry of days) {
        if (!dayEntry?.date || !dayEntry?.baseline) continue;
        const activities = Array.isArray(dayEntry.activities) ? dayEntry.activities : [];
        const checkins = Array.isArray(dayEntry.checkins) ? dayEntry.checkins : [];

        const summary = computeDailyWellnessSummary({
          date: dayEntry.date,
          baseline: dayEntry.baseline,
          activities,
          checkins,
          basalConfig,
          referenceNowMs,
        });
        computedSummaries.push(summary);

        const summaryRow = [
          summary.date,
          summary.avgWellnessIndex,
          summary.avgPerceivedWellness,
          summary.avgSomaticY,
          summary.peakSomaticY,
          summary.startBatteryB0,
          summary.avgBattery,
          summary.endBattery,
          summary.minBattery,
          summary.totalAwakeHrs,
          summary.totalBasalDrainPct,
          summary.totalParasiticDrainPct,
          summary.deepWorkMin,
          summary.tenseConvMin,
          summary.fragmentationMin,
          summary.recoveryNsdrMin,
          summary.activitiesCount,
          summary.checkinsCount,
          summary.dayStatus,
          summary.closedAt,
        ];

        const existingSummaryRowIdx = summaryDateToRow.get(summary.date);
        if (existingSummaryRowIdx) {
          await sheetsApiRequest(
            token,
            `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(
              `Daily_Wellness_Summary!A${existingSummaryRowIdx}:T${existingSummaryRowIdx}`
            )}?valueInputOption=USER_ENTERED`,
            {
              method: 'PUT',
              body: JSON.stringify({ values: [summaryRow] }),
            }
          );
        } else {
          summaryRowsToAppend.push(summaryRow);
        }

        const b = dayEntry.baseline;
        const baselineRow = [
          b.date,
          b.prevEndBattery,
          b.sleepHrs,
          b.sleepQual,
          b.morningSomatic,
          b.parasiticLevel,
          b.startBatteryB0,
          b.targetMaxBlocks,
        ];
        const existingBaseRowIdx = baselineDateToRow.get(b.date);
        if (existingBaseRowIdx) {
          await sheetsApiRequest(
            token,
            `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(
              `Daily_Baseline!A${existingBaseRowIdx}:H${existingBaseRowIdx}`
            )}?valueInputOption=USER_ENTERED`,
            {
              method: 'PUT',
              body: JSON.stringify({ values: [baselineRow] }),
            }
          );
        } else {
          baselineRowsToAppend.push(baselineRow);
        }

        for (const a of activities) {
          if (existingEventIds.has(a.id)) continue;
          existingEventIds.add(a.id);
          activityRowsToAppend.push([
            new Date(a.timestamp).toISOString(),
            a.date,
            a.id,
            a.standardizedType,
            a.durationMin,
            a.multiplier,
            a.energyDelta,
            a.runningBattery,
            a.powerMode,
            a.rawNote || '',
          ]);
        }

        for (const c of checkins) {
          const isoTs = new Date(c.timestamp).toISOString();
          if (existingCheckTs.has(isoTs)) continue;
          existingCheckTs.add(isoTs);
          checkinRowsToAppend.push([
            isoTs,
            c.date,
            c.jawNeck,
            c.breath,
            c.eyes,
            c.gut,
            c.somaticTotalY,
            c.wellnessScore,
            c.runningBatteryAtCheck,
            c.awakeHoursAtCheck,
          ]);
        }
      }

      const appendTab = async (tab: string, rows: any[][]) => {
        if (rows.length === 0) return;
        const r = await sheetsApiRequest(
          token,
          `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(
            `${tab}!A1`
          )}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
          {
            method: 'POST',
            body: JSON.stringify({ values: rows }),
          }
        );
        if (!r.ok) {
          throw {
            status: r.status,
            message: r.data?.error?.message || `Error escribiendo en pestaña ${tab}.`,
          };
        }
      };

      await Promise.all([
        appendTab('Daily_Wellness_Summary', summaryRowsToAppend),
        appendTab('Daily_Baseline', baselineRowsToAppend),
        appendTab('Activity_Logs', activityRowsToAppend),
        appendTab('Somatic_Checkins', checkinRowsToAppend),
      ]);

      return res.json({
        syncedDays: computedSummaries.length,
        summaries: computedSummaries,
      });
    } catch (err: any) {
      const status = typeof err?.status === 'number' ? err.status : 500;
      const message = err?.message || 'Error al cerrar el día en Google Sheets.';
      return res.status(status).json({ error: message });
    }
  });

  /**
   * 7. Read Longitudinal Daily Wellness Averages from Google Sheets
   */
  app.get('/api/sheets/summaries', async (req, res) => {
    const token = extractBearerToken(req);
    if (!token) {
      return res.status(401).json({ error: 'Token de autorización de Google requerido.' });
    }

    const spreadsheetId =
      typeof req.query?.spreadsheetId === 'string' ? req.query.spreadsheetId.trim() : '';
    if (!spreadsheetId) {
      return res.status(400).json({ error: 'Falta el parámetro spreadsheetId.' });
    }

    try {
      const metaRes = await sheetsApiRequest(
        token,
        `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}?fields=properties.title,sheets.properties.title`
      );
      if (!metaRes.ok) {
        return res.status(metaRes.status).json({
          error:
            metaRes.data?.error?.message ||
            'No se pudo leer la hoja de cálculo. Verifica permisos y el ID.',
        });
      }

      const title = metaRes.data?.properties?.title || 'Google Sheet';
      const existingTabs = new Set<string>(
        (metaRes.data?.sheets || []).map((s: any) => s?.properties?.title).filter(Boolean)
      );

      if (!existingTabs.has('Daily_Wellness_Summary')) {
        return res.json({ title, summaries: [] });
      }

      const valuesRes = await sheetsApiRequest(
        token,
        `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(
          'Daily_Wellness_Summary!A2:T500'
        )}`
      );
      if (!valuesRes.ok) {
        return res.status(valuesRes.status).json({
          error: valuesRes.data?.error?.message || 'Error leyendo Daily_Wellness_Summary.',
        });
      }

      const rows: string[][] = Array.isArray(valuesRes.data?.values) ? valuesRes.data.values : [];
      const summaries = rows
        .filter((r) => r && r[0])
        .map((r) => ({
          date: String(r[0]),
          avgWellnessIndex: Number(r[1]) || 0,
          avgPerceivedWellness: Number(r[2]) || 0,
          avgSomaticY: Number(r[3]) || 0,
          peakSomaticY: Number(r[4]) || 0,
          startBatteryB0: Number(r[5]) || 0,
          avgBattery: Number(r[6]) || 0,
          endBattery: Number(r[7]) || 0,
          minBattery: Number(r[8]) || 0,
          totalAwakeHrs: Number(r[9]) || 0,
          totalBasalDrainPct: Number(r[10]) || 0,
          totalParasiticDrainPct: Number(r[11]) || 0,
          deepWorkMin: Number(r[12]) || 0,
          tenseConvMin: Number(r[13]) || 0,
          fragmentationMin: Number(r[14]) || 0,
          recoveryNsdrMin: Number(r[15]) || 0,
          activitiesCount: Number(r[16]) || 0,
          checkinsCount: Number(r[17]) || 0,
          dayStatus:
            r[18] === 'Óptimo' || r[18] === 'Estable' || r[18] === 'Sobrecarga'
              ? r[18]
              : 'Estable',
          closedAt: String(r[19] || ''),
        }))
        .sort((a, b) => b.date.localeCompare(a.date));

      return res.json({ title, summaries });
    } catch (err: any) {
      return res.status(500).json({
        error: err?.message || 'Error inesperado al leer los promedios diarios desde Google Sheets.',
      });
    }
  });

  // Vite dev middleware or static production serving
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Pulso Somático server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
