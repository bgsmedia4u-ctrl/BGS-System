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
