import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { formatDateISO } from '../utils/week';

const mockState = vi.hoisted(() => ({
  teachers: [],
  reports: [],
  attendanceSessions: [],
}));

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'admin-1', email: 'admin@bgs.edu' },
    profile: { id: 'admin-1', name: 'Principal Admin', email: 'admin@bgs.edu', role: 'admin', status: 'approved' },
    isAdmin: true,
    isOffice: false,
    logout: vi.fn(),
  }),
}));

vi.mock('../data/profileService', () => ({
  getAllTeachers: () => Promise.resolve(mockState.teachers),
  getTeachersWithReports: () => Promise.resolve([]),
}));

vi.mock('../data/notifications', () => ({
  triggerAbsentStudentSms: vi.fn(),
  notifyMeetingAttendees: vi.fn(),
}));

vi.mock('../api/supabase', () => ({
  supabase: {
    from: (table) => {
      if (table === 'weekly_reports') {
        return {
          select: () => ({
            gte: () => ({
              lte: () => Promise.resolve({ data: mockState.reports, error: null }),
            }),
            eq: () => Promise.resolve({ data: mockState.reports, error: null }),
            order: () => Promise.resolve({ data: mockState.reports, error: null }),
          }),
        };
      }
      if (table === 'attendance_sessions') {
        return {
          select: () => ({
            order: () => ({
              limit: () => Promise.resolve({ data: mockState.attendanceSessions, error: null }),
            }),
          }),
        };
      }
      return {
        select: () => ({
          order: () => ({
            limit: () => Promise.resolve({ data: [], error: null }),
            then: (resolve) => resolve({ data: [], error: null }),
          }),
          eq: () => Promise.resolve({ data: [], error: null }),
        }),
      };
    },
  },
}));

import AdminPortalPage from '../pages/AdminPortalPage';

describe('AdminPortalPage weekly monitor aggregation', () => {
  beforeEach(() => {
    mockState.teachers = [
      { id: 't-1', name: 'Shariff Sir', email: 'shariff@gmail.com', role: 'teacher', status: 'approved' },
      { id: 't-2', name: 'Asha Madam', email: 'asha@bgs.edu', role: 'teacher', status: 'approved' },
    ];
    mockState.reports = [
      {
        id: 'rep-sat',
        user_id: 't-1',
        report_date: '2026-12-05',
        subject: 'Physics',
        status: 'submitted',
        topics_covered: JSON.stringify([{ class_name: 'FTB - 1', topics: 'Optics' }]),
      },
    ];
    mockState.attendanceSessions = [
      {
        id: 'ses-today',
        date: formatDateISO(new Date()),
        stream: 'Science',
        year: '1st PU',
        class: 'FTB - 1',
        attendance_records: [
          {
            id: 'rec-abs',
            student_id: 'stu-abs-1',
            status: 'Absent',
            remarks: 'High fever',
            students: { id: 'stu-abs-1', name: 'Kavya Sharma', roll_number: '14', parent_phone: '9876500001' },
          },
          {
            id: 'rec-leave',
            student_id: 'stu-leave-1',
            status: 'Leave',
            remarks: 'Sports event',
            students: { id: 'stu-leave-1', name: 'Nikhil Rao', roll_number: '21', parent_phone: '9876500002' },
          },
          {
            id: 'rec-pres',
            student_id: 'stu-pres-1',
            status: 'Present',
            students: { id: 'stu-pres-1', name: 'Present Student', roll_number: '1' },
          },
        ],
      },
    ];
  });

  it('marks a teacher who submitted on Saturday as Submitted on the Weekly Monitor tab', async () => {
    const view = render(
      <MemoryRouter>
        <AdminPortalPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(view.container.textContent).toContain('Shariff Sir');
      expect(view.container.textContent).toContain('Submitted');
      expect(view.container.textContent).toContain('Optics');
      expect(view.container.textContent).toContain('Not Started');
    });
  });

  it('displays the student absentees list under the Attendance & Absentees tab', async () => {
    const view = render(
      <MemoryRouter>
        <AdminPortalPage />
      </MemoryRouter>
    );

    const attTabBtn = view.getByRole('button', { name: /Attendance & Absentees/i });
    fireEvent.click(attTabBtn);

    await waitFor(() => {
      expect(view.container.textContent).toContain('Absentees List (1)');
      expect(view.container.textContent).toContain('Kavya Sharma');
      expect(view.container.textContent).toContain('High fever');
      expect(view.container.textContent).toContain('9876500001');
      expect(view.container.textContent).not.toContain('Present Student');
    });

    const studentLink = view.getByRole('link', { name: 'Kavya Sharma' });
    expect(studentLink.getAttribute('href')).toBe('/student/stu-abs-1');

    const statusSelect = view.getByLabelText('Filter absentee status');
    fireEvent.change(statusSelect, { target: { value: 'Absent_Leave' } });

    await waitFor(() => {
      expect(view.container.textContent).toContain('Absentees List (2)');
      expect(view.container.textContent).toContain('Nikhil Rao');
      expect(view.container.textContent).toContain('Sports event');
    });
  });
});
