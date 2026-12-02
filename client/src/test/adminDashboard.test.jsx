import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const mockState = vi.hoisted(() => ({
  teachers: [],
  reports: [],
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
});
