import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { formatRoleLabel } from '../utils/roleUtils';
import { Modal, ConfirmDialog } from '../components/Modal';

const { authState, mockAnnouncements, mockStudents } = vi.hoisted(() => ({
  authState: {
    user: { id: 'teacher-1', email: 'teacher@bgs.edu', user_metadata: { full_name: 'Dr. Kavitha' } },
    profile: { id: 'teacher-1', name: 'Dr. Kavitha', email: 'teacher@bgs.edu', role: 'teacher', status: 'approved' },
    loading: false,
    isAdmin: false,
    isOffice: false,
    logout: vi.fn(),
    updatePhone: vi.fn(),
    loginWithGoogle: vi.fn(),
  },
  mockAnnouncements: [
    { id: 'ann-1', title: 'Staff Briefing', message: 'Saturday meeting at 3 PM', created_at: '2026-11-20T09:00:00Z' },
    { id: 'ann-2', title: 'Exam Schedule', message: 'Midterm schedule released', created_at: '2026-11-21T09:00:00Z' },
  ],
  mockStudents: [
    { id: 'stu-1', name: 'Aarav Sharma', roll_number: 1, stream: 'Science', year: '1st Year', class: 'FTB - 1', status: 'Active' },
    { id: 'stu-2', name: 'Bhavana Rao', roll_number: 2, stream: 'Science', year: '1st Year', class: 'FTB - 1', status: 'Active' },
    { id: 'stu-3', name: 'Chetan Gowda', roll_number: 3, stream: 'Commerce', year: '2nd Year', class: 'Class A', status: 'Alumni' },
  ],
}));

function makeSupabaseMock() {
  return {
    from: (table) => {
      const chain = new Proxy(() => {}, {
        get(_t, prop) {
          if (prop === 'then') {
            const payload =
              table === 'announcements'
                ? { data: mockAnnouncements, error: null }
                : table === 'students'
                  ? { data: mockStudents, error: null }
                  : { data: [], error: null };
            return (resolve) => resolve(payload);
          }
          if (prop === 'maybeSingle' || prop === 'single') {
            return () => Promise.resolve({ data: null, error: null });
          }
          return () => chain;
        },
      });
      return chain;
    },
    rpc: () => Promise.resolve({ data: null, error: null }),
    functions: { invoke: () => Promise.resolve({ data: {}, error: null }) },
    auth: {
      getSession: () => Promise.resolve({ data: { session: null }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: vi.fn() } } }),
    },
  };
}

vi.mock('../api/supabase', () => ({ supabase: makeSupabaseMock() }));
vi.mock('../context/AuthContext', () => ({
  AuthProvider: ({ children }) => <>{children}</>,
  useAuth: () => authState,
}));
vi.mock('../api/marksService', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    getStudentsByBatch: vi.fn(() => Promise.resolve(mockStudents.slice(0, 2))),
  };
});
vi.mock('../api/attendanceService', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    getAttendanceSession: vi.fn(() => Promise.resolve(null)),
    getAttendanceRecords: vi.fn(() => Promise.resolve([])),
    saveAttendance: vi.fn(() => Promise.resolve({ ok: true })),
  };
});
vi.mock('../api/studentProfileService', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    getAllStudents: vi.fn(() => Promise.resolve(mockStudents)),
    getAdmissions: vi.fn(() => Promise.resolve([])),
  };
});

import Layout from '../components/Layout';
import AttendancePage from '../pages/AttendancePage';
import StudentManagementPage from '../pages/StudentManagementPage';

describe('roleUtils', () => {
  it('maps standard roles and capitalizes unknown roles', () => {
    expect(formatRoleLabel('admin')).toBe('Administrator');
    expect(formatRoleLabel('office')).toBe('Office Staff');
    expect(formatRoleLabel('principal')).toBe('Principal');
    expect(formatRoleLabel('teacher')).toBe('Teacher');
    expect(formatRoleLabel('coordinator')).toBe('Coordinator');
    expect(formatRoleLabel('')).toBe('Staff');
  });
});

describe('Modal & ConfirmDialog accessibility', () => {
  function ModalHarness({ initialOpen = false }) {
    const [open, setOpen] = useState(initialOpen);
    return (
      <div>
        <button type="button" onClick={() => setOpen(true)}>
          Open Dialog
        </button>
        <Modal isOpen={open} onClose={() => setOpen(false)} title="Test Modal">
          <input aria-label="First field" />
          <button type="button" onClick={() => setOpen(false)}>
            Done
          </button>
        </Modal>
      </div>
    );
  }

  it('locks body scroll, traps Tab/Shift+Tab focus, closes on Escape, and restores opener focus', async () => {
    render(<ModalHarness />);
    const trigger = screen.getByRole('button', { name: 'Open Dialog' });
    trigger.focus();
    fireEvent.click(trigger);

    const dialog = await screen.findByRole('dialog', { name: 'Test Modal' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(document.body.style.overflow).toBe('hidden');

    const closeBtn = screen.getByRole('button', { name: 'Close dialog' });
    const doneBtn = screen.getByRole('button', { name: 'Done' });
    doneBtn.focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(document.activeElement).toBe(closeBtn);

    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(doneBtn);

    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(document.body.style.overflow).toBe('');
    expect(document.activeElement).toBe(trigger);
  });

  it('renders ConfirmDialog destructive action and calls onConfirm', () => {
    const onConfirm = vi.fn();
    const onClose = vi.fn();
    render(
      <ConfirmDialog
        isOpen={true}
        onClose={onClose}
        onConfirm={onConfirm}
        title="Delete Student?"
        message="This cannot be undone."
        confirmLabel="Remove assignment"
        variant="danger"
      />
    );
    const confirmBtn = screen.getByRole('button', { name: 'Remove assignment' });
    fireEvent.click(confirmBtn);
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });
});

describe('Layout notification persistence and keyboard dismiss', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('persists "Mark all read" across remounts and closes dropdown on Escape returning focus to bell', async () => {
    const firstRender = render(
      <MemoryRouter initialEntries={['/dashboard']}>
        <Layout>
          <div>Body</div>
        </Layout>
      </MemoryRouter>
    );

    const bell = await screen.findByRole('button', { name: /Notifications \(2 unread\)/i });
    bell.focus();
    fireEvent.click(bell);

    const markRead = await screen.findByRole('button', { name: 'Mark all read' });
    fireEvent.click(markRead);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Notifications' })).toBeInTheDocument();
    });

    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByRole('region', { name: 'Institutional Notifications' })).not.toBeInTheDocument();
    });
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Notifications' }));

    firstRender.unmount();

    render(
      <MemoryRouter initialEntries={['/dashboard']}>
        <Layout>
          <div>Body</div>
        </Layout>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Notifications' })).toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: /Notifications \(\d+ unread\)/i })).not.toBeInTheDocument();
  });
});

describe('AttendancePage semantic tile cycling', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('cycles Present -> Absent -> Leave -> Present via button activation with live aria-label', async () => {
    render(
      <MemoryRouter initialEntries={['/attendance?stream=Science&year=1st%20Year&class=FTB%20-%201&date=2026-12-01']}>
        <AttendancePage />
      </MemoryRouter>
    );

    const tile = await screen.findByRole('button', { name: /Aarav Sharma, Roll 1, Present\. Press to mark Absent/i });
    expect(tile.tagName).toBe('BUTTON');

    fireEvent.click(tile);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Aarav Sharma, Roll 1, Absent\. Press to mark Leave/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Aarav Sharma, Roll 1, Absent\. Press to mark Leave/i }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Aarav Sharma, Roll 1, Leave\. Press to mark Present/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Aarav Sharma, Roll 1, Leave\. Press to mark Present/i }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Aarav Sharma, Roll 1, Present\. Press to mark Absent/i })).toBeInTheDocument();
    });
  });
});

describe('StudentManagementPage status filter & counts', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('filters roster by Status (Active / Alumni) and updates visible student count', async () => {
    render(
      <MemoryRouter initialEntries={['/students']}>
        <StudentManagementPage />
      </MemoryRouter>
    );

    await screen.findByText('Aarav Sharma');
    expect(screen.getByText('Chetan Gowda')).toBeInTheDocument();

    const statusSelect = screen.getByLabelText('Filter by Status');
    fireEvent.change(statusSelect, { target: { value: 'Alumni' } });

    await waitFor(() => {
      expect(screen.queryByText('Aarav Sharma')).not.toBeInTheDocument();
      expect(screen.getByText('Chetan Gowda')).toBeInTheDocument();
    });
    expect(screen.getByText(/Showing/i).textContent).toContain('1 of 3 students');

    fireEvent.change(statusSelect, { target: { value: 'Active' } });
    await waitFor(() => {
      expect(screen.getByText('Aarav Sharma')).toBeInTheDocument();
      expect(screen.queryByText('Chetan Gowda')).not.toBeInTheDocument();
    });
    expect(screen.getByText(/Showing/i).textContent).toContain('2 of 3 students');
  });
});

describe('Responsive breakpoints & design system CSS audit', () => {
  it('enforces zero !important in layout.css, mobile breakpoints, and a11y rules in index.css', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const layoutCss = fs.readFileSync(path.resolve(__dirname, '../layout.css'), 'utf8');
    const indexCss = fs.readFileSync(path.resolve(__dirname, '../index.css'), 'utf8');
    const layoutRulesOnly = layoutCss.replace(/\/\*[\s\S]*?\*\//g, '');

    expect(layoutRulesOnly).not.toMatch(/!important/);
    expect(layoutCss).toContain('@media (max-width: 1024px)');
    expect(indexCss).toContain('@media (max-width: 640px)');
    expect(indexCss).toContain('@media (max-width: 480px)');
    expect(layoutCss).toContain('min-height: 44px');
    expect(layoutCss).toContain('max-width: 400px');

    expect(indexCss).toContain('.skip-link');
    expect(indexCss).toContain(':focus-visible');
    expect(indexCss).toContain('@media (prefers-reduced-motion: reduce)');
    expect(indexCss).toContain('@media print');
    expect(indexCss).toContain('--maroon-900');
  });
});
