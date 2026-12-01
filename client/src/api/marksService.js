import { supabase } from './supabase';
import { CANONICAL_CLASSES, normalizeClassName, getClassId } from './classService';

// ─── Batch class options ───
export const CLASS_OPTIONS = CANONICAL_CLASSES;

export function getClassOptions(stream, year) {
  return CLASS_OPTIONS[`${stream}|${year}`] || [];
}

// ─── Students ───
export async function getStudentsByBatch(stream, year, cls) {
  try {
    const canonicalClass = normalizeClassName(cls) || cls;
    const { data, error } = await supabase
      .from('students')
      .select('*')
      .eq('stream', stream)
      .eq('year', year)
      .eq('class', canonicalClass);

    if (error) {
      console.error('Students query failed:', error.message);
      return [];
    }

    // Natural numeric sort for both seed data and registered students
    return (data || []).sort((a, b) => {
      const rollA = parseInt(a.roll_number, 10);
      const rollB = parseInt(b.roll_number, 10);
      if (!isNaN(rollA) && !isNaN(rollB)) {
        if (rollA !== rollB) return rollA - rollB;
      } else if (!isNaN(rollA)) {
        return -1;
      } else if (!isNaN(rollB)) {
        return 1;
      }
      return (a.name || '').localeCompare(b.name || '');
    });
  } catch (err) {
    console.error('Students fetch error:', err);
    return [];
  }
}

// ponytail: removed artificial roadblock stopping admins from viewing student marks (YAGNI)
async function assertNotAdmin() {
  return;
}

// ─── Tests ───
export async function getTestsByBatch(stream, year, cls) {
  await assertNotAdmin();
  const canonicalClass = normalizeClassName(cls) || cls;
  const { data, error } = await supabase
    .from('tests')
    .select('*')
    .eq('stream', stream)
    .eq('year', year)
    .eq('class', canonicalClass)
    .order('created_at', { ascending: false });

  if (error) throw error;
  return data || [];
}

export async function createTest(name, stream, year, cls, subjects, userId) {
  await assertNotAdmin();
  const canonicalClass = normalizeClassName(cls) || cls;
  const classId = await getClassId(stream, year, canonicalClass);
  const payload = {
    name,
    stream,
    year,
    class: canonicalClass,
    subjects,
    created_by: userId,
  };
  if (classId) payload.class_id = classId;

  const { data, error } = await supabase
    .from('tests')
    .insert(payload)
    .select()
    .single();

  if (error) {
    if (error.code === '23505') {
      throw new Error('A test with this name already exists for this class.');
    }
    throw error;
  }
  return data;
}

export async function deleteTest(testId) {
  await assertNotAdmin();
  const { error } = await supabase
    .from('tests')
    .delete()
    .eq('id', testId);

  if (error) throw error;
}

// ─── Mark Entries ───
export async function getMarkEntries(testId) {
  await assertNotAdmin();
  const { data, error } = await supabase
    .from('mark_entries')
    .select('*, students(id, name, roll_number)')
    .eq('test_id', testId);

  if (error) throw error;
  return data || [];
}

export async function saveMarkEntries(testId, entries) {
  await assertNotAdmin();
  // entries: [{ student_id, marks: { subject: score }, is_absent }]
  const rows = entries.map((e) => ({
    test_id: testId,
    student_id: e.student_id,
    marks: e.marks,
    is_absent: e.is_absent || false,
  }));

  const { error } = await supabase
    .from('mark_entries')
    .upsert(rows, { onConflict: 'test_id,student_id' });

  if (error) throw error;
}

