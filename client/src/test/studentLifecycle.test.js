import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockDb = vi.hoisted(() => ({
  classes: [{ id: 'cls-ftb1', stream: 'Science', year: '1st Year', name: 'FTB - 1', display_name: 'FTB - 1', sort_order: 1 }],
  academicYears: [{ id: 'ay-2026', name: '2026-27', is_current: true }],
  studentsInBatch: [],
  registeredRow: {
    id: 'stu-uuid-1',
    name: 'Aarav Rao',
    stream: 'Science',
    year: '1st Year',
    class: 'Class A',
    roll_number: 5,
    academic_year_id: 'ay-2026',
    status: 'Active',
  },
  shiftedRow: {
    id: 'stu-uuid-1',
    name: 'Aarav Rao',
    stream: 'Science',
    year: '1st Year',
    class: 'FTB - 1',
    class_id: 'cls-ftb1',
    roll_number: 1,
    academic_year_id: 'ay-2026',
    status: 'Active',
  },
  markEntries: [],
  batchTests: [],
  attendanceRecords: [],
  deleteStudentResult: { data: [{ id: 'stu-uuid-1' }], error: null },
  operations: [],
}));

// Emulates @supabase/supabase-js PostgrestFilterBuilder (thenable WITHOUT .catch)
function makeThenableBuilder(resolveValue) {
  const builder = {
    then: (onFulfilled, onRejected) => Promise.resolve(resolveValue).then(onFulfilled, onRejected),
  };
  const chainMethods = ['select', 'eq', 'neq', 'in', 'not', 'order', 'limit'];
  for (const m of chainMethods) {
    builder[m] = () => builder;
  }
  builder.single = () => Promise.resolve(resolveValue);
  builder.maybeSingle = () => Promise.resolve(resolveValue);
  return builder;
}

vi.mock('../api/supabase', () => ({
  supabase: {
    from: (table) => ({
      select: () => {
        if (table === 'classes') return makeThenableBuilder({ data: mockDb.classes, error: null });
        if (table === 'academic_years') return makeThenableBuilder({ data: mockDb.academicYears, error: null });
        if (table === 'students') return makeThenableBuilder({ data: mockDb.studentsInBatch, error: null });
        if (table === 'tests') return makeThenableBuilder({ data: mockDb.batchTests, error: null });
        if (table === 'mark_entries') return makeThenableBuilder({ data: mockDb.markEntries, error: null });
        if (table === 'attendance_records') return makeThenableBuilder({ data: mockDb.attendanceRecords, error: null });
        return makeThenableBuilder({ data: [], error: null });
      },
      insert: (rows) => {
        mockDb.operations.push({ action: 'insert', table, rows });
        return makeThenableBuilder({ data: mockDb.registeredRow, error: null });
      },
      update: (payload) => {
        mockDb.operations.push({ action: 'update', table, payload });
        return makeThenableBuilder({ data: mockDb.shiftedRow, error: null });
      },
      upsert: (payload, opts) => {
        mockDb.operations.push({ action: 'upsert', table, payload, opts });
        return makeThenableBuilder({ data: payload, error: null });
      },
      delete: () => ({
        eq: (col, val) => {
          mockDb.operations.push({ action: 'delete', table, col, val });
          if (table === 'students') {
            return makeThenableBuilder(mockDb.deleteStudentResult);
          }
          return makeThenableBuilder({ data: [], error: null });
        },
        in: (col, vals) => {
          mockDb.operations.push({ action: 'deleteIn', table, col, vals });
          if (table === 'students') {
            return makeThenableBuilder(mockDb.deleteStudentResult);
          }
          return makeThenableBuilder({ data: [], error: null });
        },
      }),
    }),
  },
}));

import {
  registerStudent,
  shiftStudent,
  getStudentTestReport,
  getStudentAttendance,
  deleteStudentPermanently,
} from '../api/studentProfileService';

describe('Student individual progress, class shifting, and permanent admin deletion', () => {
  beforeEach(() => {
    mockDb.operations = [];
    mockDb.studentsInBatch = [];
    mockDb.batchTests = [];
    mockDb.markEntries = [];
    mockDb.attendanceRecords = [];
    mockDb.deleteStudentResult = { data: [{ id: 'stu-uuid-1' }], error: null };
  });

  it('registers and shifts a student preserving UUID and syncing student_enrollments without .catch errors', async () => {
    const created = await registerStudent({
      name: 'Aarav Rao',
      stream: 'Science',
      year: '1st Year',
      class: 'Class A',
      roll_number: 5,
    });
    expect(created.id).toBe('stu-uuid-1');

    const shifted = await shiftStudent('stu-uuid-1', {
      targetStream: 'Science',
      targetYear: '1st Year',
      targetClass: 'ftb01',
      targetRollNumber: 1,
      academicYearId: 'ay-2026',
    });
    expect(shifted.id).toBe('stu-uuid-1');
    expect(shifted.class).toBe('FTB - 1');
    expect(mockDb.operations.some((op) => op.action === 'upsert' && op.table === 'student_enrollments')).toBe(true);
  });

  it('preserves historical test marks and attendance records after shifting classes', async () => {
    mockDb.batchTests = []; // Destination class has not conducted new tests yet
    mockDb.markEntries = [
      {
        test_id: 'test-old-class',
        student_id: 'stu-uuid-1',
        is_absent: false,
        marks: { Physics: 88, Chemistry: 92 },
        tests: {
          id: 'test-old-class',
          name: 'Unit Test 1',
          created_at: '2026-08-01T00:00:00Z',
          academic_year_id: null,
          subjects: [{ name: 'Physics', maxMarks: 100 }, { name: 'Chemistry', maxMarks: 100 }],
        },
      },
    ];
    mockDb.attendanceRecords = [
      {
        id: 'att-rec-1',
        student_id: 'stu-uuid-1',
        status: 'Present',
        attendance_sessions: { date: '2026-08-02', academic_year_id: null },
      },
    ];

    const report = await getStudentTestReport('stu-uuid-1', 'Science', '1st Year', 'FTB - 1', 'ay-2026');
    expect(report.testsConducted).toBe(1);
    expect(report.testsAttended).toBe(1);
    expect(report.averageScore).toBe(90);
    expect(report.testReports[0].totalScore).toBe(180);

    const att = await getStudentAttendance('stu-uuid-1', 'ay-2026');
    expect(att).toHaveLength(1);
    expect(att[0].status).toBe('Present');
  });

  it('permanently deletes student + all child tables and throws if RLS blocks delete', async () => {
    const deleted = await deleteStudentPermanently('stu-uuid-1');
    expect(deleted).toEqual([{ id: 'stu-uuid-1' }]);

    const deletedTables = mockDb.operations.filter((op) => op.action === 'delete').map((op) => op.table);
    expect(deletedTables).toEqual(
      expect.arrayContaining([
        'mark_entries',
        'attendance_records',
        'student_enrollments',
        'student_documents',
        'student_transport_assignments',
        'transport_fees',
        'students',
      ])
    );

    mockDb.deleteStudentResult = { data: [], error: null };
    await expect(deleteStudentPermanently('stu-uuid-1')).rejects.toThrow(/admin permission required/i);
  });
});
