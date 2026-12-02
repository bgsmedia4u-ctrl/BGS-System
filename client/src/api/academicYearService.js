import { supabase } from './supabase';
import { getClassId, normalizeClassName } from './classService';

let academicYearsCache = null;

const FALLBACK_ACADEMIC_YEARS = [
  { id: null, name: '2026-27', start_date: '2026-06-01', end_date: '2027-05-31', is_current: true }
];

/**
 * Fetches academic years from public.academic_years ordered with is_current first.
 */
export async function fetchAcademicYears({ forceRefresh = false } = {}) {
  if (!academicYearsCache || forceRefresh) {
    try {
      const { data, error } = await supabase
        .from('academic_years')
        .select('*')
        .order('is_current', { ascending: false })
        .order('name', { ascending: false });
      if (!error && Array.isArray(data) && data.length > 0) {
        academicYearsCache = data;
      } else if (error) {
        academicYearsCache = FALLBACK_ACADEMIC_YEARS;
      }
    } catch (err) {
      console.warn('Could not fetch academic_years:', err?.message);
      academicYearsCache = FALLBACK_ACADEMIC_YEARS;
    }
  }

  if (!academicYearsCache || academicYearsCache.length === 0) {
    return FALLBACK_ACADEMIC_YEARS;
  }
  return academicYearsCache;
}

export async function getCurrentAcademicYear() {
  const years = await fetchAcademicYears();
  return years.find(y => y.is_current) || years[0] || null;
}

export async function getCurrentAcademicYearId() {
  const curr = await getCurrentAcademicYear();
  return curr?.id || null;
}

export async function createAcademicYear({ name, start_date, end_date, is_current = false }) {
  if (is_current) {
    await supabase.from('academic_years').update({ is_current: false }).eq('is_current', true);
  }
  const { data, error } = await supabase
    .from('academic_years')
    .insert([{ name: name.trim(), start_date: start_date || null, end_date: end_date || null, is_current }])
    .select()
    .single();
  if (error) throw error;
  academicYearsCache = null;
  return data;
}

export function clearAcademicYearsCache() {
  academicYearsCache = null;
}

/**
 * Dry-run preview for promoting students from sourceYearId -> targetYearId.
 * - 1st Year -> 2nd Year (next free roll number in target academic year/batch)
 * - 2nd Year -> Alumni (status = 'Alumni', marks & attendance preserved under sourceYearId)
 */
export async function previewStudentPromotion({ sourceYearId, targetYearId, stream = 'ALL' }) {
  if (!sourceYearId || !targetYearId) {
    throw new Error('Select both source and target academic years.');
  }
  if (sourceYearId === targetYearId) {
    throw new Error('Source and target academic years must be different.');
  }

  // Load active students belonging to sourceYearId (via student_enrollments or students.academic_year_id)
  let stuQuery = supabase
    .from('students')
    .select('*')
    .eq('academic_year_id', sourceYearId)
    .neq('status', 'Alumni');

  if (stream !== 'ALL') {
    stuQuery = stuQuery.eq('stream', stream);
  }

  const { data: sourceStudents, error: srcErr } = await stuQuery;
  if (srcErr) throw srcErr;

  // Load existing enrollments in targetYearId to allocate next free roll numbers without conflicts
  const { data: targetEnrollments } = await supabase
    .from('student_enrollments')
    .select('student_id, stream, year, class, roll_number')
    .eq('academic_year_id', targetYearId);

  const alreadyInTarget = new Set((targetEnrollments || []).map(e => e.student_id));
  const maxRollMap = new Map();
  (targetEnrollments || []).forEach(e => {
    const k = `${e.stream}|${e.year}|${e.class}`;
    const r = parseInt(e.roll_number, 10) || 0;
    if (r > (maxRollMap.get(k) || 0)) maxRollMap.set(k, r);
  });

  const sorted = [...(sourceStudents || [])].sort((a, b) => {
    if (a.year !== b.year) return (a.year || '').localeCompare(b.year || '');
    if (a.stream !== b.stream) return (a.stream || '').localeCompare(b.stream || '');
    if (a.class !== b.class) return (a.class || '').localeCompare(b.class || '');
    return (parseInt(a.roll_number, 10) || 0) - (parseInt(b.roll_number, 10) || 0);
  });

  const promotions = [];
  const graduations = [];
  const skipped = [];

  for (const stu of sorted) {
    const canonicalClass = normalizeClassName(stu.class) || stu.class;
    if (stu.year === '1st Year') {
      if (alreadyInTarget.has(stu.id)) {
        skipped.push({ ...stu, reason: 'Already enrolled in target year' });
        continue;
      }
      const targetBatchKey = `${stu.stream}|2nd Year|${canonicalClass}`;
      const nextRoll = (maxRollMap.get(targetBatchKey) || 0) + 1;
      maxRollMap.set(targetBatchKey, nextRoll);

      promotions.push({
        studentId: stu.id,
        name: stu.name,
        stream: stu.stream,
        fromYear: '1st Year',
        toYear: '2nd Year',
        class: canonicalClass,
        fromRoll: stu.roll_number,
        toRoll: nextRoll,
      });
    } else if (stu.year === '2nd Year') {
      graduations.push({
        studentId: stu.id,
        name: stu.name,
        stream: stu.stream,
        fromYear: '2nd Year',
        toStatus: 'Alumni',
        class: canonicalClass,
        fromRoll: stu.roll_number,
      });
    }
  }

  return {
    promotions,
    graduations,
    skipped,
    summary: {
      promotedCount: promotions.length,
      graduatedCount: graduations.length,
      skippedCount: skipped.length,
    },
  };
}

/**
 * Executes the student promotion plan in the database while preserving all old-year
 * enrollments, marks, and attendance sessions under sourceYearId.
 */
export async function executeStudentPromotion({ sourceYearId, targetYearId, stream = 'ALL', setTargetAsCurrent = false }) {
  const plan = await previewStudentPromotion({ sourceYearId, targetYearId, stream });

  // Fetch source enrollments for lineage linking
  const { data: srcEnrollments } = await supabase
    .from('student_enrollments')
    .select('id, student_id')
    .eq('academic_year_id', sourceYearId);
  const srcEnrollMap = new Map((srcEnrollments || []).map(e => [e.student_id, e.id]));

  // 1. Promote 1st Year -> 2nd Year in targetYearId
  for (const p of plan.promotions) {
    const classId = await getClassId(p.stream, p.toYear, p.class);
    const enrollmentPayload = {
      student_id: p.studentId,
      academic_year_id: targetYearId,
      stream: p.stream,
      year: p.toYear,
      class: p.class,
      ...(classId ? { class_id: classId } : {}),
      roll_number: p.toRoll,
      status: 'Active',
      promoted_from_enrollment_id: srcEnrollMap.get(p.studentId) || null,
    };

    const { error: enrollErr } = await supabase
      .from('student_enrollments')
      .upsert(enrollmentPayload, { onConflict: 'student_id,academic_year_id' });
    if (enrollErr) throw enrollErr;

    const studentUpdate = {
      academic_year_id: targetYearId,
      year: p.toYear,
      class: p.class,
      ...(classId ? { class_id: classId } : {}),
      roll_number: p.toRoll,
      status: 'Active',
      updated_at: new Date().toISOString(),
    };
    const { error: stuErr } = await supabase
      .from('students')
      .update(studentUpdate)
      .eq('id', p.studentId);
    if (stuErr) throw stuErr;
  }

  // 2. Graduate 2nd Year -> Alumni (keeps marks/attendance under sourceYearId intact)
  for (const g of plan.graduations) {
    await supabase
      .from('student_enrollments')
      .update({ status: 'Alumni' })
      .eq('student_id', g.studentId)
      .eq('academic_year_id', sourceYearId);

    const { error: gradErr } = await supabase
      .from('students')
      .update({ status: 'Alumni', updated_at: new Date().toISOString() })
      .eq('id', g.studentId);
    if (gradErr) throw gradErr;
  }

  // Optionally switch current academic year
  if (setTargetAsCurrent) {
    await supabase.from('academic_years').update({ is_current: false }).eq('is_current', true);
    await supabase.from('academic_years').update({ is_current: true }).eq('id', targetYearId);
    academicYearsCache = null;
  }

  return plan.summary;
}
