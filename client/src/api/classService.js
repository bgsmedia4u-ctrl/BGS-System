import { supabase } from './supabase';

export const STREAMS = ['Science', 'Commerce'];
export const YEARS = ['1st Year', '2nd Year'];

export const SECTION_CLASSES = ['Class A', 'Class B'];
export const PROGRAM_CLASSES = ['FTB - 1', 'FTB - 2', 'FTB - 3', 'CS', 'Inspire'];

export const CANONICAL_CLASSES = {
  'Science|1st Year': ['FTB - 1', 'FTB - 2', 'FTB - 3', 'CS', 'Class A', 'Class B', 'Inspire'],
  'Science|2nd Year': ['FTB - 1', 'FTB - 2', 'FTB - 3', 'CS', 'Class A', 'Class B', 'Inspire'],
  'Commerce|1st Year': ['Class A', 'Class B'],
  'Commerce|2nd Year': ['Class A', 'Class B'],
};

let classesCache = null;

/**
 * Normalizes any legacy/variant class string (e.g. "ftb01", "FTB-01", "1st FTB - 2", "cs")
 * into its single canonical class name. Returns null if unrecognized.
 */
export function normalizeClassName(rawName) {
  if (!rawName || typeof rawName !== 'string') return null;
  let cleaned = rawName.trim().toLowerCase();
  if (!cleaned) return null;

  // Strip embedded year prefixes like "1st FTB - 1", "2nd CS", "I PUC Class A", "II Year FTB-2"
  cleaned = cleaned
    .replace(/^(?:(?:1st|2nd)(?:\s*(?:year|puc))?|(?:ii?)\s*(?:year|puc)|ii?\b)\s*[-:]?\s*/i, '')
    .trim();

  if (/^ftb\s*[-_]?\s*0?1$/i.test(cleaned) || cleaned === 'ftb') return 'FTB - 1';
  if (/^ftb\s*[-_]?\s*0?2$/i.test(cleaned)) return 'FTB - 2';
  if (/^ftb\s*[-_]?\s*0?3$/i.test(cleaned)) return 'FTB - 3';
  if (/^(cs|computer\s*science)$/i.test(cleaned)) return 'CS';
  if (/^(class\s*[-_]?\s*a|sec(tion)?\s*[-_]?\s*a|a)$/i.test(cleaned)) return 'Class A';
  if (/^(class\s*[-_]?\s*b|sec(tion)?\s*[-_]?\s*b|b)$/i.test(cleaned)) return 'Class B';
  if (/^inspire$/i.test(cleaned)) return 'Inspire';

  return null;
}

/**
 * Groups class names into Sections vs Programs so dropdowns never mix them ungrouped.
 */
export function groupClassOptions(classList) {
  const unique = Array.from(new Set((classList || []).filter(Boolean)));
  const sections = unique.filter(c => SECTION_CLASSES.includes(c));
  const programs = unique.filter(c => PROGRAM_CLASSES.includes(c));
  const other = unique.filter(c => !SECTION_CLASSES.includes(c) && !PROGRAM_CLASSES.includes(c));
  return { sections, programs, other };
}

function buildFallbackClasses() {
  return Object.entries(CANONICAL_CLASSES).flatMap(([key, names]) => {
    const [s, y] = key.split('|');
    return names.map((name, idx) => ({
      id: `${s}|${y}|${name}`,
      stream: s,
      year: y,
      name,
      display_name: name,
      sort_order: idx + 1,
    }));
  });
}

/**
 * Fetches canonical class rows from public.classes (with in-memory caching).
 * Falls back to CANONICAL_CLASSES if the classes table is unavailable.
 */
export async function fetchClasses({ stream, year, forceRefresh = false } = {}) {
  if (!classesCache || forceRefresh) {
    try {
      const { data, error } = await supabase
        .from('classes')
        .select('id, stream, year, name, display_name, sort_order')
        .order('sort_order', { ascending: true });
      if (!error && Array.isArray(data) && data.length > 0) {
        classesCache = data;
      } else if (error) {
        classesCache = buildFallbackClasses();
      }
    } catch (err) {
      console.warn('Could not load classes lookup table, using canonical fallback:', err?.message);
      classesCache = buildFallbackClasses();
    }
  }

  const rows = classesCache && classesCache.length > 0 ? classesCache : buildFallbackClasses();

  return rows.filter(r => {
    if (stream && r.stream !== stream) return false;
    if (year && r.year !== year) return false;
    return true;
  });
}

export async function getClassId(stream, year, cls) {
  const canonical = normalizeClassName(cls) || cls;
  const rows = await fetchClasses({ stream, year });
  const match = rows.find(r => r.name === canonical);
  return match && !String(match.id).includes('|') ? match.id : null;
}

export function clearClassesCache() {
  classesCache = null;
}
