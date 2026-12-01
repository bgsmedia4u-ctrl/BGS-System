import { supabase } from './supabase';
import { normalizeClassName } from './classService';
import { getCurrentAcademicYearId } from './academicYearService';
import { calculateAttendanceStats, normalizeAttendanceStatus } from '../utils/attendanceUtils';

/**
 * Calculates analytics for a specific batch (stream, year, class, academicYearId)
 */
export async function getStudentAnalytics(stream, year, cls, academicYearId = null) {
  const canonicalClass = normalizeClassName(cls) || cls;
  const effectiveAyId = academicYearId === 'ALL' ? null : (academicYearId || (await getCurrentAcademicYearId()));

  // 1. Fetch students for this batch (check historical enrollments first if year-filtered)
  let students = [];
  if (effectiveAyId) {
    const { data: enrollments, error: enrErr } = await supabase
      .from('student_enrollments')
      .select('roll_number, students(id, name, roll_number, parent_phone)')
      .eq('academic_year_id', effectiveAyId)
      .eq('stream', stream)
      .eq('year', year)
      .eq('class', canonicalClass);

    if (!enrErr && enrollments && enrollments.length > 0) {
      students = enrollments
        .filter(e => e.students)
        .map(e => ({ ...e.students, roll_number: e.roll_number ?? e.students.roll_number }));
    }
  }

  if (students.length === 0) {
    let stdQuery = supabase
      .from('students')
      .select('id, name, roll_number, parent_phone')
      .eq('stream', stream)
      .eq('year', year)
      .eq('class', canonicalClass);
    if (effectiveAyId) {
      stdQuery = stdQuery.eq('academic_year_id', effectiveAyId);
    }
    const { data, error: stdErr } = await stdQuery;
    if (stdErr) throw stdErr;
    students = data || [];
  }

  if (students.length === 0) return { overallAttendance: 0, subjectData: [], studentsOfConcern: [] };

  const studentIds = students.map(s => s.id);

  // 2. Fetch attendance records (scoped by academic_year_id when selected)
  const { data: rawAttendance, error: attErr } = await supabase
    .from('attendance_records')
    .select('student_id, status, is_absent, attendance_sessions(academic_year_id)')
    .in('student_id', studentIds);

  if (attErr) throw attErr;
  const attendance = effectiveAyId
    ? (rawAttendance || []).filter(r => r.attendance_sessions?.academic_year_id === effectiveAyId)
    : (rawAttendance || []);

  // 3. Fetch test marks (scoped by academic_year_id when selected)
  const { data: rawMarks, error: marksErr } = await supabase
    .from('mark_entries')
    .select(`
      student_id, 
      marks, 
      is_absent,
      tests ( created_at, academic_year_id )
    `)
    .in('student_id', studentIds);

  if (marksErr) throw marksErr;
  const marks = effectiveAyId
    ? (rawMarks || []).filter(m => m.tests?.academic_year_id === effectiveAyId)
    : (rawMarks || []);

  // -- Aggregation --
  const studentMap = {};
  students.forEach(s => {
    studentMap[s.id] = {
      ...s,
      totalClasses: 0,
      absentClasses: 0,
      leaveClasses: 0,
      attendanceRecords: [],
      attendancePercent: null,
      tests: []
    };
  });

  // Attendance Aggregation (Leave excluded from denominator)
  attendance.forEach(record => {
    const s = studentMap[record.student_id];
    if (s) {
      s.attendanceRecords.push(record);
    }
  });

  // Calculate Attendance %
  let totalAttendanceSum = 0;
  let studentsCount = 0;

  Object.values(studentMap).forEach(s => {
    const stats = calculateAttendanceStats(s.attendanceRecords);
    s.totalClasses = stats.totalCounted;
    s.absentClasses = stats.absentCount;
    s.leaveClasses = stats.leaveCount;
    s.attendancePercent = stats.percentage;
    if (stats.hasData) {
      totalAttendanceSum += stats.percentage;
      studentsCount++;
    }
  });

  // Marks Aggregation
  const subjectAverages = {};
  
  marks.forEach(m => {
    const s = studentMap[m.student_id];
    if (s && !m.is_absent && m.marks) {
      s.tests.push({
        date: m.tests.created_at,
        marks: m.marks
      });

      Object.entries(m.marks).forEach(([subj, score]) => {
        const numScore = Number(score);
        if (!isNaN(numScore)) {
          if (!subjectAverages[subj]) subjectAverages[subj] = { total: 0, count: 0 };
          subjectAverages[subj].total += numScore;
          subjectAverages[subj].count++;
        }
      });
    }
  });

  const subjectData = Object.entries(subjectAverages).map(([subject, data]) => ({
    subject,
    average: Math.round(data.total / data.count)
  }));

  // Identify Students of Concern (< 75% attendance or declining marks)
  const studentsOfConcern = [];

  Object.values(studentMap).forEach(s => {
    let concernReasons = [];
    
    if (s.totalClasses > 0 && s.attendancePercent < 75) {
      concernReasons.push(`Low Attendance (${s.attendancePercent}%)`);
    }

    if (s.tests.length >= 2) {
      s.tests.sort((a, b) => new Date(a.date) - new Date(b.date));
      const lastTest = s.tests[s.tests.length - 1].marks;
      const prevTest = s.tests[s.tests.length - 2].marks;
      
      let decliningSubjects = [];
      Object.keys(lastTest).forEach(subj => {
        if (prevTest[subj] && Number(lastTest[subj]) < Number(prevTest[subj]) - 10) {
          decliningSubjects.push(subj);
        }
      });

      if (decliningSubjects.length > 0) {
        concernReasons.push(`Declining marks in ${decliningSubjects.join(', ')}`);
      }
    }

    if (concernReasons.length > 0) {
      studentsOfConcern.push({
        ...s,
        reasons: concernReasons
      });
    }
  });

  return {
    overallAttendance: studentsCount > 0 ? Math.round(totalAttendanceSum / studentsCount) : null,
    subjectData,
    studentsOfConcern
  };
}

/**
 * Fetches stream-wise toppers ranked by overall test performance
 */
export async function getStreamToppers(stream, academicYearId = null) {
  const effectiveAyId = academicYearId === 'ALL' ? null : (academicYearId || (await getCurrentAcademicYearId()));
  const { data: students, error: stdErr } = await supabase
    .from('students')
    .select('id, name, roll_number, stream, year, class')
    .eq('stream', stream);

  if (stdErr) throw stdErr;
  if (!students || students.length === 0) return [];

  const studentIds = students.map(s => s.id);

  const { data: rawMarks, error: marksErr } = await supabase
    .from('mark_entries')
    .select('student_id, marks, is_absent, tests(academic_year_id)')
    .in('student_id', studentIds);

  if (marksErr) throw marksErr;
  const marks = effectiveAyId
    ? (rawMarks || []).filter(m => m.tests?.academic_year_id === effectiveAyId)
    : (rawMarks || []);

  const scoreMap = {};
  students.forEach(s => {
    scoreMap[s.id] = { ...s, totalScore: 0, subjectCount: 0 };
  });

  (marks || []).forEach(m => {
    const s = scoreMap[m.student_id];
    if (s && !m.is_absent && m.marks) {
      Object.values(m.marks).forEach(score => {
        const num = Number(score);
        if (!isNaN(num)) {
          s.totalScore += num;
          s.subjectCount++;
        }
      });
    }
  });

  const toppers = Object.values(scoreMap)
    .filter(s => s.subjectCount > 0)
    .map(s => ({
      ...s,
      averageScore: Math.round((s.totalScore / s.subjectCount) * 10) / 10
    }))
    .sort((a, b) => b.averageScore - a.averageScore)
    .slice(0, 10);

  return toppers.map((t, idx) => ({ ...t, rank: idx + 1 }));
}

/**
 * Fetches irregular students across the entire institution (< 75% attendance)
 */
export async function getIrregularStudents(threshold = 75, academicYearId = null) {
  const effectiveAyId = academicYearId === 'ALL' ? null : (academicYearId || (await getCurrentAcademicYearId()));
  const { data: students, error: stdErr } = await supabase
    .from('students')
    .select('id, name, roll_number, stream, year, class, parent_phone');

  if (stdErr) throw stdErr;
  if (!students || students.length === 0) return [];

  const studentIds = students.map(s => s.id);

  const { data: rawAttendance, error: attErr } = await supabase
    .from('attendance_records')
    .select('student_id, status, is_absent, attendance_sessions(academic_year_id)')
    .in('student_id', studentIds);

  if (attErr) throw attErr;
  const attendance = effectiveAyId
    ? (rawAttendance || []).filter(rec => rec.attendance_sessions?.academic_year_id === effectiveAyId)
    : (rawAttendance || []);

  const attMap = {};
  students.forEach(s => {
    attMap[s.id] = { ...s, totalClasses: 0, absentClasses: 0, leaveClasses: 0, records: [], attendancePercent: null };
  });

  (attendance || []).forEach(rec => {
    const s = attMap[rec.student_id];
    if (s) s.records.push(rec);
  });

  return Object.values(attMap)
    .map(s => {
      const stats = calculateAttendanceStats(s.records);
      return {
        ...s,
        totalClasses: stats.totalCounted,
        absentClasses: stats.absentCount,
        leaveClasses: stats.leaveCount,
        attendancePercent: stats.percentage
      };
    })
    .filter(s => s.totalClasses > 0 && s.attendancePercent !== null && s.attendancePercent < threshold)
    .sort((a, b) => a.attendancePercent - b.attendancePercent);
}
