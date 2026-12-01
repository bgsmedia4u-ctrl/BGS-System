import React, { Suspense, lazy } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { MotionConfig } from 'framer-motion';
import { Toaster } from 'react-hot-toast';
import { AuthProvider } from './context/AuthContext';
import { ProtectedRoute, AdminRoute, OfficeRoute } from './components/ProtectedRoute';
import PwaUpdatePrompt from './components/PwaUpdatePrompt';

// Route-level code splitting for faster initial bundle load
const LoginPage = lazy(() => import('./pages/LoginPage'));
const AdminLoginPage = lazy(() => import('./pages/AdminLoginPage'));
const RegisterPage = lazy(() => import('./pages/RegisterPage'));
const DashboardPage = lazy(() => import('./pages/DashboardPage'));
const ReportFormPage = lazy(() => import('./pages/ReportFormPage'));
const AdminExportPage = lazy(() => import('./pages/AdminExportPage'));
const AdminPortalPage = lazy(() => import('./pages/AdminPortalPage'));
const AttendancePage = lazy(() => import('./pages/AttendancePage'));
const MarksPage = lazy(() => import('./pages/MarksPage'));
const TeacherMeetingsPage = lazy(() => import('./pages/TeacherMeetingsPage'));
const AnalyticsDashboardPage = lazy(() => import('./pages/AnalyticsDashboardPage'));
const LeaveManagementPage = lazy(() => import('./pages/LeaveManagementPage'));
const SyllabusTrackerPage = lazy(() => import('./pages/SyllabusTrackerPage'));
const TimetablePage = lazy(() => import('./pages/TimetablePage'));
const TasksPage = lazy(() => import('./pages/TasksPage'));
const StudentManagementPage = lazy(() => import('./pages/StudentManagementPage'));
const StudentProfilePage = lazy(() => import('./pages/StudentProfilePage'));
const StaffManagementPage = lazy(() => import('./pages/StaffManagementPage'));
const AcademicManagementPage = lazy(() => import('./pages/AcademicManagementPage'));
const SettingsPage = lazy(() => import('./pages/SettingsPage'));
const PrivacyPolicyPage = lazy(() => import('./pages/PrivacyPolicyPage'));
const TermsPage = lazy(() => import('./pages/TermsPage'));
const FreeTeachersPage = lazy(() => import('./pages/FreeTeachersPage'));
const TransportationPage = lazy(() => import('./pages/TransportationPage'));
const AlumniPage = lazy(() => import('./pages/AlumniPage'));
const OfficeDashboardPage = lazy(() => import('./pages/OfficeDashboardPage'));
const AdminAttendanceDashboard = lazy(() => import('./pages/AdminAttendanceDashboard'));


function App() {
  return (
    <AuthProvider>
      <Toaster
        position="top-right"
        toastOptions={{
          style: {
            background: '#FFFFFF',
            color: 'var(--text-main)',
            border: '1px solid var(--border-color)',
            borderLeft: '4px solid var(--maroon-900)',
            boxShadow: 'var(--shadow-md)',
          },
          success: {
            style: {
              background: '#FFFFFF',
              color: 'var(--text-main)',
              borderLeft: '4px solid var(--status-success)',
            },
            iconTheme: { primary: '#10B981', secondary: '#FFFFFF' },
          },
          error: {
            style: {
              background: '#FFFFFF',
              color: 'var(--text-main)',
              borderLeft: '4px solid var(--status-error)',
            },
            iconTheme: { primary: '#EF4444', secondary: '#FFFFFF' },
          },
        }}
      />
      <PwaUpdatePrompt />
      <Suspense fallback={
        <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center', gap: 14, height: '100vh', background: 'var(--bg-gradient-top)' }}>
          <div className="spinner" aria-hidden="true" />
          <div style={{ color: 'var(--text-muted)', fontWeight: 500 }}>Loading modules...</div>
        </div>
      }>
        <MotionConfig reducedMotion="user">
        <Routes>
          {/* Public Routes */}
          <Route path="/login" element={<LoginPage />} />
          <Route path="/admin-login" element={<AdminLoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          
          {/* Protected Teacher & Admin Shared Academic Routes */}
          <Route path="/dashboard" element={<ProtectedRoute><DashboardPage /></ProtectedRoute>} />
          <Route path="/student/:id" element={<ProtectedRoute allowAdmin={true}><StudentProfilePage /></ProtectedRoute>} />
          <Route path="/report/:dateParam?" element={<ProtectedRoute><ReportFormPage /></ProtectedRoute>} />
          <Route path="/attendance" element={<ProtectedRoute allowAdmin={true}><AttendancePage /></ProtectedRoute>} />
          <Route path="/marks" element={<ProtectedRoute allowAdmin={true}><MarksPage /></ProtectedRoute>} />
          <Route path="/meetings" element={<ProtectedRoute><TeacherMeetingsPage /></ProtectedRoute>} />
          <Route path="/analytics" element={<ProtectedRoute><AnalyticsDashboardPage /></ProtectedRoute>} />
          <Route path="/leave" element={<ProtectedRoute><LeaveManagementPage /></ProtectedRoute>} />
          <Route path="/syllabus" element={<ProtectedRoute><SyllabusTrackerPage /></ProtectedRoute>} />
          <Route path="/timetable" element={<ProtectedRoute><TimetablePage /></ProtectedRoute>} />
          <Route path="/tasks" element={<ProtectedRoute><TasksPage /></ProtectedRoute>} />
          
          {/* Protected Admin Routes (sidebar-based) */}
          <Route path="/admin" element={<AdminRoute><AdminPortalPage /></AdminRoute>} />
          <Route path="/admin/attendance" element={<AdminRoute><AdminAttendanceDashboard /></AdminRoute>} />
          <Route path="/students" element={<ProtectedRoute allowAdmin={true}><StudentManagementPage /></ProtectedRoute>} />
          <Route path="/personnel" element={<AdminRoute><StaffManagementPage /></AdminRoute>} />
          <Route path="/academic" element={<AdminRoute><AcademicManagementPage /></AdminRoute>} />
          <Route path="/admin/export" element={<AdminRoute><AdminExportPage /></AdminRoute>} />
          <Route path="/admin/timetable" element={<AdminRoute><TimetablePage isAdmin={true} /></AdminRoute>} />
          <Route path="/admin/tasks" element={<AdminRoute><TasksPage isAdmin={true} /></AdminRoute>} />
          {/* Redirect legacy /admin-portal to canonical /admin */}
          <Route path="/admin-portal" element={<Navigate to="/admin" replace />} />
          
          {/* Institutional & Legal Pages */}
          <Route path="/settings" element={<ProtectedRoute allowAdmin={true}><SettingsPage /></ProtectedRoute>} />
          <Route path="/privacy" element={<PrivacyPolicyPage />} />
          <Route path="/terms" element={<TermsPage />} />
          
          {/* Admin "Others" Modules */}
          <Route path="/transportation" element={<AdminRoute><TransportationPage /></AdminRoute>} />
          <Route path="/alumni" element={<AdminRoute><AlumniPage /></AdminRoute>} />
          <Route path="/free-teachers" element={<ProtectedRoute allowAdmin={true}><FreeTeachersPage /></ProtectedRoute>} />
          
          {/* Office Dashboard Route */}
          <Route path="/office" element={<OfficeRoute><OfficeDashboardPage /></OfficeRoute>} />

          {/* Fallback */}
          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Routes>
        </MotionConfig>
      </Suspense>
    </AuthProvider>
  );
}

export default App;
