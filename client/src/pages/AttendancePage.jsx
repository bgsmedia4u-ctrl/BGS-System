import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import Layout from '../components/Layout';
import { SkeletonList, EmptyState, ErrorBanner } from '../components/StateViews';
import { getStudentsByBatch } from '../api/marksService';
import { useClasses } from '../hooks/useClasses';
import ClassSelectOptions from '../components/ClassSelectOptions';
import { getAttendanceSession, getAttendanceRecords, saveAttendance } from '../api/attendanceService';
import { calculateAttendanceStats, getNextAttendanceStatus, normalizeAttendanceStatus } from '../utils/attendanceUtils';
import { enqueueAttendance, getQueuedAttendance, flushAttendanceQueue } from '../utils/offlineAttendanceQueue';
import { readStorageJson, writeStorageJson } from '../utils/storageUtils';
import { 
  Users, 
  Printer, 
  ArrowLeft, 
  Save, 
  UserCheck, 
  UserX, 
  Search, 
  CheckCircle, 
  XCircle, 
  Clock,
  RefreshCw, 
  PenLine, 
  Calendar, 
  BookOpen, 
  AlertCircle 
} from 'lucide-react';
import toast from 'react-hot-toast';
import '../layout.css';

export default function AttendancePage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  // Read URL params if opened from Admin Portal or Quick Links
  const paramStream = searchParams.get('stream');
  const paramYear = searchParams.get('year');
  const paramCls = searchParams.get('class') || searchParams.get('cls');
  const paramDate = searchParams.get('date');
  const paramEdit = searchParams.get('edit');

  // Views: 'BATCH_SELECT', 'MARK_ATTENDANCE', 'PRINT_VIEW'
  const [currentView, setCurrentView] = useState(() => (paramCls && paramDate) ? 'MARK_ATTENDANCE' : 'BATCH_SELECT');
  
  // Batch state (persisted in localStorage when not overridden by URL params)
  const savedBatch = useMemo(() => readStorageJson('bgs_attendance_filters', {}), []);
  const [stream, setStream] = useState(paramStream || savedBatch.stream || 'Science');
  const [year, setYear] = useState(paramYear || savedBatch.year || '1st Year');
  const [cls, setCls] = useState(paramCls || savedBatch.cls || '');
  const [date, setDate] = useState(paramDate || savedBatch.date || new Date().toISOString().split('T')[0]);
  
  useEffect(() => {
    writeStorageJson('bgs_attendance_filters', { stream, year, cls, date });
  }, [stream, year, cls, date]);

  // Data state
  const [students, setStudents] = useState([]);
  const [attendanceData, setAttendanceData] = useState({});
  const [isExistingSession, setIsExistingSession] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [saving, setSaving] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const [syncingOffline, setSyncingOffline] = useState(false);

  const refreshQueueCount = async () => {
    try {
      const items = await getQueuedAttendance();
      setPendingSyncCount(items.length);
    } catch {
      setPendingSyncCount(0);
    }
  };

  const handleSyncOfflineQueue = async () => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      toast.error('Still offline. Connect to sync pending attendance.');
      return;
    }
    setSyncingOffline(true);
    try {
      const { synced, remaining } = await flushAttendanceQueue(saveAttendance);
      setPendingSyncCount(remaining);
      if (synced > 0) {
        toast.success(`Synced ${synced} offline attendance sheet(s)!`);
      }
    } catch (err) {
      console.error('Offline queue sync error:', err);
    } finally {
      setSyncingOffline(false);
    }
  };

  useEffect(() => {
    refreshQueueCount();
    const onOnline = () => {
      handleSyncOfflineQueue();
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, []);

  // Auto-load if navigated with query params
  useEffect(() => {
    if (paramCls && paramDate) {
      setCurrentView('MARK_ATTENDANCE');
      loadData(paramStream || stream, paramYear || year, paramCls, paramDate);
    }
  }, [paramStream, paramYear, paramCls, paramDate]);

  const loadData = async (sStream = stream, sYear = year, sCls = cls, sDate = date) => {
    if (!sCls) return;
    setLoading(true);
    setLoadError('');
    try {
      const studentsData = await getStudentsByBatch(sStream, sYear, sCls);
      setStudents(studentsData);

      const session = await getAttendanceSession(sStream, sYear, sCls, sDate);
      const records = await getAttendanceRecords(session?.id);
      
      const nextData = {};
      if (records && records.length > 0) {
        // Editing an existing session: populate normalized status ('Present' | 'Absent' | 'Leave')
        records.forEach(r => {
          nextData[r.student_id] = normalizeAttendanceStatus(r);
        });
        // Any newly registered students not in records yet initially start as 'Present'
        studentsData.forEach(st => {
          if (nextData[st.id] === undefined) {
            nextData[st.id] = 'Present';
          }
        });
        setIsExistingSession(true);
      } else {
        // Initial state: ALL STUDENTS START AS 'Present'
        studentsData.forEach(st => {
          nextData[st.id] = 'Present';
        });
        setIsExistingSession(false);
      }
      setAttendanceData(nextData);
    } catch (err) {
      console.error(err);
      setLoadError(err.message || 'Failed to load attendance roster.');
      toast.error('Failed to load attendance roster.');
    } finally {
      setLoading(false);
    }
  };

  const handleBatchSelect = () => {
    if (!cls) return toast.error('Please select a class.');
    if (!date) return toast.error('Please select a date.');
    setCurrentView('MARK_ATTENDANCE');
    loadData(stream, year, cls, date);
  };

  // Tap cycle: Present -> Absent -> Leave -> Present
  const toggleAbsent = (studentId) => {
    setAttendanceData(prev => ({
      ...prev,
      [studentId]: getNextAttendanceStatus(prev[studentId] || 'Present')
    }));
  };

  const markAllPresent = () => {
    const next = {};
    students.forEach(st => next[st.id] = 'Present');
    setAttendanceData(next);
  };

  const markAllAbsent = () => {
    const next = {};
    students.forEach(st => next[st.id] = 'Absent');
    setAttendanceData(next);
  };

  const handleSave = async () => {
    setSaving(true);
    const recordsToSave = students.map(st => {
      const status = normalizeAttendanceStatus(attendanceData[st.id] || 'Present');
      return {
        student_id: st.id,
        status,
        is_absent: status === 'Absent',
        source: 'teacher'
      };
    });

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      try {
        await enqueueAttendance({ stream, year, cls, date, records: recordsToSave, userId: user?.id });
        await refreshQueueCount();
        toast.success('Offline: Attendance saved to local queue (Pending sync).');
      } catch (qErr) {
        console.error(qErr);
        toast.error('Failed to store attendance in offline queue.');
      } finally {
        setSaving(false);
      }
      return;
    }

    try {
      await saveAttendance(stream, year, cls, date, recordsToSave, user?.id);
      setIsExistingSession(true);
      toast.success(`Attendance saved! (${presentCount} Present, ${absentCount} Absent, ${leaveCount} Leave)`);
    } catch (err) {
      console.error(err);
      const isNetworkFailure =
        (typeof navigator !== 'undefined' && !navigator.onLine) ||
        /Failed to fetch|NetworkError|fetch/i.test(err?.message || '');
      if (isNetworkFailure) {
        try {
          await enqueueAttendance({ stream, year, cls, date, records: recordsToSave, userId: user?.id });
          await refreshQueueCount();
          toast.success('Network unavailable: Saved to offline queue (Pending sync).');
          return;
        } catch (qErr) {
          console.error(qErr);
        }
      }
      toast.error(err?.message || 'Failed to save attendance.');
    } finally {
      setSaving(false);
    }
  };

  const attendanceStats = useMemo(() => {
    const recordList = students.map(st => ({ status: attendanceData[st.id] || 'Present' }));
    return calculateAttendanceStats(recordList);
  }, [students, attendanceData]);

  const presentCount = attendanceStats.presentCount;
  const absentCount = attendanceStats.absentCount;
  const leaveCount = attendanceStats.leaveCount;
  const attendancePercentage = attendanceStats.percentage;

  const filteredStudents = useMemo(() => {
    return students.filter(st => 
      st.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (st.roll_number || '').toString().includes(searchQuery)
    );
  }, [students, searchQuery]);

  return (
    <Layout>
      <div className="page-header" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          {currentView !== 'BATCH_SELECT' && (
            <button 
              className="btn btn-ghost" 
              onClick={() => {
                if (currentView === 'PRINT_VIEW') setCurrentView('MARK_ATTENDANCE');
                else setCurrentView('BATCH_SELECT');
              }}
              style={{ padding: 8, cursor: 'pointer' }}
              title="Go Back"
            >
              <ArrowLeft size={20} />
            </button>
          )}
          <div>
            <h1 className="page-title" style={{ fontSize: '1.6rem', fontWeight: 700, color: 'var(--maroon-900)', margin: 0 }}>
              Attendance Management & Editor
            </h1>
            <p className="page-subtitle" style={{ color: 'var(--text-muted)', fontSize: '0.9rem', margin: '4px 0 0 0' }}>
              {currentView === 'BATCH_SELECT' 
                ? 'Select class batch and date to view or edit student attendance' 
                : `${stream} • ${year} • ${cls} • Date: ${date}`}
            </p>
          </div>
        </div>

        {currentView === 'MARK_ATTENDANCE' && (
          <div style={{ display: 'flex', gap: 10 }}>
            <button
              onClick={() => setCurrentView('BATCH_SELECT')}
              style={{ background: '#F5F5F5', border: '1px solid var(--border-color)', color: 'var(--text-main)', padding: '8px 14px', borderRadius: 8, fontSize: '0.85rem', fontWeight: 600, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 6 }}
            >
              <Calendar size={14} /> Change Batch / Date
            </button>
          </div>
        )}
      </div>
      
      <div className="page-body fade-in" style={{ marginTop: 20 }}>
        {/* VIEW 1: BATCH SELECT */}
        {pendingSyncCount > 0 && (
          <div
            role="status"
            style={{
              background: '#FFFBEB',
              border: '1px solid #F59E0B',
              borderRadius: 12,
              padding: '12px 16px',
              marginBottom: 16,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 10
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#92400E', fontWeight: 600, fontSize: '0.88rem' }}>
              <AlertCircle size={18} />
              <span>Pending sync: {pendingSyncCount} offline attendance sheet(s) queued in IndexedDB</span>
            </div>
            <button
              type="button"
              onClick={handleSyncOfflineQueue}
              disabled={syncingOffline}
              style={{
                background: '#D97706',
                color: '#fff',
                border: 'none',
                padding: '6px 14px',
                borderRadius: 8,
                fontSize: '0.82rem',
                fontWeight: 600,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: 6
              }}
            >
              <RefreshCw size={14} /> {syncingOffline ? 'Syncing...' : 'Sync Now'}
            </button>
          </div>
        )}

        {currentView === 'BATCH_SELECT' && (
          <BatchSelectView 
            stream={stream} setStream={setStream}
            year={year} setYear={setYear}
            cls={cls} setCls={setCls}
            date={date} setDate={setDate}
            onContinue={handleBatchSelect}
          />
        )}

        {/* VIEW 2: MARK / EDIT ATTENDANCE */}
        <ErrorBanner message={loadError} onRetry={() => loadData(stream, year, cls, date)} />

        {currentView === 'MARK_ATTENDANCE' && !loading && !loadError && students.length === 0 && (
          <EmptyState
            icon={Users}
            title="No Students Registered"
            description={`No students are currently registered in ${stream} (${year}) - ${cls}. Use the Student Management page to register students.`}
            actionLabel="Go to Student Registration"
            onAction={() => navigate('/students')}
          />
        )}

        {currentView === 'MARK_ATTENDANCE' && loading && (
          <SkeletonList rows={5} />
        )}

        {currentView === 'MARK_ATTENDANCE' && !loading && students.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            
            {/* Status Information Banner (Only when editing a saved session) */}
            {isExistingSession && (
              <div style={{
                background: '#F0F9FF',
                border: '1px solid #BAE6FD',
                borderRadius: 12,
                padding: '12px 18px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 12
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <PenLine size={18} color="#0369A1" />
                  <div>
                    <div style={{ fontWeight: 700, fontSize: '0.92rem', color: '#0369A1' }}>
                      Editing Saved Attendance Session
                    </div>
                    <div style={{ fontSize: '0.82rem', color: '#0c4a6e' }}>
                      Tap any student tile to cycle: Present → Absent → Leave → Present. (Source: Teacher Sheet)
                    </div>
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span style={{
                    background: '#0284C7',
                    color: '#fff',
                    padding: '4px 10px',
                    borderRadius: 20,
                    fontSize: '0.78rem',
                    fontWeight: 700
                  }}>
                    Saved Record
                  </span>
                </div>
              </div>
            )}

            {/* ── Stats Bar ── */}
            <div className="attendance-stats-bar" style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
              <div className="attendance-stat present" style={{ flex: 1, minWidth: 130 }}>
                <UserCheck size={18} />
                <span><strong>{presentCount}</strong> Present</span>
              </div>
              <div className="attendance-stat absent" style={{ flex: 1, minWidth: 130 }}>
                <UserX size={18} />
                <span><strong>{absentCount}</strong> Absent</span>
              </div>
              <div style={{
                flex: 1,
                minWidth: 130,
                background: '#FFFBEB',
                border: '1px solid #FDE68A',
                borderRadius: 10,
                padding: '10px 14px',
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                color: '#B45309',
                fontWeight: 600
              }}>
                <Clock size={18} />
                <span><strong>{leaveCount}</strong> Leave</span>
              </div>
              <div className="attendance-stat total" style={{ flex: 1, minWidth: 130 }}>
                <Users size={18} />
                <span><strong>{students.length}</strong> Total</span>
              </div>
              <div style={{
                flex: 1,
                minWidth: 160,
                background: attendancePercentage === null ? '#F8FAFC' : attendancePercentage >= 75 ? '#ECFDF5' : '#FFF1F2',
                border: `1px solid ${attendancePercentage === null ? '#E2E8F0' : attendancePercentage >= 75 ? '#A7F3D0' : '#FECDD3'}`,
                borderRadius: 10,
                padding: '10px 16px',
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                color: attendancePercentage === null ? '#475569' : attendancePercentage >= 75 ? '#065F46' : '#9F1239'
              }}>
                <span style={{ fontSize: '0.85rem', fontWeight: 600 }}>Rate:</span>
                <span style={{ fontSize: '1.25rem', fontWeight: 700 }}>{attendanceStats.displayPercentage}</span>
              </div>
            </div>

            {/* ── Toolbar ── */}
            <div className="attendance-toolbar" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
              <div className="attendance-search" style={{ width: 280, position: 'relative' }}>
                <Search size={16} className="attendance-search-icon" style={{ position: 'absolute', left: 12, top: 12, color: 'var(--text-muted)' }} />
                <input 
                  type="text"
                  className="form-input"
                  placeholder="Filter student name or roll..."
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  style={{ width: '100%', padding: '9px 12px 9px 36px', borderRadius: 8, border: '1px solid var(--border-color)', outline: 'none' }}
                />
              </div>
              
              <div className="attendance-quick-actions" style={{ display: 'flex', gap: 10 }}>
                <button 
                  type="button"
                  className="btn btn-sm btn-ghost" 
                  onClick={markAllPresent} 
                  title="Mark All Students Present" 
                  style={{ color: '#059669', background: '#ECFDF5', border: '1px solid #A7F3D0', padding: '8px 14px', borderRadius: 8, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}
                >
                  <CheckCircle size={16} /> Mark All Present
                </button>
                <button 
                  type="button"
                  className="btn btn-sm btn-ghost" 
                  onClick={markAllAbsent} 
                  title="Mark All Students Absent" 
                  style={{ color: '#DC2626', background: '#FEF2F2', border: '1px solid #FECACA', padding: '8px 14px', borderRadius: 8, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}
                >
                  <XCircle size={16} /> Mark All Absent
                </button>
              </div>
            </div>

            {/* ── Student Tiles (Tap cycle: Present -> Absent -> Leave -> Present) ── */}
            <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)', display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
              <span>Tap tile to cycle: <strong>Present → Absent → Leave → Present</strong></span>
              <span>Source: <strong>Teacher Roster</strong> (Leave excluded from % denominator)</span>
            </div>
            <div className="attendance-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 210px), 1fr))', gap: 12 }}>
              {filteredStudents.map(st => {
                const status = normalizeAttendanceStatus(attendanceData[st.id] || 'Present');
                const isAbsent = status === 'Absent';
                const isLeave = status === 'Leave';
                const nextStatus = getNextAttendanceStatus(status);
                const tileColors = isAbsent
                  ? { bg: '#FFF5F5', border: '#FCA5A5', badgeBg: '#FEE2E2', text: '#DC2626', shadow: '0 2px 6px rgba(220, 38, 38, 0.12)' }
                  : isLeave
                    ? { bg: '#FFFBEB', border: '#FCD34D', badgeBg: '#FEF3C7', text: '#B45309', shadow: '0 2px 6px rgba(217, 119, 6, 0.12)' }
                    : { bg: '#F0FDF4', border: '#86EFAC', badgeBg: '#DCFCE7', text: '#16A34A', shadow: '0 1px 3px rgba(0,0,0,0.03)' };

                return (
                  <button
                    key={st.id}
                    type="button"
                    className={`attendance-tile ${status.toLowerCase()}`}
                    onClick={() => toggleAbsent(st.id)}
                    aria-label={`${st.name}, Roll ${st.roll_number || 'N/A'}, ${status}. Press to mark ${nextStatus}`}
                    title={`${status} — Tap to mark ${nextStatus}`}
                    style={{
                      width: '100%',
                      textAlign: 'left',
                      background: tileColors.bg,
                      border: `2px solid ${tileColors.border}`,
                      borderRadius: 12,
                      padding: '14px 16px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      cursor: 'pointer',
                      transition: 'all 0.15s ease',
                      boxShadow: tileColors.shadow,
                      userSelect: 'none'
                    }}
                  >
                    <div>
                      <div className="attendance-tile-roll" style={{ fontSize: '0.78rem', color: 'var(--text-muted)', fontWeight: 600 }}>
                        Roll #{st.roll_number || 'N/A'}
                      </div>
                      <div 
                        className="attendance-tile-name" 
                        style={{ fontWeight: 700, color: 'var(--text-main)', fontSize: '0.98rem', marginTop: 2 }}
                      >
                        {st.name}
                      </div>
                      <div style={{ fontSize: '0.76rem', color: tileColors.text, fontWeight: 700, marginTop: 4, display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span style={{ background: tileColors.badgeBg, color: tileColors.text, padding: '2px 8px', borderRadius: 6 }}>
                          {isAbsent ? '✗ Absent' : isLeave ? 'L Leave' : '✓ Present'}
                        </span>
                      </div>
                    </div>

                    <div className="attendance-tile-status" aria-hidden="true">
                      <div style={{ width: 34, height: 34, borderRadius: '50%', background: tileColors.badgeBg, color: tileColors.text, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                        {isAbsent ? <XCircle size={22} /> : isLeave ? <Clock size={20} /> : <CheckCircle size={22} />}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* ── Bottom Actions Bar ── */}
            <div className="attendance-bottom-bar no-print" style={{ background: 'var(--bg-surface)', padding: 18, borderRadius: 14, border: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 12 }}>
              <button 
                type="button"
                className="btn btn-secondary" 
                onClick={() => setCurrentView('PRINT_VIEW')}
                style={{ background: '#F5F5F5', border: '1px solid var(--border-color)', padding: '10px 18px', borderRadius: 8, fontWeight: 600, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 6 }}
              >
                <Printer size={16} /> View & Print Summary
              </button>

              <button 
                type="button"
                className="btn btn-primary" 
                onClick={handleSave} 
                disabled={saving}
                style={{
                  background: 'var(--maroon-900)',
                  color: '#fff',
                  border: 'none',
                  padding: '11px 26px',
                  borderRadius: 8,
                  fontWeight: 700,
                  fontSize: '0.95rem',
                  cursor: saving ? 'not-allowed' : 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  boxShadow: '0 2px 8px rgba(115, 19, 19, 0.25)'
                }}
              >
                <Save size={18} /> {saving ? 'Saving Attendance...' : 'Save Attendance'}
              </button>
            </div>
          </div>
        )}

        {/* VIEW 3: PRINT / SUMMARY VIEW */}
        {currentView === 'PRINT_VIEW' && (
          <PrintAttendanceView 
            stream={stream} year={year} cls={cls} date={date} 
            students={students} attendanceData={attendanceData}
          />
        )}
      </div>
    </Layout>
  );
}

// ─── BATCH SELECT VIEW ───
function BatchSelectView({ stream, setStream, year, setYear, cls, setCls, date, setDate, onContinue }) {
  const { classNames: classOptions } = useClasses(stream, year);
  
  useEffect(() => {
    if (classOptions.length > 0 && !classOptions.includes(cls)) {
      setCls(classOptions[0]);
    }
  }, [classOptions, cls, setCls]);

  return (
    <div className="card" style={{ maxWidth: 520, margin: '20px auto', background: 'var(--bg-surface)', padding: 28, borderRadius: 16, border: '1px solid var(--border-color)', boxShadow: '0 2px 10px rgba(0,0,0,0.03)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 18 }}>
        <div style={{ background: '#FCEFEF', color: 'var(--maroon-900)', width: 40, height: 40, borderRadius: 10, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <BookOpen size={20} />
        </div>
        <div>
          <h2 style={{ fontSize: '1.25rem', fontWeight: 700, color: 'var(--maroon-900)', margin: 0 }}>Select Batch & Date</h2>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem', margin: 0 }}>Choose class section and session date to take or edit attendance</p>
        </div>
      </div>
      
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div>
          <label htmlFor="att-batch-date" style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: 6 }}>Attendance Date</label>
          <input 
            id="att-batch-date"
            type="date" 
            style={{ width: '100%', padding: '10px 14px', borderRadius: 8, border: '1px solid var(--border-color)', outline: 'none', fontSize: '0.92rem' }} 
            value={date} 
            onChange={e => setDate(e.target.value)} 
          />
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
          <div>
            <label htmlFor="att-batch-stream" style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: 6 }}>Stream</label>
            <select 
              id="att-batch-stream"
              style={{ width: '100%', padding: '10px 12px', borderRadius: 8, border: '1px solid var(--border-color)', outline: 'none', fontSize: '0.92rem' }} 
              value={stream} 
              onChange={e => setStream(e.target.value)}
            >
              <option value="Science">Science</option>
              <option value="Commerce">Commerce</option>
            </select>
          </div>
          
          <div>
            <label htmlFor="att-batch-year" style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: 6 }}>Year</label>
            <select 
              id="att-batch-year"
              style={{ width: '100%', padding: '10px 12px', borderRadius: 8, border: '1px solid var(--border-color)', outline: 'none', fontSize: '0.92rem' }} 
              value={year} 
              onChange={e => setYear(e.target.value)}
            >
              <option value="1st Year">1st Year</option>
              <option value="2nd Year">2nd Year</option>
            </select>
          </div>
        </div>

        <div>
          <label htmlFor="att-batch-class" style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: 6 }}>Class / Section</label>
          <select 
            id="att-batch-class"
            style={{ width: '100%', padding: '10px 12px', borderRadius: 8, border: '1px solid var(--border-color)', outline: 'none', fontSize: '0.92rem' }} 
            value={cls} 
            onChange={e => setCls(e.target.value)}
          >
            <option value="">-- Select Class --</option>
            <ClassSelectOptions classes={classOptions} />
          </select>
        </div>

        <button 
          className="btn btn-primary" 
          style={{ width: '100%', marginTop: 8, background: 'var(--maroon-900)', color: '#fff', border: 'none', padding: '12px', borderRadius: 8, fontWeight: 700, fontSize: '0.95rem', cursor: 'pointer' }} 
          onClick={onContinue}
        >
          Open Attendance Sheet →
        </button>
      </div>
    </div>
  );
}

// ─── PRINT VIEW ───
function PrintAttendanceView({ stream, year, cls, date, students, attendanceData }) {
  const absentStudents = students.filter(st => normalizeAttendanceStatus(attendanceData[st.id] || 'Present') === 'Absent');
  const leaveStudents = students.filter(st => normalizeAttendanceStatus(attendanceData[st.id] || 'Present') === 'Leave');
  const printStats = calculateAttendanceStats(students.map(st => ({ status: attendanceData[st.id] || 'Present' })));
  const presentCount = printStats.presentCount;
  const pct = printStats.percentage;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div className="card print-container" style={{ padding: 32, background: '#fff', borderRadius: 16, border: '1px solid var(--border-color)' }}>
        <div className="print-header" style={{ textAlign: 'center', marginBottom: 24 }}>
          <h2 style={{ color: 'var(--maroon-900)', margin: '0 0 6px 0', fontSize: '1.5rem', fontWeight: 700 }}>BGS PU College Sidlaghatta</h2>
          <h3 style={{ color: 'var(--text-main)', margin: '0 0 6px 0', fontSize: '1.1rem', fontWeight: 600 }}>Daily Attendance Register</h3>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem', margin: 0 }}>
            {stream} • {year} • {cls} • Date: {date} • Source: Teacher Roster
          </p>
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-around', flexWrap: 'wrap', gap: 12, marginBottom: 32, padding: 16, background: '#FAFAFA', borderRadius: 12, border: '1px solid var(--border-color)' }}>
          <div style={{ textAlign: 'center' }}>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600 }}>Total Students</div>
            <div style={{ fontSize: 24, fontWeight: 700, color: 'var(--maroon-900)' }}>{students.length}</div>
          </div>
          <div style={{ textAlign: 'center' }}>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600 }}>Present</div>
            <div style={{ fontSize: 24, fontWeight: 700, color: '#16A34A' }}>{presentCount}</div>
          </div>
          <div style={{ textAlign: 'center' }}>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600 }}>Absent</div>
            <div style={{ fontSize: 24, fontWeight: 700, color: '#DC2626' }}>{absentStudents.length}</div>
          </div>
          <div style={{ textAlign: 'center' }}>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600 }}>Leave (Permission)</div>
            <div style={{ fontSize: 24, fontWeight: 700, color: '#B45309' }}>{leaveStudents.length}</div>
          </div>
          <div style={{ textAlign: 'center' }}>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600 }}>Attendance Rate</div>
            <div style={{ fontSize: 24, fontWeight: 700, color: pct === null ? 'var(--text-muted)' : pct >= 75 ? '#16A34A' : '#DC2626' }}>
              {printStats.displayPercentage}
            </div>
          </div>
        </div>

        {leaveStudents.length > 0 && (
          <div style={{ marginBottom: 24 }}>
            <h4 style={{ marginBottom: 10, borderBottom: '1px solid var(--border-color)', paddingBottom: 6, color: '#B45309' }}>
              Students on Approved Leave ({leaveStudents.length})
            </h4>
            <p style={{ fontSize: '0.88rem', color: 'var(--text-main)' }}>
              {leaveStudents.map(st => `#${st.roll_number || 'N/A'} ${st.name}`).join(', ')}
            </p>
          </div>
        )}

        <h4 style={{ marginBottom: 12, borderBottom: '1px solid var(--border-color)', paddingBottom: 8, color: 'var(--maroon-900)' }}>
          Absentees List ({absentStudents.length})
        </h4>
        {absentStudents.length === 0 ? (
          <p style={{ color: '#059669', fontStyle: 'italic', fontWeight: 500 }}>All students are marked present.</p>
        ) : (
          <div className="table-responsive">
            <table className="table print-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ background: '#FAFAFA', borderBottom: '1px solid var(--border-color)' }}>
                  <th style={{ width: 80, padding: 10, textAlign: 'left' }}>Roll No</th>
                  <th style={{ padding: 10, textAlign: 'left' }}>Student Name</th>
                  <th style={{ padding: 10, textAlign: 'left' }}>Parent Phone</th>
                </tr>
              </thead>
              <tbody>
                {absentStudents.map(st => (
                  <tr key={st.id} style={{ borderBottom: '1px solid var(--border-color)' }}>
                    <td style={{ padding: 10, fontWeight: 600 }}>#{st.roll_number || 'N/A'}</td>
                    <td style={{ padding: 10, fontWeight: 500, color: '#DC2626' }}>{st.name}</td>
                    <td style={{ padding: 10, color: 'var(--text-muted)' }}>{st.parent_phone || 'N/A'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="no-print" style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 24 }}>
          <button 
            type="button"
            className="btn btn-primary" 
            onClick={() => window.print()}
            style={{ background: 'var(--maroon-900)', color: '#fff', border: 'none', padding: '10px 20px', borderRadius: 8, fontWeight: 600, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 8 }}
          >
            <Printer size={16} /> Print Report
          </button>
        </div>
      </div>
    </div>
  );
}
