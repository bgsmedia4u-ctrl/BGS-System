import { supabase } from './supabase';
import { normalizeClassName, getClassId } from './classService';
import { getCurrentAcademicYearId } from './academicYearService';
import { getNextAttendanceStatus, normalizeAttendanceStatus } from '../utils/attendanceUtils';

export async function getAttendanceSession(stream, year, cls, date, academicYearId = null) {
  const canonicalClass = normalizeClassName(cls) || cls;
  const effectiveAyId = academicYearId || (await getCurrentAcademicYearId());
  let query = supabase
    .from('attendance_sessions')
    .select('*')
    .eq('stream', stream)
    .eq('year', year)
    .eq('class', canonicalClass)
    .eq('date', date);

  if (effectiveAyId && effectiveAyId !== 'ALL') {
    query = query.eq('academic_year_id', effectiveAyId);
  }

  const { data, error } = await query.maybeSingle();

  if (error) throw error;
  return data;
}

export async function getAttendanceRecords(sessionId) {
  if (!sessionId) return [];
  const { data, error } = await supabase
    .from('attendance_records')
    .select('*')
    .eq('session_id', sessionId);

  if (error) throw error;
  return data || [];
}

export async function getAllAttendanceSessions(limit = 100) {
  const { data, error } = await supabase
    .from('attendance_sessions')
    .select('*, attendance_records(id, student_id, status, is_absent, source, remarks)')
    .order('date', { ascending: false })
    .limit(limit);

  if (error) throw error;
  return data || [];
}

export async function deleteAttendanceSession(sessionId) {
  if (!sessionId) return;
  
  // Delete records first
  await supabase
    .from('attendance_records')
    .delete()
    .eq('session_id', sessionId);

  // Delete session
  const { error } = await supabase
    .from('attendance_sessions')
    .delete()
    .eq('id', sessionId);

  if (error) throw error;
}

export async function saveAttendance(stream, year, cls, date, records, userId, academicYearId = null) {
  const canonicalClass = normalizeClassName(cls) || cls;
  const effectiveAyId = academicYearId || (await getCurrentAcademicYearId());
  // 1. Get or create session
  let session = await getAttendanceSession(stream, year, canonicalClass, date, effectiveAyId);
  
  if (!session) {
    const classId = await getClassId(stream, year, canonicalClass);
    const insertPayload = {
      stream, year, class: canonicalClass, date, source: 'teacher', created_by: userId
    };
    if (classId) insertPayload.class_id = classId;
    if (effectiveAyId) insertPayload.academic_year_id = effectiveAyId;

    let { data: newSession, error: sessionErr } = await supabase
      .from('attendance_sessions')
      .insert(insertPayload)
      .select()
      .single();

    if (sessionErr && (sessionErr.code === 'PGRST204' || sessionErr.code === '42703')) {
      ({ data: newSession, error: sessionErr } = await supabase
        .from('attendance_sessions')
        .insert({ stream, year, class: canonicalClass, date, created_by: userId })
        .select()
        .single());
    }

    if (sessionErr) {
      if (sessionErr.code === '23505') {
        session = await getAttendanceSession(stream, year, canonicalClass, date, effectiveAyId);
      }
      if (!session) throw sessionErr;
    } else {
      session = newSession;
    }
  } else {
    // Touch session updated_at
    try {
      await supabase
        .from('attendance_sessions')
        .update({ updated_at: new Date().toISOString() })
        .eq('id', session.id);
    } catch (e) {
      // Non-fatal
    }
  }

  // 2. Prepare records (Present / Absent / Leave with teacher source)
  const recordsToInsert = records.map(r => {
    const status = r.status
      ? normalizeAttendanceStatus(r.status)
      : (r.is_absent ? 'Absent' : 'Present');
    return {
      session_id: session.id,
      student_id: r.student_id,
      status,
      is_absent: status === 'Absent',
      source: r.source || 'teacher',
      remarks: r.remarks || null
    };
  });

  if (recordsToInsert.length > 0) {
    const { error: upsertErr } = await supabase
      .from('attendance_records')
      .upsert(recordsToInsert, { onConflict: 'session_id,student_id' });
      
    if (upsertErr) {
      const legacyRecords = (upsertErr.code === 'PGRST204' || upsertErr.code === '42703')
        ? recordsToInsert.map(({ session_id, student_id, is_absent, remarks }) => ({
            session_id,
            student_id,
            is_absent,
            remarks
          }))
        : recordsToInsert;

      console.warn('Upsert attendance fallback to delete-insert:', upsertErr.message);
      await supabase
        .from('attendance_records')
        .delete()
        .eq('session_id', session.id);
        
      const { error: insertErr } = await supabase
        .from('attendance_records')
        .insert(legacyRecords);
        
      if (insertErr) throw insertErr;
    }
  }

  return session;
}

export async function toggleAttendanceRecord(recordId, currentStatusOrIsAbsent) {
  const currentStatus = typeof currentStatusOrIsAbsent === 'boolean'
    ? (currentStatusOrIsAbsent ? 'Absent' : 'Present')
    : normalizeAttendanceStatus(currentStatusOrIsAbsent);
  const nextStatus = getNextAttendanceStatus(currentStatus);

  let { data, error } = await supabase
    .from('attendance_records')
    .update({ status: nextStatus, is_absent: nextStatus === 'Absent' })
    .eq('id', recordId)
    .select('*, attendance_sessions(*)')
    .single();

  if (error && (error.code === 'PGRST204' || error.code === '42703')) {
    ({ data, error } = await supabase
      .from('attendance_records')
      .update({ is_absent: nextStatus === 'Absent' })
      .eq('id', recordId)
      .select('*, attendance_sessions(*)')
      .single());
  }

  if (error) throw error;
  return data;
}

export async function setStudentAttendanceStatus(sessionId, studentId, statusOrIsAbsent) {
  const status = typeof statusOrIsAbsent === 'boolean'
    ? (statusOrIsAbsent ? 'Absent' : 'Present')
    : normalizeAttendanceStatus(statusOrIsAbsent);

  const { data, error } = await supabase
    .from('attendance_records')
    .upsert(
      { session_id: sessionId, student_id: studentId, status, is_absent: status === 'Absent', source: 'teacher' },
      { onConflict: 'session_id,student_id' }
    )
    .select('*, attendance_sessions(*)')
    .single();

  if (error) throw error;
  return data;
}
