import { useState, useEffect } from 'react';
import { Check, Dog, Guitar, Pencil, X } from 'lucide-react';
import {
  ActivityTypeId,
  DurationMultiplier,
  LiveTelemetrySnapshot,
  PersonalCompanionProfile,
} from '../types/telemetry';

export const PACK_ILLUSTRATION_URL =
  '/assets/aistudio/Gemini_Generated_Image_pj2ok5pj2ok5pj2o_02869517.jpg';
export const GUARDABARRANCO_EMBLEM_URL =
  '/assets/aistudio/guardabarranco_channel_avatar_lava_kf_v2_1795892457425_095415de.jpg';

interface PersonalCompanionBannerProps {
  profile: PersonalCompanionProfile;
  snapshot: LiveTelemetrySnapshot;
  todayPackWalksCount: number;
  onUpdateProfile: (next: PersonalCompanionProfile) => void;
  onQuickLog: (params: {
    type: ActivityTypeId;
    multiplier: DurationMultiplier;
    note: string;
    source: 'preset';
  }) => void;
}

function getCompanionMessage(
  snapshot: LiveTelemetrySnapshot,
  dogNames: [string, string, string]
): { headline: string; detail: string; statusColor: string } {
  const [d1, d2, d3] = dogNames;
  const packList = `${d1}, ${d2} y ${d3}`;

  if (snapshot.zone === 'RED_LINE' || snapshot.awakeHours >= 15) {
    return {
      headline: `Modo Seguro con ${packList}`,
      detail:
        'Tu batería cruzó la línea de protección o tu vigilia está alta. Cierra pantallas, respira o sal un momento tranquilo con tus perros antes de dormir.',
      statusColor: 'text-rose-300',
    };
  }

  if (snapshot.zone === 'YELLOW_WARNING' || snapshot.isAcceleratedFatigue) {
    return {
      headline: `Pausa recomendada con tu manada`,
      detail: `Batería en ${snapshot.currentBattery.toFixed(1)}%. Un paseo corto con ${packList} o 15 min de guitarra/NSDR frenará la fatiga acumulada.`,
      statusColor: 'text-amber-300',
    };
  }

  return {
    headline: `Energía nominal · Equipo KF listo`,
    detail: `Tienes ${snapshot.bufferAboveRedLine.toFixed(1)}% de margen útil sobre la línea roja. Aprovecha un bloque de estudio y recompénsate después con ${packList}.`,
    statusColor: 'text-sky-300',
  };
}

export function PersonalCompanionBanner({
  profile,
  snapshot,
  todayPackWalksCount,
  onUpdateProfile,
  onQuickLog,
}: PersonalCompanionBannerProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [ownerDraft, setOwnerDraft] = useState(profile.ownerName);
  const [dog0Draft, setDog0Draft] = useState(profile.dogNames[0]);
  const [dog1Draft, setDog1Draft] = useState(profile.dogNames[1]);
  const [dog2Draft, setDog2Draft] = useState(profile.dogNames[2]);

  useEffect(() => {
    setOwnerDraft(profile.ownerName);
    setDog0Draft(profile.dogNames[0]);
    setDog1Draft(profile.dogNames[1]);
    setDog2Draft(profile.dogNames[2]);
  }, [profile]);

  const companionMsg = getCompanionMessage(snapshot, profile.dogNames);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    onUpdateProfile({
      ownerName: ownerDraft.trim() || 'Kevin (KF)',
      dogNames: [
        dog0Draft.trim() || 'Poodle',
        dog1Draft.trim() || 'Husky Gris',
        dog2Draft.trim() || 'Husky Negro',
      ],
      emblemLabel: profile.emblemLabel || 'Guardabarranco KF',
    });
    setIsEditing(false);
  };

  const handleCancel = () => {
    setOwnerDraft(profile.ownerName);
    setDog0Draft(profile.dogNames[0]);
    setDog1Draft(profile.dogNames[1]);
    setDog2Draft(profile.dogNames[2]);
    setIsEditing(false);
  };

  return (
    <section
      aria-label="Cabina personal y manada"
      className="bg-white border border-slate-200 rounded-xl overflow-hidden"
    >
      <div className="grid grid-cols-1 lg:grid-cols-12">
        {/* Left: User + Electric Guitar + 3 Dogs Illustration */}
        <div className="lg:col-span-7 relative bg-slate-950 min-h-[220px] sm:min-h-[250px] overflow-hidden">
          <img
            src={PACK_ILLUSTRATION_URL}
            alt={`${profile.ownerName} con su guitarra y sus tres perros: ${profile.dogNames.join(', ')}`}
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover object-center"
          />
          {/* Subtle bottom scrim for readable live companion status */}
          <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/25 to-transparent pointer-events-none" />

          <div className="absolute inset-x-0 bottom-0 p-4 sm:p-5 flex flex-col gap-1">
            <p className={`text-xs font-semibold tracking-wide ${companionMsg.statusColor}`}>
              {companionMsg.headline}
            </p>
            <p className="text-xs sm:text-sm text-slate-100 leading-snug max-w-xl">
              {companionMsg.detail}
            </p>
          </div>
        </div>

        {/* Right: Guardabarranco KF Emblem, Editable Pack Names & 1-Tap Recovery Actions */}
        <div className="lg:col-span-5 p-5 flex flex-col justify-between gap-4 border-t lg:border-t-0 lg:border-l border-slate-200">
          <div className="space-y-3.5">
            {/* Emblem + Owner Identity */}
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <img
                  src={GUARDABARRANCO_EMBLEM_URL}
                  alt="Emblema Guardabarranco KF"
                  referrerPolicy="no-referrer"
                  className="w-12 h-12 rounded-xl object-cover border border-slate-200 shrink-0 bg-slate-950"
                />
                <div className="min-w-0">
                  <h2 className="text-sm sm:text-base font-semibold text-slate-900 truncate">
                    Cabina de {profile.ownerName}
                  </h2>
                  <p className="text-xs text-slate-500 truncate">
                    {profile.emblemLabel} · Manada de 3
                  </p>
                </div>
              </div>

              {!isEditing && (
                <button
                  type="button"
                  onClick={() => setIsEditing(true)}
                  className="px-2.5 py-1.5 min-h-[36px] text-xs font-medium text-slate-600 hover:text-slate-900 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors flex items-center gap-1.5 shrink-0"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  <span>Nombres</span>
                </button>
              )}
            </div>

            {isEditing ? (
              <form onSubmit={handleSave} className="space-y-2.5 pt-1">
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    Tu nombre en la cabina
                  </label>
                  <input
                    type="text"
                    value={ownerDraft}
                    onChange={(e) => setOwnerDraft(e.target.value)}
                    placeholder="Ej. Kevin (KF)"
                    maxLength={32}
                    className="w-full px-3 py-1.5 min-h-[38px] text-xs sm:text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-sky-600"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Poodle
                    </label>
                    <input
                      type="text"
                      value={dog0Draft}
                      onChange={(e) => setDog0Draft(e.target.value)}
                      placeholder="Nombre 1"
                      maxLength={20}
                      className="w-full px-2.5 py-1.5 min-h-[38px] text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-sky-600"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Husky gris
                    </label>
                    <input
                      type="text"
                      value={dog1Draft}
                      onChange={(e) => setDog1Draft(e.target.value)}
                      placeholder="Nombre 2"
                      maxLength={20}
                      className="w-full px-2.5 py-1.5 min-h-[38px] text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-sky-600"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Husky negro
                    </label>
                    <input
                      type="text"
                      value={dog2Draft}
                      onChange={(e) => setDog2Draft(e.target.value)}
                      placeholder="Nombre 3"
                      maxLength={20}
                      className="w-full px-2.5 py-1.5 min-h-[38px] text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-sky-600"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={handleCancel}
                    className="px-3 py-1.5 min-h-[36px] text-xs font-medium text-slate-600 hover:text-slate-900 rounded-lg flex items-center gap-1"
                  >
                    <X className="w-3.5 h-3.5" />
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    className="px-3.5 py-1.5 min-h-[36px] bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold rounded-lg flex items-center gap-1"
                  >
                    <Check className="w-3.5 h-3.5" />
                    Guardar
                  </button>
                </div>
              </form>
            ) : (
              <div className="pt-2 border-t border-slate-100 space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500">Tu manada</span>
                  <span className="font-medium text-slate-800 text-right">
                    {profile.dogNames[0]} · {profile.dogNames[1]} · {profile.dogNames[2]}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500">Pausas de anclaje hoy</span>
                  <span className="tabular-telemetry font-medium text-slate-800">
                    {todayPackWalksCount} registro(s)
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* 1-Tap Personalized Recovery & Embodied Anchors */}
          {!isEditing && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                onClick={() =>
                  onQuickLog({
                    type: 'embodied',
                    multiplier: 0.5,
                    note: `Paseo con ${profile.dogNames.join(', ')}`,
                    source: 'preset',
                  })
                }
                className="min-h-[44px] px-3 py-2 bg-slate-50 hover:bg-sky-50 border border-slate-200 hover:border-sky-300 rounded-lg text-left transition-colors flex items-center gap-2.5 active:scale-[0.99]"
              >
                <Dog className="w-4 h-4 text-sky-600 shrink-0" />
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-900 truncate">
                    Paseo con perros
                  </p>
                  <p className="text-[11px] text-slate-500 tabular-telemetry">
                    23 min · Ancla (-1.0%)
                  </p>
                </div>
              </button>

              <button
                type="button"
                onClick={() =>
                  onQuickLog({
                    type: 'nsdr',
                    multiplier: 1,
                    note: 'Reseteo con guitarra y respiración KF',
                    source: 'preset',
                  })
                }
                className="min-h-[44px] px-3 py-2 bg-emerald-50/70 hover:bg-emerald-50 border border-emerald-200 hover:border-emerald-300 rounded-lg text-left transition-colors flex items-center gap-2.5 active:scale-[0.99]"
              >
                <Guitar className="w-4 h-4 text-emerald-700 shrink-0" />
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-900 truncate">
                    Guitarra / NSDR
                  </p>
                  <p className="text-[11px] text-emerald-700 tabular-telemetry font-medium">
                    15 min · Recarga (+4.0%)
                  </p>
                </div>
              </button>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
