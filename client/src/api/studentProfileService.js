import { supabase } from './supabase';
import { normalizeClassName, getClassId } from './classService';
import { getCurrentAcademicYearId } from './academicYearService';

// ─── Query Individual Student ───
export async function getStudentById(studentId) {
  const { data, error } = await supabase
    .from('students')
    .select('*')
    .eq('id', studentId)
    .maybeSingle();

  if (error) throw error;
  return data;
}

// ─── Query All Students ───
export async function getAllStudents() {
  try {
    const { data, error } = await supabase
      .from('students')
      .select('*')
      .limit(5000)
      .order('stream', { ascending: true })
      .order('year', { ascending: true })
      .order('class', { ascending: true });
    if (error) throw error;

    // Natural numeric sort by roll number so seeded students and registered students sort identically (1, 2, ... 10)
    return (data || []).sort((a, b) => {
      if (a.stream !== b.stream) return (a.stream || '').localeCompare(b.stream || '');
      if (a.year !== b.year) return (a.year || '').localeCompare(b.year || '');
      if (a.class !== b.class) return (a.class || '').localeCompare(b.class || '');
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
    console.error('getAllStudents error:', err);
    return [];
  }
}

// ─── Query Student Marks with Test Metadata ───
export async function getStudentMarks(studentId) {
  try {
    let markEntries = [];
    // Attempt standard relationship join
    const { data, error } = await supabase
      .from('mark_entries')
      .select('*, tests(*)')
      .eq('student_id', studentId);

    if (error) {
      // Fallback: Query mark_entries and hydrate tests separately
      const { data: rawEntries, error: rawError } = await supabase
        .from('mark_entries')
        .select('*')
        .eq('student_id', studentId);

      if (!rawError && rawEntries && rawEntries.length > 0) {
        const testIds = [...new Set(rawEntries.map(e => e.test_id).filter(Boolean))];
        if (testIds.length > 0) {
          const { data: testRows } = await supabase
            .from('tests')
            .select('*')
            .in('id', testIds);
          const testMap = new Map((testRows || []).map(t => [t.id, t]));
          markEntries = rawEntries.map(e => ({
            ...e,
            tests: testMap.get(e.test_id) || null
          }));
        } else {
          markEntries = rawEntries;
        }
      }
    } else if (data) {
      markEntries = data;
    }

    // Sort by test date/creation descending
    const sorted = markEntries.sort((a, b) => {
      const dateA = new Date(a.tests?.created_at || a.created_at || 0);
      const dateB = new Date(b.tests?.created_at || b.created_at || 0);
      return dateB - dateA;
    });

    return sorted;
  } catch (err) {
    console.error('getStudentMarks error:', err);
    return [];
  }
}

// ─── Query Historical Enrollment for Academic Year ───
export async function getStudentEnrollmentForYear(studentId, academicYearId) {
  if (!studentId || !academicYearId || academicYearId === 'ALL') return null;
  const { data, error } = await supabase
    .from('student_enrollments')
    .select('*')
    .eq('student_id', studentId)
    .eq('academic_year_id', academicYearId)
    .maybeSingle();
  if (error) return null;
  return data;
}

// ─── Query Comprehensive Test & Marks Report ───
export async function getStudentTestReport(studentId, stream, year, cls, academicYearId = null) {
  // 1. Fetch all tests conducted for this student's batch
  let batchTests = [];
  try {
    const canonicalClass = normalizeClassName(cls) || cls;
    let query = supabase
      .from('tests')
      .select('*')
      .eq('stream', stream)
      .eq('year', year)
      .eq('class', canonicalClass)
      .order('created_at', { ascending: false });
    if (academicYearId && academicYearId !== 'ALL') {
      query = query.eq('academic_year_id', academicYearId);
    }
    const { data, error } = await query;
    if (!error && data) {
      batchTests = data;
    }
  } catch (e) {
    console.warn('Failed to fetch batch tests:', e);
  }

  // 2. Fetch all mark entries recorded for this student (with relational fallback)
  let markEntries = [];
  try {
    const { data, error } = await supabase
      .from('mark_entries')
      .select('*, tests(*)')
      .eq('student_id', studentId);

    if (error) {
      // Fallback query if embedded join fails
      const { data: rawEntries } = await supabase
        .from('mark_entries')
        .select('*')
        .eq('student_id', studentId);

      if (rawEntries && rawEntries.length > 0) {
        const testIds = [...new Set(rawEntries.map(e => e.test_id).filter(Boolean))];
        if (testIds.length > 0) {
          const { data: testRows } = await supabase
            .from('tests')
            .select('*')
            .in('id', testIds);
          const testMap = new Map((testRows || []).map(t => [t.id, t]));
          markEntries = rawEntries.map(e => ({
            ...e,
            tests: testMap.get(e.test_id) || null
          }));
        } else {
          markEntries = rawEntries;
        }
      }
    } else if (data) {
      markEntries = data;
    }
  } catch (e) {
    console.warn('Failed to fetch student mark entries:', e);
  }

  const markMap = new Map();
  markEntries.forEach(me => {
    markMap.set(me.test_id, me);
  });

  // Build combined list of tests: start with all batch tests conducted
  const allTests = [...batchTests];
  // Add any test the student wrote from previous classes or batches (matching academicYearId if filtered)
  markEntries.forEach(me => {
    if (
      me.tests &&
      !allTests.some(t => t.id === me.test_id) &&
      (!academicYearId || academicYearId === 'ALL' || me.tests.academic_year_id === academicYearId)
    ) {
      allTests.push(me.tests);
    }
  });

  // Sort tests by creation date descending
  allTests.sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0));

  const testReports = allTests.map(test => {
    const entry = markMap.get(test.id);
    const isRecorded = Boolean(entry);
    const isAbsent = Boolean(!entry || entry.is_absent);
    const isAttended = Boolean(entry && !entry.is_absent);

    // Safely parse marks JSON if returned as a string
    let marksObj = entry?.marks || {};
    if (typeof marksObj === 'string') {
      try {
        marksObj = JSON.parse(marksObj);
      } catch (e) {
        marksObj = {};
      }
    }

    // Safely parse test subjects
    let rawSubjects = test.subjects || [];
    if (typeof rawSubjects === 'string') {
      try {
        rawSubjects = JSON.parse(rawSubjects);
      } catch (e) {
        rawSubjects = [];
      }
    }

    let subjects = [];
    if (Array.isArray(rawSubjects) && rawSubjects.length > 0) {
      subjects = rawSubjects.map(s => {
        const name = typeof s === 'string' ? s : (s?.name || 'Subject');
        const maxMarks = typeof s === 'string' ? 100 : (Number(s?.maxMarks) || 100);
        const score = marksObj[name] !== undefined && marksObj[name] !== '' && marksObj[name] !== null ? Number(marksObj[name]) : null;
        return { name, maxMarks, score };
      });
    } else if (marksObj && typeof marksObj === 'object' && Object.keys(marksObj).length > 0) {
      subjects = Object.entries(marksObj).map(([name, val]) => ({
        name,
        maxMarks: 100,
        score: val !== '' && val !== null ? Number(val) : null
      }));
    }

    let totalScore = 0;
    let totalMaxMarks = 0;
    subjects.forEach(sub => {
      totalMaxMarks += sub.maxMarks;
      if (sub.score !== null && !isNaN(sub.score)) {
        totalScore += sub.score;
      }
    });

    const percentage = totalMaxMarks > 0 && isAttended ? Math.round((totalScore / totalMaxMarks) * 100) : 0;

    return {
      testId: test.id,
      testName: test.name,
      createdAt: test.created_at,
      subjects,
      marks: marksObj,
      totalScore,
      totalMaxMarks,
      percentage,
      isRecorded,
      isAttended,
      isAbsent
    };
  });

  const testsConducted = allTests.length;
  const testsAttended = testReports.filter(t => t.isAttended).length;
  const testsAbsent = testsConducted - testsAttended;

  const attendedReports = testReports.filter(t => t.isAttended && t.totalMaxMarks > 0);
  const averageScore = attendedReports.length > 0
    ? Math.round(attendedReports.reduce((sum, r) => sum + r.percentage, 0) / attendedReports.length)
    : 0;

  return {
    testsConducted,
    testsAttended,
    testsAbsent,
    averageScore,
    testReports
  };
}

// ─── Query Student Attendance History ───
export async function getStudentAttendance(studentId, academicYearId = null) {
  try {
    let attendanceData = [];
    const { data, error } = await supabase
      .from('attendance_records')
      .select('*, attendance_sessions(*)')
      .eq('student_id', studentId);

    if (error) {
      // Fallback query if embedded join fails
      const { data: rawRecords, error: rawError } = await supabase
        .from('attendance_records')
        .select('*')
        .eq('student_id', studentId);

      if (!rawError && rawRecords && rawRecords.length > 0) {
        const sessionIds = [...new Set(rawRecords.map(r => r.session_id).filter(Boolean))];
        if (sessionIds.length > 0) {
          const { data: sessionRows } = await supabase
            .from('attendance_sessions')
            .select('*')
            .in('id', sessionIds);
          const sessionMap = new Map((sessionRows || []).map(s => [s.id, s]));
          attendanceData = rawRecords.map(r => ({
            ...r,
            attendance_sessions: sessionMap.get(r.session_id) || null
          }));
        } else {
          attendanceData = rawRecords;
        }
      }
    } else if (data) {
      attendanceData = data;
    }

    if (academicYearId && academicYearId !== 'ALL') {
      attendanceData = attendanceData.filter(
        r => r.attendance_sessions?.academic_year_id === academicYearId
      );
    }

    // Sort by session date descending
    const sorted = attendanceData.sort((a, b) => {
      const dateA = new Date(a.attendance_sessions?.date || a.created_at || 0);
      const dateB = new Date(b.attendance_sessions?.date || b.created_at || 0);
      return dateB - dateA;
    });

    return sorted;
  } catch (err) {
    console.error('getStudentAttendance error:', err);
    return [];
  }
}

// ─── Query Compliances & Teacher Remarks ───
export async function getStudentCompliances(studentId, academicYearId = null) {
  try {
    let records = [];
    const { data, error } = await supabase
      .from('attendance_records')
      .select('remarks, attendance_sessions(date, academic_year_id)')
      .eq('student_id', studentId)
      .not('remarks', 'is', null)
      .not('remarks', 'eq', '');

    if (error) {
      // Fallback query
      const { data: rawRecords } = await supabase
        .from('attendance_records')
        .select('remarks, session_id')
        .eq('student_id', studentId)
        .not('remarks', 'is', null)
        .not('remarks', 'eq', '');

      if (rawRecords && rawRecords.length > 0) {
        const sessionIds = [...new Set(rawRecords.map(r => r.session_id).filter(Boolean))];
        const { data: sessionRows } = await supabase
          .from('attendance_sessions')
          .select('id, date, academic_year_id')
          .in('id', sessionIds);
        const sessionMap = new Map((sessionRows || []).map(s => [s.id, s]));
        records = rawRecords.map(r => ({
          remarks: r.remarks,
          attendance_sessions: sessionMap.get(r.session_id) || null
        }));
      }
    } else if (data) {
      records = data;
    }

    if (academicYearId && academicYearId !== 'ALL') {
      records = records.filter(
        r => r.attendance_sessions?.academic_year_id === academicYearId
      );
    }

    const sorted = records.sort((a, b) => {
      const dateA = new Date(a.attendance_sessions?.date || 0);
      const dateB = new Date(b.attendance_sessions?.date || 0);
      return dateB - dateA;
    });

    return sorted.map(item => ({
      date: item.attendance_sessions?.date,
      remark: item.remarks
    }));
  } catch (err) {
    console.error('getStudentCompliances error:', err);
    return [];
  }
}

// ─── Uniqueness & Roll Number Helpers ───
export async function checkRollNumberAvailable(stream, year, cls, rollNumber, excludeStudentId = null, academicYearId = null) {
  const rollInt = parseInt(rollNumber, 10);
  if (isNaN(rollInt) || rollInt <= 0) return false;

  try {
    const canonicalClass = normalizeClassName(cls) || cls;
    const effectiveAyId = academicYearId || (await getCurrentAcademicYearId());
    let query = supabase
      .from('students')
      .select('id, name, roll_number')
      .eq('stream', stream)
      .eq('year', year)
      .eq('class', canonicalClass);

    if (effectiveAyId) {
      query = query.eq('academic_year_id', effectiveAyId);
    }

    if (excludeStudentId) {
      query = query.neq('id', excludeStudentId);
    }

    const { data, error } = await query;
    if (error) {
      console.warn('Check roll number query failed:', error.message);
      return true;
    }
    // Match numerically to guarantee parity across string (seeds) and integer (registered) roll numbers
    const exists = (data || []).some(s => parseInt(s.roll_number, 10) === rollInt);
    return !exists;
  } catch (err) {
    return true;
  }
}

export async function getNextAvailableRollNumber(stream, year, cls, academicYearId = null) {
  try {
    const canonicalClass = normalizeClassName(cls) || cls;
    const effectiveAyId = academicYearId || (await getCurrentAcademicYearId());
    let query = supabase
      .from('students')
      .select('roll_number')
      .eq('stream', stream)
      .eq('year', year)
      .eq('class', canonicalClass);

    if (effectiveAyId) {
      query = query.eq('academic_year_id', effectiveAyId);
    }

    const { data, error } = await query;

    if (error || !data || data.length === 0) return 1;

    const rollNumbers = data
      .map(s => parseInt(s.roll_number, 10))
      .filter(n => !isNaN(n) && n > 0);

    if (rollNumbers.length === 0) return 1;
    const maxRoll = Math.max(...rollNumbers);
    return maxRoll + 1;
  } catch (e) {
    return 1;
  }
}

// ─── Register Student (ADD) ───
export async function registerStudent(studentData) {
  const rollInt = parseInt(studentData.roll_number, 10);
  if (isNaN(rollInt) || rollInt <= 0) {
    throw new Error('Please specify a valid positive roll number.');
  }

  const canonicalClass = normalizeClassName(studentData.class) || studentData.class;
  const [classId, effectiveAyId] = await Promise.all([
    getClassId(studentData.stream, studentData.year, canonicalClass),
    studentData.academic_year_id || getCurrentAcademicYearId()
  ]);

  // Validate uniqueness in the specified batch
  const isAvailable = await checkRollNumberAvailable(
    studentData.stream,
    studentData.year,
    canonicalClass,
    rollInt,
    null,
    effectiveAyId
  );

  if (!isAvailable) {
    throw new Error(
      `Roll No ${rollInt} is already occupied in ${studentData.stream} (${studentData.year}) - ${canonicalClass}. Each student must have a unique roll number in their class.`
    );
  }

  const fullPayload = {
    name: studentData.name.trim(),
    stream: studentData.stream,
    year: studentData.year,
    class: canonicalClass,
    ...(classId ? { class_id: classId } : {}),
    ...(effectiveAyId ? { academic_year_id: effectiveAyId } : {}),
    roll_number: rollInt,
    parent_phone: studentData.parent_phone?.trim() || null,
    status: studentData.status || 'Active',
    parent_name: studentData.parent_name?.trim() || null,
    notes: studentData.notes?.trim() || null
  };

  try {
    const { data, error } = await supabase
      .from('students')
      .insert([fullPayload])
      .select()
      .single();

    if (error) {
      // Fallback if extended columns are not yet deployed in live schema
      if (error.message && (error.message.includes('column') || error.code === 'PGRST204')) {
        const corePayload = {
          name: fullPayload.name,
          stream: fullPayload.stream,
          year: fullPayload.year,
          class: fullPayload.class,
          roll_number: fullPayload.roll_number,
          parent_phone: fullPayload.parent_phone
        };
        const { data: retryData, error: retryError } = await supabase
          .from('students')
          .insert([corePayload])
          .select()
          .single();

        if (retryError) throw retryError;
        return retryData;
      }
      throw error;
    }

    if (data && effectiveAyId) {
      await supabase.from('student_enrollments').upsert({
        student_id: data.id,
        academic_year_id: effectiveAyId,
        stream: data.stream,
        year: data.year,
        class: data.class,
        ...(classId ? { class_id: classId } : {}),
        roll_number: data.roll_number,
        status: data.status || 'Active'
      }, { onConflict: 'student_id,academic_year_id' }).catch(() => {});
    }

    return data;
  } catch (err) {
    throw err;
  }
}

// ─── Update Student Details ───
export async function updateStudent(studentId, studentData) {
  const rollInt = parseInt(studentData.roll_number, 10);
  if (isNaN(rollInt) || rollInt <= 0) {
    throw new Error('Please specify a valid positive roll number.');
  }

  // Check uniqueness excluding current student
  const isAvailable = await checkRollNumberAvailable(
    studentData.stream,
    studentData.year,
    studentData.class,
    rollInt,
    studentId
  );

  if (!isAvailable) {
    throw new Error(
      `Roll No ${rollInt} is already taken in ${studentData.stream} - ${studentData.class}. Please choose a unique roll number.`
    );
  }

  const updatePayload = {
    name: studentData.name.trim(),
    stream: studentData.stream,
    year: studentData.year,
    class: studentData.class,
    roll_number: rollInt,
    parent_phone: studentData.parent_phone?.trim() || null,
    shift: studentData.shift || 'Morning Shift',
    status: studentData.status || 'Active',
    parent_name: studentData.parent_name?.trim() || null,
    email: studentData.email?.trim() || null,
    notes: studentData.notes?.trim() || null,
    updated_at: new Date().toISOString()
  };

  try {
    const { data, error } = await supabase
      .from('students')
      .update(updatePayload)
      .eq('id', studentId)
      .select()
      .single();

    if (error) {
      if (error.message && (error.message.includes('column') || error.code === 'PGRST204')) {
        const corePayload = {
          name: updatePayload.name,
          stream: updatePayload.stream,
          year: updatePayload.year,
          class: updatePayload.class,
          roll_number: updatePayload.roll_number,
          parent_phone: updatePayload.parent_phone
        };
        const { data: retryData, error: retryError } = await supabase
          .from('students')
          .update(corePayload)
          .eq('id', studentId)
          .select()
          .single();

        if (retryError) throw retryError;
        return retryData;
      }
      throw error;
    }
    return data;
  } catch (err) {
    throw err;
  }
}

// ─── Shift Student (SHIFT) ───
// Moves a student to a new Stream / Year / Class / Shift while preserving
// all their associated academic marks, attendance records, and personal profile data!
export async function shiftStudent(studentId, { targetStream, targetYear, targetClass, targetShift, targetRollNumber = null }) {
  const canonicalTargetClass = normalizeClassName(targetClass) || targetClass;
  const classId = await getClassId(targetStream, targetYear, canonicalTargetClass);
  let finalRollNumber = targetRollNumber ? parseInt(targetRollNumber, 10) : null;

  // If no roll number specified or invalid, or if roll number is already occupied in target batch:
  if (!finalRollNumber || isNaN(finalRollNumber) || finalRollNumber <= 0) {
    finalRollNumber = await getNextAvailableRollNumber(targetStream, targetYear, canonicalTargetClass);
  } else {
    const isAvail = await checkRollNumberAvailable(
      targetStream,
      targetYear,
      canonicalTargetClass,
      finalRollNumber,
      studentId
    );
    if (!isAvail) {
      // Auto-assign next free roll number
      finalRollNumber = await getNextAvailableRollNumber(targetStream, targetYear, canonicalTargetClass);
    }
  }

  const shiftPayload = {
    stream: targetStream,
    year: targetYear,
    class: canonicalTargetClass,
    ...(classId ? { class_id: classId } : {}),
    roll_number: finalRollNumber,
    updated_at: new Date().toISOString()
  };

  try {
    const { data, error } = await supabase
      .from('students')
      .update(shiftPayload)
      .eq('id', studentId)
      .select()
      .single();

    if (error) {
      if (error.message && (error.message.includes('column') || error.code === 'PGRST204')) {
        const coreShiftPayload = {
          stream: targetStream,
          year: targetYear,
          class: targetClass,
          roll_number: finalRollNumber
        };
        const { data: retryData, error: retryError } = await supabase
          .from('students')
          .update(coreShiftPayload)
          .eq('id', studentId)
          .select()
          .single();

        if (retryError) throw retryError;
        return retryData;
      }
      throw error;
    }
    if (data && data.academic_year_id) {
      await supabase.from('student_enrollments').upsert({
        student_id: data.id,
        academic_year_id: data.academic_year_id,
        stream: data.stream,
        year: data.year,
        class: data.class,
        ...(classId ? { class_id: classId } : {}),
        roll_number: data.roll_number,
        status: data.status || 'Active'
      }, { onConflict: 'student_id,academic_year_id' }).catch(() => {});
    }
    return data;
  } catch (err) {
    throw err;
  }
}

// ─── Batch Shift Students ───
export async function batchShiftStudents(studentIds, { targetStream, targetYear, targetClass, targetShift }) {
  if (!studentIds || studentIds.length === 0) return [];

  // Determine starting available roll number in destination
  let nextRoll = await getNextAvailableRollNumber(targetStream, targetYear, targetClass);
  const shiftedResults = [];

  for (const stuId of studentIds) {
    const res = await shiftStudent(stuId, {
      targetStream,
      targetYear,
      targetClass,
      targetShift,
      targetRollNumber: nextRoll
    });
    shiftedResults.push(res);
    nextRoll++;
  }

  return shiftedResults;
}

// ─── Permanent Student Deletion (DELETE) ───
// Permanently deletes student from the application and cleans up child records
export async function deleteStudentPermanently(studentId) {
  if (!studentId) return null;

  try {
    // Proactively clean up dependent rows to prevent foreign key blocks
    await Promise.allSettled([
      supabase.from('mark_entries').delete().eq('student_id', studentId),
      supabase.from('attendance_records').delete().eq('student_id', studentId),
      supabase.from('student_transport_assignments').delete().eq('student_id', studentId),
      supabase.from('transport_fees').delete().eq('student_id', studentId)
    ]);

    const { data, error } = await supabase
      .from('students')
      .delete()
      .eq('id', studentId)
      .select();

    if (error) throw error;
    return data;
  } catch (err) {
    console.error('Failed to permanently delete student:', err);
    throw err;
  }
}

// ─── Batch Permanent Student Deletion ───
export async function batchDeleteStudentsPermanently(studentIds) {
  if (!studentIds || studentIds.length === 0) return [];

  try {
    await Promise.allSettled([
      supabase.from('mark_entries').delete().in('student_id', studentIds),
      supabase.from('attendance_records').delete().in('student_id', studentIds),
      supabase.from('student_transport_assignments').delete().in('student_id', studentIds),
      supabase.from('transport_fees').delete().in('student_id', studentIds)
    ]);

    const { data, error } = await supabase
      .from('students')
      .delete()
      .in('id', studentIds)
      .select();

    if (error) throw error;
    return data;
  } catch (err) {
    console.error('Failed to batch permanently delete students:', err);
    throw err;
  }
}

// Backwards-compatible aliases
export const removeStudent = deleteStudentPermanently;
export const batchRemoveStudents = batchDeleteStudentsPermanently;

// ─── Admissions Helpers ───
export async function getAdmissions() {
  try {
    const { data, error } = await supabase
      .from('admissions')
      .select('*')
      .order('application_date', { ascending: false });

    if (error) {
      console.warn('Admissions table query:', error.message);
      return [];
    }
    return data || [];
  } catch (e) {
    return [];
  }
}

export async function updateAdmissionStatus(admissionId, status) {
  try {
    const { data, error } = await supabase
      .from('admissions')
      .update({ status })
      .eq('id', admissionId)
      .select();

    if (error) throw error;
    return data;
  } catch (e) {
    console.warn('Failed to update admission status:', e);
    return null;
  }
}
