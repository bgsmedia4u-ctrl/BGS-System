import { describe, it, expect } from 'vitest';
import {
  ATTENDANCE_STATUSES,
  normalizeAttendanceStatus,
  getNextAttendanceStatus,
  calculateAttendanceStats,
  extractAbsenteesFromSessions
} from '../utils/attendanceUtils';
import { normalizeClassName, groupClassOptions } from '../api/classService';
import {
  isSaturdayDate,
  aggregateDailyReportsToWeekly,
  groupReportsByTeacherAndWeek
} from '../utils/reportAggregation';

describe('attendanceUtils', () => {
  it('supports only Present, Absent, Leave statuses', () => {
    expect(ATTENDANCE_STATUSES).toEqual(['Present', 'Absent', 'Leave']);
    expect(normalizeAttendanceStatus('Late')).toBe('Present');
    expect(normalizeAttendanceStatus({ status: 'Leave', is_absent: false })).toBe('Leave');
    expect(normalizeAttendanceStatus({ is_absent: true })).toBe('Absent');
    expect(normalizeAttendanceStatus({ is_absent: false })).toBe('Present');
  });

  it('cycles Present -> Absent -> Leave -> Present on tile tap', () => {
    expect(getNextAttendanceStatus('Present')).toBe('Absent');
    expect(getNextAttendanceStatus('Absent')).toBe('Leave');
    expect(getNextAttendanceStatus('Leave')).toBe('Present');
  });

  it('computes percentage as Present / (Present + Absent), excluding Leave, with No data fallback', () => {
    const emptyStats = calculateAttendanceStats([]);
    expect(emptyStats.hasData).toBe(false);
    expect(emptyStats.percentage).toBeNull();
    expect(emptyStats.displayPercentage).toBe('No data');

    const leaveOnly = calculateAttendanceStats([{ status: 'Leave' }, { status: 'Leave' }]);
    expect(leaveOnly.hasData).toBe(false);
    expect(leaveOnly.leaveCount).toBe(2);
    expect(leaveOnly.percentage).toBeNull();
    expect(leaveOnly.displayPercentage).toBe('No data');

    const mixed = calculateAttendanceStats([
      { status: 'Present' },
      { status: 'Present' },
      { status: 'Present' },
      { status: 'Absent' },
      { status: 'Leave' },
      { status: 'Leave' }
    ]);
    expect(mixed.presentCount).toBe(3);
    expect(mixed.absentCount).toBe(1);
    expect(mixed.leaveCount).toBe(2);
    expect(mixed.totalCounted).toBe(4);
    expect(mixed.percentage).toBe(75);
    expect(mixed.displayPercentage).toBe('75%');
  });

  it('extractAbsenteesFromSessions extracts absent/leave students with filters and natural roll sort', () => {
    const sessions = [
      {
        id: 'ses-1',
        date: '2026-12-03',
        stream: 'Science',
        year: '1st PU',
        class: 'FTB - 1',
        attendance_records: [
          {
            id: 'rec-1',
            student_id: 'stu-10',
            status: 'Absent',
            remarks: 'Fever',
            students: { id: 'stu-10', name: 'Zoya Khan', roll_number: '10', parent_phone: '9876543210' },
          },
          {
            id: 'rec-2',
            student_id: 'stu-2',
            is_absent: true,
            students: { id: 'stu-2', name: 'Aarav Patel', roll_number: '2', parent_phone: '9123456789' },
          },
          {
            id: 'rec-3',
            student_id: 'stu-3',
            status: 'Leave',
            remarks: 'Family function',
            students: { id: 'stu-3', name: 'Meera Nair', roll_number: '3', parent_phone: '9988776655' },
          },
          {
            id: 'rec-4',
            student_id: 'stu-4',
            status: 'Present',
            students: { id: 'stu-4', name: 'Rohan Das', roll_number: '4' },
          },
        ],
      },
    ];

    const absentOnly = extractAbsenteesFromSessions(sessions, { date: '2026-12-03', statusFilter: 'Absent' });
    expect(absentOnly.map(r => r.rollNumber)).toEqual(['2', '10']);
    expect(absentOnly[0].studentName).toBe('Aarav Patel');

    const absentAndLeave = extractAbsenteesFromSessions(sessions, { date: '2026-12-03', statusFilter: 'Absent_Leave' });
    expect(absentAndLeave.map(r => r.studentName)).toEqual(['Aarav Patel', 'Meera Nair', 'Zoya Khan']);

    const searched = extractAbsenteesFromSessions(sessions, { date: '2026-12-03', statusFilter: 'Absent_Leave', search: 'meera' });
    expect(searched).toHaveLength(1);
    expect(searched[0].status).toBe('Leave');
  });
});

describe('classService normalization & grouping', () => {
  it('maps legacy/variant strings into canonical class names', () => {
    expect(normalizeClassName('ftb01')).toBe('FTB - 1');
    expect(normalizeClassName('1st FTB - 2')).toBe('FTB - 2');
    expect(normalizeClassName('2nd Year FTB-03')).toBe('FTB - 3');
    expect(normalizeClassName('cs')).toBe('CS');
    expect(normalizeClassName('Computer Science')).toBe('CS');
    expect(normalizeClassName('sec a')).toBe('Class A');
    expect(normalizeClassName('Section B')).toBe('Class B');
    expect(normalizeClassName('Inspire')).toBe('Inspire');
    expect(normalizeClassName('UnknownXYZ')).toBeNull();
  });

  it('groups sections separately from programs', () => {
    const grouped = groupClassOptions(['FTB - 1', 'Class A', 'CS', 'Class B', 'Inspire']);
    expect(grouped.sections).toEqual(['Class A', 'Class B']);
    expect(grouped.programs).toEqual(['FTB - 1', 'CS', 'Inspire']);
  });
});

describe('reportAggregation (daily = weekly)', () => {
  it('detects Saturdays accurately', () => {
    expect(isSaturdayDate('2026-12-05')).toBe(true);
    expect(isSaturdayDate('2026-12-04')).toBe(false);
  });

  it('aggregates Mon-Sat daily reports into a single weekly teacher summary', () => {
    const rows = [
      {
        user_id: 't1',
        report_date: '2026-11-30',
        subject: 'Physics',
        status: 'submitted',
        topics_covered: JSON.stringify([{ class_name: 'FTB - 1', topics: 'Laws of Motion' }]),
        is_on_schedule: true,
        challenges: 'None',
        skip_cet: false,
        cet_book: 'MTG',
        cet_questions: [{ class_name: 'FTB - 1', count: '25' }],
        cet_tests: [{ class_name: 'FTB - 1', count: '1' }],
        cet_doubt: [{ class_name: 'FTB - 1', count: '1' }],
        skip_neet: true,
        skip_jee: true,
        profiles: { name: 'Asha Teacher', email: 'asha@bgs.edu' }
      },
      {
        user_id: 't1',
        report_date: '2026-12-05',
        subject: 'Physics',
        status: 'submitted',
        topics_covered: JSON.stringify([{ class_name: 'FTB - 1', topics: 'Friction Revision' }]),
        is_on_schedule: true,
        challenges: 'Need lab kits',
        skip_cet: false,
        cet_book: 'NCERT',
        cet_questions: [{ class_name: 'FTB - 1', count: '15' }],
        cet_tests: [{ class_name: 'FTB - 1', count: '1' }],
        cet_doubt: [],
        skip_neet: true,
        skip_jee: true,
        profiles: { name: 'Asha Teacher', email: 'asha@bgs.edu' }
      }
    ];

    const grouped = groupReportsByTeacherAndWeek(rows);
    expect(grouped).toHaveLength(1);
    const weekly = grouped[0];
    expect(weekly.dailyCount).toBe(2);
    expect(weekly.submittedDailyCount).toBe(2);
    expect(weekly.saturdaySubmitted).toBe(true);
    expect(weekly.cet_book).toBe('MTG, NCERT');
    expect(weekly.cet_questions).toEqual([{ class_name: 'FTB - 1', count: '40' }]);
    expect(weekly.cet_tests).toEqual([{ class_name: 'FTB - 1', count: '2' }]);
    expect(weekly.skip_neet).toBe(true);
  });
});
