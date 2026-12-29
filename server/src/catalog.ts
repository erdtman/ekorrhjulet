import type { Category, Exercise } from './types.js';

/**
 * Built-in exercise catalog, seeded from traningsschema.md (v6).
 * Read-only in MVP. pool_order is the rank within the category's rotation pool.
 */

const yt = (q: string) => `https://www.youtube.com/results?search_query=${q.replace(/ /g, '+')}`;

interface SeedRow {
  id: string;
  category: Category;
  name_sv: string;
  name_en: string;
  video_url: string;
  notes_sv: string;
  notes_en: string;
}

const rows: SeedRow[] = [
  // Tryck (chest, triceps, shoulders)
  { id: 'tryck-diamond-pushup', category: 'tryck', name_sv: 'Diamant­armhävning', name_en: 'Diamond push-up', video_url: yt('FitnessFAQs diamond push up'), notes_sv: '~30 · golv', notes_en: '~30 · floor' },
  { id: 'tryck-dips-straight', category: 'tryck', name_sv: 'Dips, raka', name_en: 'Straight dips', video_url: yt('FitnessFAQs dips tutorial'), notes_sv: '~30 · barr / två stolar / parallettes', notes_en: '~30 · bars / two chairs / parallettes' },
  { id: 'tryck-pike-pushup', category: 'tryck', name_sv: 'Pike push-up', name_en: 'Pike push-up', video_url: yt('FitnessFAQs pike push up'), notes_sv: '~8, lätt · golv', notes_en: '~8, light · floor' },
  { id: 'tryck-archer-pushup', category: 'tryck', name_sv: 'Archer­armhävning', name_en: 'Archer push-up', video_url: yt('FitnessFAQs archer push up'), notes_sv: '~8 · golv', notes_en: '~8 · floor' },
  { id: 'tryck-scap-wallslides', category: 'tryck', name_sv: 'Scap push-ups + wall slides', name_en: 'Scap push-ups + wall slides', video_url: yt('FitnessFAQs scapular push ups'), notes_sv: 'lätt · golv / vägg', notes_en: 'light · floor / wall' },
  { id: 'tryck-dips-tempo', category: 'tryck', name_sv: 'Dips, tempo 3 s ner', name_en: 'Dips, 3 s negative', video_url: yt('FitnessFAQs dips tutorial'), notes_sv: '~20 · barr / två stolar / parallettes', notes_en: '~20 · bars / two chairs / parallettes' },
  { id: 'tryck-deficit-pushup', category: 'tryck', name_sv: 'Deficit-/djupa armhävningar', name_en: 'Deficit push-ups', video_url: yt('FitnessFAQs push up technique'), notes_sv: '~10 · golv + två upphöjningar', notes_en: '~10 · floor + two elevations' },
  { id: 'tryck-explosive-pushup', category: 'tryck', name_sv: 'Explosiva armhävningar / ringdips', name_en: 'Explosive push-ups / ring dips', video_url: yt('Jeff Nippard explosive push up'), notes_sv: 'periodvis · golv eller ringar', notes_en: 'periodically · floor or rings' },

  // Bål (core, posture)
  { id: 'bal-plank', category: 'bal', name_sv: 'Planka', name_en: 'Plank', video_url: yt('FitnessFAQs plank'), notes_sv: '30–45 s · golv', notes_en: '30–45 s · floor' },
  { id: 'bal-hanging-leg-raise', category: 'bal', name_sv: 'Hängande benlyft', name_en: 'Hanging leg raise', video_url: yt('FitnessFAQs hanging leg raise'), notes_sv: '~20 · stång', notes_en: '~20 · bar' },
  { id: 'bal-side-plank', category: 'bal', name_sv: 'Sidoplanka', name_en: 'Side plank', video_url: yt('Jeff Nippard side plank'), notes_sv: '30 s/sida · golv', notes_en: '30 s/side · floor' },
  { id: 'bal-hollow-hold', category: 'bal', name_sv: 'Hollow hold', name_en: 'Hollow hold', video_url: yt('FitnessFAQs hollow body'), notes_sv: '30–45 s · golv', notes_en: '30–45 s · floor' },
  { id: 'bal-dead-hang', category: 'bal', name_sv: 'Overhead-dödhäng', name_en: 'Overhead dead hang', video_url: yt('FitnessFAQs dead hang'), notes_sv: '~30 s · stång', notes_en: '~30 s · bar' },
  { id: 'bal-russian-twist', category: 'bal', name_sv: 'Russian twist', name_en: 'Russian twist', video_url: yt('Jeff Nippard russian twist'), notes_sv: '~30 · golv', notes_en: '~30 · floor' },

  // Ben (knee- and hip-dominant alternating)
  { id: 'ben-squat', category: 'ben', name_sv: 'Knäböj, vanliga', name_en: 'Squats', video_url: yt('FitnessFAQs squat technique'), notes_sv: '~30 · golv (knä)', notes_en: '~30 · floor (knee)' },
  { id: 'ben-glute-bridge', category: 'ben', name_sv: 'Glutebrygga', name_en: 'Glute bridge', video_url: yt('Jeff Nippard glute bridge'), notes_sv: '~30 · golv (höft)', notes_en: '~30 · floor (hip)' },
  { id: 'ben-bulgarian-split', category: 'ben', name_sv: 'Bulgarian split squat', name_en: 'Bulgarian split squat', video_url: yt('Jeff Nippard bulgarian split squat'), notes_sv: '~8/ben · stol/bänk (knä)', notes_en: '~8/leg · chair/bench (knee)' },
  { id: 'ben-tempo-squat', category: 'ben', name_sv: 'Tempo-knäböj, 3 s ner', name_en: 'Tempo squats, 3 s down', video_url: yt('FitnessFAQs squat technique'), notes_sv: '~20 · golv (knä)', notes_en: '~20 · floor (knee)' },
  { id: 'ben-single-leg-bridge', category: 'ben', name_sv: 'Enbens glutebrygga', name_en: 'Single-leg glute bridge', video_url: yt('Jeff Nippard single leg glute bridge'), notes_sv: '~15/ben · golv (höft)', notes_en: '~15/leg · floor (hip)' },
  { id: 'ben-step-ups', category: 'ben', name_sv: 'Step-ups på stol', name_en: 'Step-ups', video_url: yt('Jeff Nippard step up'), notes_sv: '~15/ben · stol/bänk (knä)', notes_en: '~15/leg · chair/bench (knee)' },
  { id: 'ben-pistol-progression', category: 'ben', name_sv: 'Pistol-progression', name_en: 'Pistol squat progression', video_url: yt('FitnessFAQs pistol squat'), notes_sv: '~5/ben · golv (knä)', notes_en: '~5/leg · floor (knee)' },

  // Drag (vertical and horizontal pulling alternating)
  { id: 'drag-chin-ups', category: 'drag', name_sv: 'Chin-ups', name_en: 'Chin-ups', video_url: yt('FitnessFAQs chin up'), notes_sv: '~5–8 · stång (vertikal)', notes_en: '~5–8 · bar (vertical)' },
  { id: 'drag-table-rows', category: 'drag', name_sv: 'Rodd under bordet', name_en: 'Table rows', video_url: yt('FitnessFAQs australian pull up'), notes_sv: '20–30 · stadigt bord (horisontell)', notes_en: '20–30 · sturdy table (horizontal)' },
  { id: 'drag-pull-ups', category: 'drag', name_sv: 'Pull-ups', name_en: 'Pull-ups', video_url: yt('FitnessFAQs pull up tutorial'), notes_sv: '~5–8 · stång (vertikal)', notes_en: '~5–8 · bar (vertical)' },
  { id: 'drag-negative-pull-ups', category: 'drag', name_sv: 'Negativa pull-ups', name_en: 'Negative pull-ups', video_url: yt('FitnessFAQs pull up progression'), notes_sv: '~3–5 · stång (vertikal)', notes_en: '~3–5 · bar (vertical)' },
  { id: 'drag-scapular-pulls', category: 'drag', name_sv: 'Scapular pulls', name_en: 'Scapular pulls', video_url: yt('FitnessFAQs scapula pull up'), notes_sv: '~8–10 · stång (vertikal)', notes_en: '~8–10 · bar (vertical)' },
  { id: 'drag-low-rows', category: 'drag', name_sv: 'Rodd, lägre kropp / en arm', name_en: 'Rows, lower body / one arm', video_url: yt('FitnessFAQs australian pull up'), notes_sv: 'bord / lågt fäste (horisontell)', notes_en: 'table / low anchor (horizontal)' },
  { id: 'drag-archer-pull-ups', category: 'drag', name_sv: 'Archer-/breda pull-ups', name_en: 'Archer / wide pull-ups', video_url: yt('FitnessFAQs archer pull up'), notes_sv: '~5 · stång (vertikal)', notes_en: '~5 · bar (vertical)' },
];

const poolCounters: Record<string, number> = {};

export const CATALOG: Exercise[] = rows.map((r) => {
  poolCounters[r.category] = (poolCounters[r.category] ?? 0) + 1;
  return { ...r, pool_order: poolCounters[r.category] };
});

export const CATALOG_BY_ID = new Map(CATALOG.map((e) => [e.id, e]));

export function pool(category: Category): Exercise[] {
  return CATALOG.filter((e) => e.category === category).sort((a, b) => a.pool_order - b.pool_order);
}
