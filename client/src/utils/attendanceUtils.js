export const ATTENDANCE_STATUSES = ['Present', 'Absent', 'Leave'];

/**
 * Normalize an attendance record or status string to 'Present' | 'Absent' | 'Leave'.
 * Maps any legacy 'Late' status to 'Present' and falls back to boolean is_absent.
 */
export function normalizeAttendanceStatus(recordOrStatus) {
  if (!recordOrStatus) return 'Present';
  if (typeof recordOrStatus === 'string') {
    if (recordOrStatus === 'Absent' || recordOrStatus === 'Leave') return recordOrStatus;
    return 'Present';
  }
  const { status, is_absent } = recordOrStatus;
  if (status === 'Present' || status === 'Absent' || status === 'Leave') {
    return status;
  }
  if (status === 'Late') return 'Present';
  return is_absent ? 'Absent' : 'Present';
}

/**
 * Tile tap cycle:
 * default Present -> tap 1: Absent -> tap 2: Leave -> tap 3: Present
 */
export function getNextAttendanceStatus(currentStatus) {
  const normalized = normalizeAttendanceStatus(currentStatus);
  if (normalized === 'Present') return 'Absent';
  if (normalized === 'Absent') return 'Leave';
  return 'Present';
}

/**
 * Computes attendance statistics for student attendance records.
 * Leave is excluded from the denominator:
 *   percentage = Present / (Present + Absent)
 * When Present + Absent === 0, returns percentage: null and displayPercentage: 'No data'.
 */
export function calculateAttendanceStats(records) {
  const list = Array.isArray(records) ? records : [];
  let presentCount = 0;
  let absentCount = 0;
  let leaveCount = 0;

  for (const record of list) {
    const status = normalizeAttendanceStatus(record);
    if (status === 'Absent') absentCount++;
    else if (status === 'Leave') leaveCount++;
    else presentCount++;
  }

  const totalCounted = presentCount + absentCount;
  const hasData = totalCounted > 0;
  const percentage = hasData ? Math.round((presentCount / totalCounted) * 100) : null;
  const displayPercentage = hasData ? `${percentage}%` : 'No data';

  return {
    presentCount,
    absentCount,
    leaveCount,
    totalCounted,
    totalSessions: list.length,
    attendedDays: presentCount,
    absentDays: absentCount,
    leaveDays: leaveCount,
    totalDays: totalCounted,
    percentage,
    displayPercentage,
    hasData
  };
}

/**
 * Flatten attendance sessions (with nested attendance_records + optional student join)
 * into a sorted, filterable list of absent / leave student entries.
 */
export function extractAbsenteesFromSessions(
  sessions = [],
  { date = '', stream = '', cls = '', statusFilter = 'Absent', search = '' } = {}
) {
  if (!Array.isArray(sessions) || sessions.length === 0) return [];

  const q = String(search || '').trim().toLowerCase();
  const allowedStatuses =
    statusFilter === 'Leave'
      ? new Set(['Leave'])
      : statusFilter === 'Absent_Leave'
      ? new Set(['Absent', 'Leave'])
      : new Set(['Absent']);

  const entries = [];
  for (const ses of sessions) {
    if (!ses) continue;
    if (date && ses.date !== date) continue;
    if (stream && ses.stream !== stream) continue;
    if (cls && ses.class !== cls) continue;

    const records = Array.isArray(ses.attendance_records) ? ses.attendance_records : [];
    for (const rec of records) {
      if (!rec) continue;
      const status = normalizeAttendanceStatus(rec);
      if (!allowedStatuses.has(status)) continue;

      const student = rec.students || rec.student || {};
      const studentId = rec.student_id || student.id || '';
      const studentName = student.name || rec.student_name || 'Unknown Student';
      const rollNumber = student.roll_number || rec.roll_number || '—';
      const parentPhone = student.parent_phone || rec.parent_phone || '';
      const remarks = rec.remarks || '';

      if (q) {
        const haystack = `${studentName} ${rollNumber} ${ses.class || ''} ${ses.stream || ''} ${parentPhone} ${remarks}`.toLowerCase();
        if (!haystack.includes(q)) continue;
      }

      entries.push({
        id: rec.id || `${ses.id}-${studentId}`,
        sessionId: ses.id,
        studentId,
        studentName,
        rollNumber,
        parentPhone,
        stream: ses.stream || '',
        year: ses.year || '',
        className: ses.class || '',
        date: ses.date || '',
        status,
        remarks,
        source: rec.source || 'manual',
      });
    }
  }

  entries.sort((a, b) => {
    const dateCmp = String(b.date).localeCompare(String(a.date));
    if (dateCmp !== 0) return dateCmp;
    const batchA = `${a.stream} ${a.year} ${a.className}`;
    const batchB = `${b.stream} ${b.year} ${b.className}`;
    const batchCmp = batchA.localeCompare(batchB);
    if (batchCmp !== 0) return batchCmp;
    return String(a.rollNumber).localeCompare(String(b.rollNumber), undefined, { numeric: true });
  });

  return entries;
}
