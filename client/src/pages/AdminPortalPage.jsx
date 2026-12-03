import { useState, useEffect } from 'react';
import { supabase } from '../api/supabase';
import { getAllTeachers, getTeachersWithReports } from '../data/profileService';
import { triggerAbsentStudentSms, notifyMeetingAttendees } from '../data/notifications';
import { useAuth } from '../context/AuthContext';
import { useNavigate, Link } from 'react-router-dom';
import Layout from '../components/Layout';
import { Spinner, ErrorBanner } from '../components/StateViews';
import { Modal } from '../components/Modal';
import { pdfService } from '../api/pdfService';
import toast from 'react-hot-toast';
import { Shield, BarChart2, ClipboardList, Users, Megaphone, CheckCircle, FileEdit, XCircle, TrendingUp, Phone, Calendar, BookOpen, BookOpenCheck, AlertTriangle, Trash2, Download, Send, Loader, Video, Plus, X, ClipboardCheck, PenLine, MessageSquare, CheckSquare, Target, UserCheck, UserX, Search } from 'lucide-react';
import NotifyTeacherModal from '../components/NotifyTeacherModal';
import { getWeekStart, formatDateISO, formatWeekLabel } from '../utils/week';
import { formatTopics } from '../utils/formatters';
import { calculateAttendanceStats, extractAbsenteesFromSessions } from '../utils/attendanceUtils';
import { groupReportsByTeacherAndWeek } from '../utils/reportAggregation';


/* ── Shared style helpers ── */
const s = {
  page: {
    minHeight: '100vh',
    background: 'var(--bg-app)',
    fontFamily: "'Inter', sans-serif",
    color: 'var(--text-main)',
  },
  navbar: {
    background: 'rgba(255, 255, 255, 0.9)',
    backdropFilter: 'blur(12px)',
    padding: '0 28px',
    display: 'flex', alignItems: 'center', justifyContent: 'space-between',
    height: 66,
    position: 'sticky', top: 0, zIndex: 200,
    borderBottom: '1px solid var(--border)',
  },
  brand: { display: 'flex', alignItems: 'center', gap: 14 },
  brandIcon: {
    width: 40, height: 40, borderRadius: 'var(--radius-md)',
    background: 'var(--bg-surface-hover)',
    border: '1px solid var(--border)',
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    fontSize: 20, color: 'var(--accent)'
  },
  brandText: { fontSize: 18, fontWeight: 800, color: 'var(--text-main)' },
  brandSub: { fontSize: 11, color: 'var(--text-muted)', marginTop: 1 },
  logoutBtn: {
    padding: '8px 18px', borderRadius: 'var(--radius-full)', cursor: 'pointer', fontSize: 13, fontWeight: 600,
    background: 'var(--bg-surface-hover)', border: '1px solid var(--border)',
    color: 'var(--text-main)', transition: 'all var(--transition)',
  },
  body: { padding: '32px 28px', maxWidth: 1280, margin: '0 auto' },
  pageTitle: { fontSize: 26, fontWeight: 700, color: 'var(--text-main)', marginBottom: 4 },
  pageSubtitle: { fontSize: 14, color: 'var(--text-muted)' },
  tabBar: {
    display: 'flex', gap: 4, marginBottom: 28,
    background: 'var(--bg-surface)', borderRadius: 'var(--radius-full)', padding: 4,
    border: '1px solid var(--border)', width: 'fit-content',
  },
  tab: (active) => ({
    padding: '8px 20px', borderRadius: 'var(--radius-full)', border: 'none', cursor: 'pointer',
    fontSize: 14, fontWeight: 600, transition: 'all var(--transition)',
    background: active ? 'var(--bg-surface-hover)' : 'transparent',
    color: active ? 'var(--text-main)' : 'var(--text-muted)',
    boxShadow: active ? 'var(--shadow-sm)' : 'none',
  }),
  card: {
    background: 'var(--bg-card)',
    border: '1px solid var(--border)',
    borderRadius: 'var(--radius-xl)',
    padding: 24,
    marginBottom: 20,
    boxShadow: 'var(--shadow-md)',
  },
  sectionCard: (borderColor) => ({
    background: 'var(--bg-surface)',
    border: `1px solid ${borderColor || 'var(--border)'}`,
    borderRadius: 'var(--radius-lg)',
    padding: 20,
    marginBottom: 16,
    transition: 'all var(--transition)'
  }),
  statCard: (color) => ({
    background: 'var(--bg-card)',
    border: '1px solid var(--border)',
    borderRadius: 'var(--radius-lg)',
    padding: '24px 20px',
    flex: 1,
    minWidth: 130,
    boxShadow: 'var(--shadow-sm)',
    display: 'flex',
    flexDirection: 'column',
    position: 'relative',
    overflow: 'hidden'
  }),
  label: { fontSize: 12, fontWeight: 600, color: 'var(--text-muted)', marginBottom: 6 },
  input: {
    width: '100%', padding: '10px 16px', borderRadius: 'var(--radius-md)', fontSize: 14,
    background: 'var(--bg-surface)', border: '1px solid var(--border)',
    color: 'var(--text-main)', outline: 'none', boxSizing: 'border-box',
    transition: 'all var(--transition)',
  },
  badge: (type) => {
    const styles = {
      submitted: { background: 'var(--success-bg)', color: 'var(--success)', boxShadow: '0 0 0 1px var(--success-bg)' },
      draft: { background: 'var(--warning-bg)', color: 'var(--warning)', boxShadow: '0 0 0 1px var(--warning-bg)' },
      missing: { background: 'var(--error-bg)', color: 'var(--error)', boxShadow: '0 0 0 1px var(--error-bg)' },
      admin: { background: 'var(--bg-surface-hover)', color: 'var(--text-muted)', boxShadow: '0 0 0 1px var(--border)' },
    };
    return {
      ...(styles[type] || styles.admin),
      padding: '4px 12px', borderRadius: 'var(--radius-full)', fontSize: 12,
      fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 6,
    };
  },
  th: {
    textAlign: 'left', padding: '12px 16px', fontSize: 12,
    fontWeight: 500, color: 'var(--text-muted)',
    borderBottom: '1px solid var(--border)',
  },
  td: {
    padding: '16px 16px',
    borderBottom: '1px solid var(--border)',
    verticalAlign: 'middle',
    fontSize: 14,
    color: 'var(--text-main)',
  },
  primaryBtn: {
    padding: '10px 20px', borderRadius: 'var(--radius-full)', border: 'none', cursor: 'pointer',
    fontSize: 13, fontWeight: 600,
    background: 'var(--accent)',
    color: '#fff', boxShadow: 'var(--shadow-sm)',
    display: 'inline-flex', alignItems: 'center', gap: 8, transition: 'all var(--transition)',
  },
  ghostBtn: {
    padding: '10px 20px', borderRadius: 'var(--radius-full)', cursor: 'pointer', fontSize: 13, fontWeight: 600,
    background: 'var(--bg-surface-hover)', border: '1px solid var(--border)',
    color: 'var(--text-main)', transition: 'all var(--transition)', display: 'inline-flex', alignItems: 'center', gap: 8,
  },
  detailBox: (accent) => ({
    background: 'var(--bg-surface)',
    border: '1px solid var(--border)',
    borderRadius: 'var(--radius-md)', padding: 16, marginTop: 12,
  }),
  divider: { borderTop: '1px solid var(--border)', margin: '16px 0' },
};


export default function AdminPortalPage() {
  const { user, profile, logout } = useAuth();
  const navigate = useNavigate();

  // Tabs: monitor | reports | teachers | announcements | meetings | attendance | tests
  const [activeTab, setActiveTab] = useState('monitor');

  // ── Monitor state ──
  const [teachers, setTeachers] = useState([]);
  const [dayReports, setDayReports] = useState([]);
  const [monitorLoading, setMonitorLoading] = useState(true);
  const [monitorError, setMonitorError] = useState('');
  const [selectedDate, setSelectedDate] = useState(formatDateISO(getWeekStart()));
  const [searchTerm, setSearchTerm] = useState('');

  // ── Reports state ──
  const [allReports, setAllReports] = useState([]);
  const [allLoading, setAllLoading] = useState(false);
  const [reportViewMode, setReportViewMode] = useState('weekly'); // 'weekly' | 'daily'
  const [filterTeacher, setFilterTeacher] = useState('');
  const [filterDate, setFilterDate] = useState('');
  const [expandedId, setExpandedId] = useState(null);

  // ── Teacher Profiles state ──
  const [profilesData, setProfilesData] = useState([]);
  const [profilesLoading, setProfilesLoading] = useState(false);
  const [profileSearch, setProfileSearch] = useState('');

  // ── Announcements state ──
  const [announcements, setAnnouncements] = useState([]);
  const [annLoading, setAnnLoading] = useState(false);
  const [newAnnTitle, setNewAnnTitle] = useState('');
  const [newAnnBody, setNewAnnBody] = useState('');
  const [annPosting, setAnnPosting] = useState(false);

  // ── Meetings state ──
  const [meetings, setMeetings] = useState([]);
  const [meetingsLoading, setMeetingsLoading] = useState(false);
  const [showMeetingModal, setShowMeetingModal] = useState(false);
  const [editingMeeting, setEditingMeeting] = useState(null);
  
  const [meetTitle, setMeetTitle] = useState('');
  const [meetDesc, setMeetDesc] = useState('');
  const [meetDate, setMeetDate] = useState('');
  const [meetStart, setMeetStart] = useState('');
  const [meetEnd, setMeetEnd] = useState('');
  const [meetLoc, setMeetLoc] = useState('');
  const [meetAudience, setMeetAudience] = useState('all_staff');
  const [meetDept, setMeetDept] = useState('');
  const [meetAttendees, setMeetAttendees] = useState([]); // array of teacher_id
  const [meetSaving, setMeetSaving] = useState(false);

  // ── Attendance state ──
  const [attSessions, setAttSessions] = useState([]);
  const [attLoading, setAttLoading] = useState(false);
  const [attDateFilter, setAttDateFilter] = useState(() => formatDateISO(new Date()));
  const [attStreamFilter, setAttStreamFilter] = useState('');
  const [attClassFilter, setAttClassFilter] = useState('');
  const [attStatusFilter, setAttStatusFilter] = useState('Absent');
  const [attSearchTerm, setAttSearchTerm] = useState('');

  // ── Tests state ──
  const [adminTests, setAdminTests] = useState([]);
  const [testsLoading, setTestsLoading] = useState(false);
  const [testsStreamFilter, setTestsStreamFilter] = useState('');
  const [showNotifyModal, setShowNotifyModal] = useState(false);

  useEffect(() => {
    if (profile && profile.role !== 'admin') navigate('/dashboard');
  }, [profile]);

  useEffect(() => { fetchMonitor(selectedDate); }, [selectedDate]);

  useEffect(() => {
    if (activeTab === 'reports' && allReports.length === 0) fetchAllReports();
    if (activeTab === 'teachers' && profilesData.length === 0) fetchProfiles();
    if (activeTab === 'announcements' && announcements.length === 0) fetchAnnouncements();
    if (activeTab === 'meetings' && meetings.length === 0) fetchMeetings();
    if (activeTab === 'attendance' && attSessions.length === 0) fetchAttendanceSessions();
    if (activeTab === 'tests' && adminTests.length === 0) fetchAdminTests();
  }, [activeTab]);

  async function fetchMonitor(weekMonday) {
    setMonitorLoading(true);
    setMonitorError('');
    try {
      const startIso = formatDateISO(getWeekStart(weekMonday));
      const endObj = new Date(startIso);
      endObj.setDate(endObj.getDate() + 5);
      const endIso = formatDateISO(endObj);

      const [t, { data: r, error: rE }] = await Promise.all([
        getAllTeachers(),
        supabase
          .from('weekly_reports')
          .select('*')
          .gte('report_date', startIso)
          .lte('report_date', endIso),
      ]);
      if (rE) throw rE;
      setTeachers(t || []);
      setDayReports(r || []);
    } catch (e) {
      const msg = e?.message || 'Failed to load monitor data';
      setMonitorError(msg);
      toast.error(msg);
    }
    finally { setMonitorLoading(false); }
  }

  async function fetchAllReports() {
    setAllLoading(true);
    try {
      const { data, error } = await supabase
        .from('weekly_reports')
        .select('*, profiles(name, email, phone)')
        .order('report_date', { ascending: false });
      if (error) throw error;
      setAllReports(data || []);
    } catch (e) { toast.error(e?.message || 'Failed to load reports'); }
    finally { setAllLoading(false); }
  }

  async function fetchProfiles() {
    setProfilesLoading(true);
    try {
      const data = await getTeachersWithReports();
      setProfilesData(data || []);
    } catch (e) { toast.error(e?.message || 'Failed to load teacher profiles'); }
    finally { setProfilesLoading(false); }
  }

  async function fetchAnnouncements() {
    setAnnLoading(true);
    try {
      const { data, error } = await supabase
        .from('announcements')
        .select('*')
        .order('created_at', { ascending: false });
      if (error) throw error;
      setAnnouncements(data || []);
    } catch (e) { toast.error(e?.message || 'Failed to load announcements'); }
    finally { setAnnLoading(false); }
  }

  async function fetchMeetings() {
    setMeetingsLoading(true);
    try {
      const { data, error } = await supabase
        .from('meetings')
        .select('*')
        .order('meeting_date', { ascending: false });
      if (error) throw error;
      setMeetings(data || []);
      if (profilesData.length === 0) {
        fetchProfiles();
      }
    } catch (e) {
      console.error('Meetings fetch error:', e);
      toast.error('Failed to load meetings: ' + (e.message || 'Database error')); 
    }
    finally { setMeetingsLoading(false); }
  }

  function openNewMeetingModal() {
    setEditingMeeting(null);
    setMeetTitle(''); setMeetDesc(''); setMeetDate(''); setMeetStart(''); setMeetEnd('');
    setMeetLoc(''); setMeetAudience('all_staff'); setMeetDept(''); setMeetAttendees([]);
    setShowMeetingModal(true);
  }

  async function openEditMeetingModal(m) {
    setEditingMeeting(m);
    setMeetTitle(m.title || ''); setMeetDesc(m.description || ''); setMeetDate(m.meeting_date || '');
    setMeetStart((m.start_time || '').substring(0, 5)); setMeetEnd((m.end_time || '').substring(0, 5));
    setMeetLoc(m.location || ''); setMeetAudience(m.audience_type || 'all_staff'); setMeetDept(m.department || '');
    if (m.audience_type === 'individual') {
      const { data } = await supabase.from('meeting_attendees').select('teacher_id').eq('meeting_id', m.id);
      setMeetAttendees(data ? data.map(d => d.teacher_id) : []);
    } else {
      setMeetAttendees([]);
    }
    setShowMeetingModal(true);
  }

  async function saveMeeting() {
    if (!meetTitle.trim() || !meetDate || !meetStart || !meetEnd) {
      return toast.error('Validation Error: Title, Date, Start Time, and End Time are required.');
    }
    if (meetAudience === 'department' && !meetDept) {
      return toast.error('Validation Error: Please specify the target department.');
    }
    if (meetAudience === 'individual' && (!meetAttendees || meetAttendees.length === 0)) {
      return toast.error('Validation Error: Please select at least one attending teacher.');
    }
    
    setMeetSaving(true);
    try {
      const payload = {
        title: meetTitle.trim(),
        description: meetDesc?.trim() || null,
        meeting_date: meetDate,
        start_time: meetStart,
        end_time: meetEnd,
        location: meetLoc?.trim() || 'Institutional Conference Room',
        audience_type: meetAudience,
        department: meetAudience === 'department' ? meetDept : null,
        created_by: profile?.id || user?.id || null
      };
      let newMeetingId = null;

      if (editingMeeting) {
        const { error } = await supabase.from('meetings').update(payload).eq('id', editingMeeting.id);
        if (error) throw error;
        newMeetingId = editingMeeting.id;
        
        // Notify edit safely without blocking DB save
        try {
          await supabase.from('announcements').insert({
            title: `Updated: ${meetTitle}`,
            body: `Meeting updated for ${meetDate} at ${meetStart}.`,
            posted_by: profile?.name || 'Admin',
          });
        } catch (auxErr) { console.warn('Announcement log notice:', auxErr); }
      } else {
        const { data, error } = await supabase.from('meetings').insert([payload]).select().single();
        if (error) throw error;
        newMeetingId = data.id;
        
        // Notify new safely without blocking DB save
        try {
          await supabase.from('announcements').insert({
            title: `New Meeting: ${meetTitle}`,
            body: `A new meeting is scheduled for ${meetDate} at ${meetStart}. Location: ${meetLoc || 'TBA'}`,
            posted_by: profile?.name || 'Admin',
          });
        } catch (auxErr) { console.warn('Announcement log notice:', auxErr); }
      }

      // Handle attendees safely
      try {
        if (meetAudience === 'individual' && newMeetingId) {
          await supabase.from('meeting_attendees').delete().eq('meeting_id', newMeetingId);
          const attPayload = meetAttendees.map(tid => ({ meeting_id: newMeetingId, teacher_id: tid }));
          await supabase.from('meeting_attendees').insert(attPayload);
        }

        // Trigger meeting SMS notification via Edge Function
        await notifyMeetingAttendees({ meetingId: newMeetingId, isUpdate: !!editingMeeting });
      } catch (auxErr) {
        console.warn('Meeting accessory SMS notice:', auxErr);
      }

      toast.success('Meeting successfully saved to database & attendees notified!');
      setShowMeetingModal(false);
      fetchMeetings();
    } catch(e) { 
      console.error('Meeting save error:', e);
      toast.error(e?.message || 'Failed to save meeting to database');
    }
    finally { setMeetSaving(false); }
  }

  async function toggleCancelMeeting(m) {
    const newStatus = m.status === 'scheduled' ? 'cancelled' : 'scheduled';
    try {
      const { error } = await supabase.from('meetings').update({ status: newStatus }).eq('id', m.id);
      if (error) throw error;
      if (newStatus === 'cancelled') {
        await supabase.from('announcements').insert({
          title: `Cancelled: ${m.title}`,
          body: `The meeting scheduled for ${m.meeting_date} has been cancelled.`,
          posted_by: profile?.name || 'Admin',
        });
      }
      toast.success(`Meeting ${newStatus}`);
      fetchMeetings();
    } catch(e) { toast.error('Failed to update status'); }
  }

  async function postAnnouncement() {
    if (!newAnnTitle.trim()) { toast.error('Title is required'); return; }
    setAnnPosting(true);
    try {
      const { error } = await supabase.from('announcements').insert({
        title: newAnnTitle.trim(),
        body: newAnnBody.trim(),
        posted_by: profile?.name || 'Admin',
      });
      if (error) throw error;
      toast.success('Announcement posted!');
      setNewAnnTitle('');
      setNewAnnBody('');
      fetchAnnouncements();
    } catch (e) { toast.error('Failed to post announcement'); }
    finally { setAnnPosting(false); }
  }

  async function deleteAnnouncement(id) {
    try {
      const { error } = await supabase.from('announcements').delete().eq('id', id);
      if (error) throw error;
      setAnnouncements(prev => prev.filter(a => a.id !== id));
      toast.success('Announcement deleted');
    } catch (e) { toast.error('Failed to delete'); }
  }

  async function fetchAttendanceSessions() {
    setAttLoading(true);
    try {
      let { data, error } = await supabase
        .from('attendance_sessions')
        .select('*, attendance_records(id, student_id, status, is_absent, source, remarks, students(id, name, roll_number, parent_phone))')
        .order('date', { ascending: false })
        .limit(150);
      if (error && (error.code === 'PGRST204' || error.code === '42703' || error.code === 'PGRST200')) {
        ({ data, error } = await supabase
          .from('attendance_sessions')
          .select('*, attendance_records(id, student_id, status, is_absent, remarks)')
          .order('date', { ascending: false })
          .limit(150));
        if (error && (error.code === 'PGRST204' || error.code === '42703')) {
          ({ data, error } = await supabase
            .from('attendance_sessions')
            .select('*, attendance_records(id, student_id, is_absent)')
            .order('date', { ascending: false })
            .limit(150));
        }
        if (!error && Array.isArray(data) && data.length > 0) {
          const absentIds = [...new Set(
            data.flatMap(ses => (ses.attendance_records || [])
              .filter(r => r && (r.is_absent || r.status === 'Absent' || r.status === 'Leave'))
              .map(r => r.student_id)
              .filter(Boolean))
          )];
          if (absentIds.length > 0) {
            const { data: studentRows } = await supabase
              .from('students')
              .select('id, name, roll_number, parent_phone')
              .in('id', absentIds);
            if (Array.isArray(studentRows)) {
              const studentMap = new Map(studentRows.map(st => [st.id, st]));
              data = data.map(ses => ({
                ...ses,
                attendance_records: (ses.attendance_records || []).map(r => ({
                  ...r,
                  students: r.students || studentMap.get(r.student_id) || null,
                })),
              }));
            }
          }
        }
      }
      if (error) throw error;
      setAttSessions(data || []);
    } catch (e) { toast.error(e?.message || 'Failed to load attendance data'); }
    finally { setAttLoading(false); }
  }

  function handleExportAbsenteesCsv(rows) {
    if (!rows || rows.length === 0) return;
    const escapeCell = (val) => {
      const raw = String(val ?? '');
      const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
      return `"${safe.replace(/"/g, '""')}"`;
    };
    const headers = ['Date', 'Stream', 'Year', 'Class', 'Roll No', 'Student Name', 'Status', 'Parent Phone', 'Remarks'];
    const csvLines = [
      headers.map(escapeCell).join(','),
      ...rows.map(r => [r.date, r.stream, r.year, r.className, r.rollNumber, r.studentName, r.status, r.parentPhone, r.remarks].map(escapeCell).join(',')),
    ];
    const blob = new Blob([csvLines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `absentees-${attDateFilter || 'all-dates'}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    toast.success(`Exported ${rows.length} record(s) to CSV`);
  }

  async function handleTriggerAbsenceSms() {
    try {
      toast.loading('Sending absence SMS alerts to parents...', { id: 'absence-sms' });
      const res = await triggerAbsentStudentSms(attDateFilter || formatDateISO(new Date()));
      toast.success(`Absence alert sent to ${res?.smsSent || 0} parent(s)!`, { id: 'absence-sms' });
    } catch (e) {
      toast.error(e.message || 'Failed to send absence alerts', { id: 'absence-sms' });
    }
  }

  async function fetchAdminTests() {
    setTestsLoading(true);
    try {
      const { data, error } = await supabase
        .from('tests')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(100);
      if (error) throw error;
      setAdminTests(data || []);
    } catch (e) { toast.error('Failed to load tests'); }
    finally { setTestsLoading(false); }
  }

  async function handleLogout() {
    await logout();
    navigate('/admin-login');
  }

  function handleExportPdf(dateOrWeekKey, isWeekly = false) {
    if (isWeekly) {
      const weekReports = (weeklyReportsByWeek[dateOrWeekKey] || []).filter(r => r.status === 'submitted');
      if (!weekReports.length) { toast.error('No submitted reports for this week'); return; }
      pdfService.generateWeeklyReport(weekReports, formatWeekLabel(dateOrWeekKey));
      toast.success('Generating Consolidated Weekly PDF...');
      return;
    }
    const toExport = allReports.filter(r => r.report_date === dateOrWeekKey && r.status === 'submitted');
    if (!toExport.length) { toast.error('No submitted reports for this date'); return; }
    pdfService.generateWeeklyReport(toExport, dateOrWeekKey);
    toast.success('Generating PDF...');
  }

  // Computed — aggregate Mon-Sat daily reports into one weekly status per teacher
  const weeklyMonitorReports = groupReportsByTeacherAndWeek(dayReports);
  const teacherStatuses = teachers.map(t => ({
    ...t,
    report: weeklyMonitorReports.find(r => r.user_id === t.id) || null,
  }));
  const filteredMonitor = teacherStatuses.filter(t =>
    (t.name || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
    (t.email || '').toLowerCase().includes(searchTerm.toLowerCase())
  );
  const submitted = teacherStatuses.filter(t => t.report?.status === 'submitted').length;
  const draft = teacherStatuses.filter(t => t.report?.status === 'draft').length;
  const missing = teacherStatuses.filter(t => !t.report).length;

  const filteredRawReports = allReports.filter(r =>
    !filterTeacher || (r.profiles?.name || '').toLowerCase().includes(filterTeacher.toLowerCase())
  );

  const reportsByDate = filteredRawReports.reduce((acc, r) => {
    if (!acc[r.report_date]) acc[r.report_date] = [];
    acc[r.report_date].push(r);
    return acc;
  }, {});

  const consolidatedWeekly = groupReportsByTeacherAndWeek(filteredRawReports);
  const weeklyReportsByWeek = consolidatedWeekly.reduce((acc, wr) => {
    const wk = wr.week_start_date || formatDateISO(getWeekStart(wr.report_date));
    if (!acc[wk]) acc[wk] = [];
    acc[wk].push(wr);
    return acc;
  }, {});

  const filteredProfiles = profilesData.filter(p =>
    (p.name || '').toLowerCase().includes(profileSearch.toLowerCase()) ||
    (p.email || '').toLowerCase().includes(profileSearch.toLowerCase())
  );

  return (
    <Layout>
      <div className="page-body fade-in" style={{ maxWidth: 1280, margin: '0 auto' }}>
        <div className="page-header" style={{ padding: '0 0 20px', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 16 }}>
          <div>
            <h1 className="page-title">Teacher Monitoring Center</h1>
            <p className="page-subtitle">Monitor all teachers&apos; weekly submissions, view full reports and download PDFs</p>
          </div>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => setShowNotifyModal(true)}
          >
            <MessageSquare size={16} /> Send SMS (MSG91)
          </button>
        </div>

        {/* TABS — horizontally scrollable on mobile */}
        <div style={{ ...s.tabBar, overflowX: 'auto', WebkitOverflowScrolling: 'touch', flexWrap: 'nowrap', width: '100%', maxWidth: '100%', boxSizing: 'border-box' }}>
          <button style={{ ...s.tab(activeTab === 'monitor'), whiteSpace: 'nowrap', minHeight: 44 }} onClick={() => setActiveTab('monitor')}><BarChart2 size={16} style={{marginRight: 6}} /> Weekly Monitor</button>
          <button style={{ ...s.tab(activeTab === 'reports'), whiteSpace: 'nowrap', minHeight: 44 }} onClick={() => setActiveTab('reports')}><ClipboardList size={16} style={{marginRight: 6}} /> All Reports</button>
          <button style={{ ...s.tab(false), whiteSpace: 'nowrap', minHeight: 44, background: '#FCEFEF', color: 'var(--maroon-900, #7A1A1A)', border: '1px solid #F5D0D0', fontWeight: 700 }} onClick={() => navigate('/admin/tasks')}><CheckSquare size={16} style={{marginRight: 6}} /> Assign Event Tasks</button>
          <button style={{ ...s.tab(false), whiteSpace: 'nowrap', minHeight: 44, background: '#E0F2FE', color: '#0369A1', border: '1px solid #BAE6FD', fontWeight: 700 }} onClick={() => navigate('/admin/attendance')}><UserCheck size={16} style={{marginRight: 6}} /> Biometric Attendance</button>
          <button style={{ ...s.tab(activeTab === 'teachers'), whiteSpace: 'nowrap', minHeight: 44 }} onClick={() => setActiveTab('teachers')}><Users size={16} style={{marginRight: 6}} /> Teacher Profiles</button>
          <button style={{ ...s.tab(activeTab === 'announcements'), whiteSpace: 'nowrap', minHeight: 44 }} onClick={() => setActiveTab('announcements')}><Megaphone size={16} style={{marginRight: 6}} /> Announcements</button>
          <button style={{ ...s.tab(activeTab === 'meetings'), whiteSpace: 'nowrap', minHeight: 44 }} onClick={() => setActiveTab('meetings')}><Calendar size={16} style={{marginRight: 6}} /> Meetings</button>
          <button type="button" style={{ ...s.tab(activeTab === 'attendance'), whiteSpace: 'nowrap', minHeight: 44 }} onClick={() => setActiveTab('attendance')}><ClipboardCheck size={16} style={{marginRight: 6}} /> Attendance & Absentees</button>
          <button style={{ ...s.tab(activeTab === 'tests'), whiteSpace: 'nowrap', minHeight: 44 }} onClick={() => setActiveTab('tests')}><PenLine size={16} style={{marginRight: 6}} /> Tests</button>
        </div>

        {/* ══ TAB 1: WEEKLY MONITOR ══ */}
        {activeTab === 'monitor' && (
          <>
            {/* Controls */}
            <div className="card" style={{ display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'flex-end', marginBottom: 20 }}>
              <div style={{ flex: 1, minWidth: 160 }}>
                <label htmlFor="admin-monitor-week" style={{ ...s.label, display: 'block' }}>Monitoring Week</label>
                <input
                  id="admin-monitor-week"
                  type="date"
                  className="input"
                  value={selectedDate}
                  onChange={e => {
                    if (e.target.value) {
                      setSelectedDate(formatDateISO(getWeekStart(new Date(e.target.value))));
                    }
                  }}
                />
                <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4, fontWeight: 500 }}>
                  Week: {formatWeekLabel(selectedDate)}
                </div>
              </div>
              <div style={{ flex: 3, minWidth: 220 }}>
                <label htmlFor="admin-monitor-search" style={{ ...s.label, display: 'block' }}>Search Teachers</label>
                <input id="admin-monitor-search" type="text" className="input" placeholder="Name or email..." value={searchTerm} onChange={e => setSearchTerm(e.target.value)} />
              </div>
            </div>

            {/* Stats */}
            <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', marginBottom: 20 }}>
              <div style={s.statCard('var(--navy-600)')}>
                <div style={{ fontSize: 30, fontWeight: 800, color: 'var(--navy-700)' }}>{teachers.length}</div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4, fontWeight: 600 }}><span style={{display:"flex", alignItems:"center", gap:4}}><Users size={14} /> Total Teachers</span></div>
              </div>
              <div style={s.statCard('var(--status-success)')}>
                <div style={{ fontSize: 30, fontWeight: 800, color: 'var(--status-success-text)' }}>{submitted}</div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4, fontWeight: 600 }}><><CheckCircle size={14} /> Submitted</></div>
              </div>
              <div style={s.statCard('var(--status-warning)')}>
                <div style={{ fontSize: 30, fontWeight: 800, color: 'var(--status-warning-text)' }}>{draft}</div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4, fontWeight: 600 }}><><FileEdit size={14} /> Draft</></div>
              </div>
              <div style={s.statCard('var(--status-error)')}>
                <div style={{ fontSize: 30, fontWeight: 800, color: 'var(--status-error-text)' }}>{missing}</div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4, fontWeight: 600 }}><><XCircle size={14} /> Not Started</></div>
              </div>
              <div style={{ ...s.statCard('var(--navy-400)'), background: `linear-gradient(135deg, ${'var(--navy-900)'}, ${'var(--navy-700)'})` }}>
                <div style={{ fontSize: 30, fontWeight: 800, color: 'var(--bg-primary)' }}>
                  {teachers.length > 0 ? Math.round((submitted / teachers.length) * 100) : 0}%
                </div>
                <div style={{ fontSize: 12, color: 'rgba(253,248,240,0.85)', marginTop: 4, fontWeight: 600 }}><TrendingUp size={14} style={{marginRight:4}} /> Completion Rate</div>
              </div>
            </div>

            <ErrorBanner message={monitorError} onRetry={() => fetchMonitor(selectedDate)} />

            {/* Table */}
            <div className="card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, flexWrap: 'wrap', gap: 12 }}>
                <div style={{ fontWeight: 700, fontSize: 15, color: 'var(--maroon-900)' }}>Submission Status for Week ({formatWeekLabel(selectedDate)})</div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <span style={s.badge('submitted')}><CheckCircle size={14} /> {submitted}</span>
                  <span style={s.badge('draft')}><FileEdit size={14} /> {draft}</span>
                  <span style={s.badge('missing')}><XCircle size={14} /> {missing}</span>
                </div>
              </div>
              {monitorLoading ? (
                <Spinner label="Loading weekly submission status..." />
              ) : (
                <div className="table-responsive">
                  <table className="table">
                    <thead>
                      <tr>
                        {['#', 'Teacher Name', 'Contact', 'Subject', 'Status', 'Topics Covered'].map(h => (
                          <th key={h} style={s.th}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {filteredMonitor.map((t, i) => (
                        <tr key={t.id}
                          style={{ background: i % 2 === 0 ? '#fff' : 'var(--bg-primary)', transition: 'background 0.15s', cursor: 'default' }}
                          onMouseEnter={e => e.currentTarget.style.background = 'var(--bg-secondary)'}
                          onMouseLeave={e => e.currentTarget.style.background = i % 2 === 0 ? '#fff' : 'var(--bg-primary)'}>
                          <td style={{ ...s.td, color: 'var(--text-muted)', fontSize: 12 }}>{i + 1}</td>
                          <td style={s.td}>
                            <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{t.name}</div>
                            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>{t.email}</div>
                          </td>
                          <td style={s.td}>
                            {t.phone
                              ? <span style={{ fontSize: 13, color: 'var(--text-muted)' }}><Phone size={14} style={{marginRight:4}} /> {t.phone}</span>
                              : <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>—</span>}
                          </td>
                          <td style={s.td}>
                            <span style={{ color: 'var(--navy-600)', fontWeight: 600, fontSize: 13 }}>{t.report?.subject || '—'}</span>
                          </td>
                          <td style={s.td}>
                            {!t.report && <span style={s.badge('missing')}><><XCircle size={14} /> Not Started</></span>}
                            {t.report?.status === 'draft' && <span style={s.badge('draft')}><><FileEdit size={14} /> Draft</></span>}
                            {t.report?.status === 'submitted' && <span style={s.badge('submitted')}><><CheckCircle size={14} /> Submitted</></span>}
                          </td>
                          <td style={{ ...s.td, maxWidth: 240, color: 'var(--text-muted)', fontSize: 13 }}>
                            {(() => {
                              const topicsText = t.report?.topics_covered ? formatTopics(t.report.topics_covered) : '';
                              if (!topicsText) return '—';
                              return topicsText.length > 55 ? `${topicsText.slice(0, 55)}...` : topicsText;
                            })()}
                          </td>
                        </tr>
                      ))}
                      {filteredMonitor.length === 0 && (
                        <tr><td colSpan="6" style={{ padding: 40, textAlign: 'center', color: 'var(--text-muted)' }}>No teachers found.</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </>
        )}

        {/* ══ TAB 2: ALL REPORTS ══ */}
        {activeTab === 'reports' && (
          <>
            <div style={{ ...s.card, marginBottom: 20, display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'flex-end' }}>
              <div>
                <div style={s.label}>Aggregation Mode</div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    type="button"
                    style={reportViewMode === 'weekly' ? s.primaryBtn : s.ghostBtn}
                    onClick={() => setReportViewMode('weekly')}
                  >
                    Weekly Consolidated
                  </button>
                  <button
                    type="button"
                    style={reportViewMode === 'daily' ? s.primaryBtn : s.ghostBtn}
                    onClick={() => setReportViewMode('daily')}
                  >
                    Daily Entries
                  </button>
                </div>
              </div>
              <div style={{ flex: '1 1 200px' }}>
                <div style={s.label}>Filter by Teacher Name</div>
                <input type="text" style={s.input} placeholder="Search teacher..." value={filterTeacher} onChange={e => setFilterTeacher(e.target.value)} />
              </div>
              <div style={{ flex: '1 1 200px' }}>
                <div style={s.label}>Filter by Date</div>
                <input type="date" style={s.input} value={filterDate} onChange={e => setFilterDate(e.target.value)} />
              </div>
            </div>

            {allLoading ? (
              <div style={{ padding: 60, textAlign: 'center', color: 'var(--text-muted)' }}>Loading all reports...</div>
            ) : reportViewMode === 'weekly' ? (
              Object.keys(weeklyReportsByWeek).length === 0 ? (
                <div style={{ padding: 60, textAlign: 'center', color: 'var(--text-muted)' }}>No weekly consolidated reports found.</div>
              ) : Object.entries(weeklyReportsByWeek)
                .filter(([wk]) => !filterDate || wk === formatDateISO(getWeekStart(filterDate)))
                .map(([wk, reps]) => (
                  <div key={wk} style={s.card}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, flexWrap: 'wrap', gap: 12 }}>
                      <div>
                        <div style={{ fontWeight: 800, fontSize: 16, color: 'var(--navy-700)' }}>
                          <Calendar size={16} style={{ marginRight: 6 }} /> Week: {formatWeekLabel(wk)}
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 3 }}>
                          {reps.filter(r => r.status === 'submitted').length} teachers submitted · Aggregated from Mon–Sat daily entries
                        </div>
                      </div>
                      <button style={s.primaryBtn} onClick={() => handleExportPdf(wk, true)}>
                        <><Download size={14} style={{ marginRight: 6 }} /> Download Weekly PDF</>
                      </button>
                    </div>

                    {reps.map(r => (
                      <div key={r.id} style={{ background: 'var(--bg-primary)', borderRadius: 10, border: '1px solid var(--border)', marginBottom: 10 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '14px 18px', flexWrap: 'wrap', gap: 10 }}>
                          <div>
                            <span style={{ fontWeight: 700, color: 'var(--text-primary)' }}>{r.profiles?.name || 'Unknown'}</span>
                            {r.subject && <span style={{ marginLeft: 10, color: 'var(--navy-500)', fontSize: 13, fontWeight: 600 }}>· {r.subject}</span>}
                            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 3 }}>
                              {r.dailyCount} daily log(s) ({(r.reportDates || []).join(', ')})
                            </div>
                          </div>
                          <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                            {r.status === 'submitted' ? <span style={s.badge('submitted')}><CheckCircle size={14} /> Weekly Active</span> : <span style={s.badge('draft')}><FileEdit size={14} /> Draft</span>}
                            <button style={s.ghostBtn} onClick={() => setExpandedId(expandedId === r.id ? null : r.id)}>
                              {expandedId === r.id ? 'Hide ▲' : 'View ▼'}
                            </button>
                          </div>
                        </div>
                        {expandedId === r.id && (
                          <div style={{ padding: '0 18px 18px' }}>
                            <div style={s.detailBox('var(--navy-500)')}>
                              <div style={{ fontWeight: 700, color: 'var(--navy-700)', marginBottom: 10, fontSize: 13 }}><BookOpen size={16} style={{ marginRight: 6 }} /> Aggregated Week Overview</div>
                              <div style={{ fontSize: 13, color: 'var(--text-primary)', marginBottom: 6 }}><strong>Topics:</strong> {formatTopics(r.topics_covered) || 'Not specified'}</div>
                              {r.challenges && <div style={{ fontSize: 13, color: 'var(--text-muted)', whiteSpace: 'pre-line' }}><strong>Challenges:</strong> {r.challenges}</div>}
                            </div>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                ))
            ) : Object.keys(reportsByDate).length === 0 ? (
              <div style={{ padding: 60, textAlign: 'center', color: 'var(--text-muted)' }}>No reports found.</div>
            ) : Object.entries(reportsByDate).filter(([date]) => !filterDate || date === filterDate).map(([date, reps]) => (
              <div key={date} style={s.card}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, flexWrap: 'wrap', gap: 12 }}>
                  <div>
                    <div style={{ fontWeight: 800, fontSize: 16, color: 'var(--navy-700)' }}><Calendar size={16} style={{marginRight:6}} /> {date}</div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 3 }}>
                      {reps.filter(r => r.status === 'submitted').length} submitted · {reps.filter(r => r.status === 'draft').length} draft
                    </div>
                  </div>
                  <button style={s.primaryBtn} onClick={() => handleExportPdf(date)}><><Download size={14} style={{marginRight:6}} /> Download PDF</></button>
                </div>

                {reps.map(r => (
                  <div key={r.id} style={{ background: 'var(--bg-primary)', borderRadius: 10, border: `1px solid ${'var(--border)'}`, marginBottom: 10 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '14px 18px', flexWrap: 'wrap', gap: 10 }}>
                      <div>
                        <span style={{ fontWeight: 700, color: 'var(--text-primary)' }}>{r.profiles?.name || 'Unknown'}</span>
                        {r.subject && <span style={{ marginLeft: 10, color: 'var(--navy-500)', fontSize: 13, fontWeight: 600 }}>· {r.subject}</span>}
                        <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 3 }}>{r.profiles?.email}</div>
                      </div>
                      <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                        {r.status === 'submitted' ? <span style={s.badge('submitted')}><><CheckCircle size={14} /> Submitted</></span> : <span style={s.badge('draft')}><><FileEdit size={14} /> Draft</></span>}
                        <button style={s.ghostBtn} onClick={() => setExpandedId(expandedId === r.id ? null : r.id)}>
                          {expandedId === r.id ? 'Hide ▲' : 'View ▼'}
                        </button>
                      </div>
                    </div>

                    {expandedId === r.id && (
                      <div style={{ padding: '0 18px 18px' }}>
                        <div style={s.detailBox('var(--navy-500)')}>
                          <div style={{ fontWeight: 700, color: 'var(--navy-700)', marginBottom: 10, fontSize: 13 }}><BookOpen size={16} style={{marginRight:6}} /> Last Week Overview</div>
                          <div style={{ fontSize: 13, color: 'var(--text-primary)', marginBottom: 6 }}><strong>Topics:</strong> {formatTopics(r.topics_covered) || 'Not specified'}</div>
                          <div style={{ fontSize: 13, marginBottom: 6, color: r.is_on_schedule ? 'var(--status-success-text)' : 'var(--status-error-text)', fontWeight: 600 }}>
                            {r.is_on_schedule ? <><CheckCircle size={14} style={{ display: 'inline', verticalAlign: 'text-bottom' }} /> On schedule</> : <><AlertTriangle size={14} style={{ display: 'inline', verticalAlign: 'text-bottom' }} /> Behind schedule</>}
                          </div>
                          {r.challenges && <div style={{ fontSize: 13, color: 'var(--text-muted)' }}><strong>Challenges:</strong> {r.challenges}</div>}
                        </div>

                        {['cet', 'neet', 'jee'].map(sec => {
                          if (r[`skip_${sec}`]) return (
                            <div key={sec} style={{ ...s.detailBox('#9CA3AF'), marginTop: 10 }}>
                              <div style={{ fontWeight: 700, fontSize: 13, color: '#6B7280' }}>{sec.toUpperCase()} — Skipped by this teacher</div>
                            </div>
                          );
                          const qs = r[`${sec}_questions`] || [];
                          const ts = r[`${sec}_tests`] || [];
                          const ds = r[`${sec}_doubt`] || [];
                          const accent = sec === 'cet' ? '#2563EB' : sec === 'neet' ? '#7C3AED' : 'var(--status-warning)';
                          return (
                            <div key={sec} style={{ ...s.detailBox(accent), marginTop: 10 }}>
                              <div style={{ fontWeight: 700, fontSize: 13, color: accent, marginBottom: 10 }}>{sec.toUpperCase()} Section</div>
                              {r[`${sec}_book`] && <div style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 10 }}><BookOpen size={14} style={{marginRight:4}} /> <strong>Book:</strong> {r[`${sec}_book`]}</div>}
                              {[['Questions Done', qs, 'questions'], ['Tests Conducted', ts, 'tests'], ['Doubt Classes', ds, 'classes']].map(([label, rows, unit]) =>
                                rows.length > 0 ? (
                                  <div key={label} style={{ marginBottom: 8 }}>
                                    <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', marginBottom: 6, textTransform: 'uppercase', letterSpacing: '0.04em' }}>{label}</div>
                                    {rows.map((row, i) => (
                                      <div key={i} style={{ display: 'flex', justifyContent: 'space-between', padding: '5px 0', borderBottom: `1px solid ${'var(--bg-secondary)'}`, fontSize: 13 }}>
                                        <span style={{ color: 'var(--text-primary)' }}>{row.class_name}</span>
                                        <span style={{ color: accent, fontWeight: 700 }}>{row.count} {unit}</span>
                                      </div>
                                    ))}
                                  </div>
                                ) : null
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            ))}
          </>
        )}

        {/* ══ TAB 3: TEACHER PROFILES ══ */}
        {activeTab === 'teachers' && (
          <>
            <div style={{ ...s.card, marginBottom: 20 }}>
              <div style={s.label}>Search Teachers</div>
              <input type="text" style={s.input} placeholder="Name or email..." value={profileSearch} onChange={e => setProfileSearch(e.target.value)} />
            </div>

            {profilesLoading ? (
              <div style={{ padding: 40, textAlign: 'center', color: 'var(--text-muted)' }}>Loading teacher profiles...</div>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 320px), 1fr))', gap: 16 }}>
                {filteredProfiles.map((t, i) => {
                  const totalReports = t.weekly_reports?.length || 0;
                  const submittedReports = t.weekly_reports?.filter(r => r.status === 'submitted').length || 0;
                  const initials = (t.name || 'T').split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase();
                  return (
                    <div key={t.id} style={{ ...s.card, marginBottom: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginBottom: 16 }}>
                        <div style={{
                          width: 48, height: 48, borderRadius: 12,
                          background: `linear-gradient(135deg, ${'var(--navy-800)'}, ${'var(--navy-600)'})`,
                          display: 'flex', alignItems: 'center', justifyContent: 'center',
                          color: 'var(--bg-primary)', fontWeight: 800, fontSize: 18, flexShrink: 0,
                        }}>{initials}</div>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontWeight: 700, fontSize: 15, color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{t.name}</div>
                          <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{t.email}</div>
                        </div>
                      </div>
                      <div style={s.divider} />
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10, marginTop: 14 }}>
                        {[
                          { label: 'Total', value: totalReports, color: 'var(--navy-600)' },
                          { label: 'Submitted', value: submittedReports, color: 'var(--status-success)' },
                          { label: 'Drafts', value: totalReports - submittedReports, color: 'var(--status-warning)' },
                        ].map(stat => (
                          <div key={stat.label} style={{ textAlign: 'center', background: 'var(--bg-primary)', borderRadius: 8, padding: '10px 4px', border: `1px solid ${'var(--border)'}` }}>
                            <div style={{ fontSize: 20, fontWeight: 800, color: stat.color }}>{stat.value}</div>
                            <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2, fontWeight: 600 }}>{stat.label}</div>
                          </div>
                        ))}
                      </div>
                      {t.phone && (
                        <div style={{ marginTop: 14, fontSize: 13, color: 'var(--text-muted)' }}><Phone size={14} style={{marginRight:4}} /> {t.phone}</div>
                      )}
                    </div>
                  );
                })}
                {filteredProfiles.length === 0 && (
                  <div style={{ gridColumn: '1 / -1', padding: 40, textAlign: 'center', color: 'var(--text-muted)' }}>No teachers found.</div>
                )}
              </div>
            )}
          </>
        )}

        {/* ══ TAB 4: ANNOUNCEMENTS ══ */}
        {activeTab === 'announcements' && (
          <>
            {/* Compose */}
            <div style={s.card}>
              <div style={{ fontWeight: 700, fontSize: 15, color: 'var(--navy-700)', marginBottom: 16 }}><Megaphone size={16} style={{marginRight: 6}} /> Post New Announcement</div>
              <div style={{ marginBottom: 14 }}>
                <div style={s.label}>Title</div>
                <input type="text" style={s.input} placeholder="e.g. Staff meeting tomorrow" value={newAnnTitle} onChange={e => setNewAnnTitle(e.target.value)} />
              </div>
              <div style={{ marginBottom: 14 }}>
                <div style={s.label}>Message (optional)</div>
                <textarea style={{ ...s.input, minHeight: 90, resize: 'vertical' }} placeholder="Type your announcement here..." value={newAnnBody} onChange={e => setNewAnnBody(e.target.value)} />
              </div>
              <button style={{ ...s.primaryBtn, opacity: annPosting ? 0.6 : 1 }} disabled={annPosting} onClick={postAnnouncement}>
                {annPosting ? <><Loader size={16} style={{marginRight:6}} /> Posting...</> : <><Send size={16} style={{marginRight:6}} /> Broadcast to All Teachers</>}
              </button>
            </div>

            {/* List */}
            {annLoading ? (
              <div style={{ padding: 40, textAlign: 'center', color: 'var(--text-muted)' }}>Loading announcements...</div>
            ) : announcements.length === 0 ? (
              <div style={{ ...s.card, textAlign: 'center', padding: 48, color: 'var(--text-muted)' }}>
                No announcements yet. Post one above and all teachers will see it on their dashboard!
              </div>
            ) : (
              announcements.map(a => (
                <div key={a.id} style={{ ...s.card, borderLeft: `4px solid ${'var(--navy-500)'}` }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
                    <div style={{ flex: 1 }}>
                      <div style={{ fontWeight: 700, fontSize: 15, color: 'var(--text-primary)', marginBottom: 4 }}>{a.title}</div>
                      {a.body && <div style={{ fontSize: 14, color: 'var(--text-muted)', lineHeight: 1.7, whiteSpace: 'pre-wrap' }}>{a.body}</div>}
                      <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 10 }}>
                        Posted by {a.posted_by} · {new Date(a.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                      </div>
                    </div>
                    <button
                      style={{ ...s.ghostBtn, color: 'var(--status-error-text)', borderColor: '#FECACA', background: '#FEF2F2', fontSize: 11 }}
                      onClick={() => deleteAnnouncement(a.id)}
                    >
                      <><Trash2 size={14} style={{marginRight:4}} /> Delete</>
                    </button>
                  </div>
                </div>
              ))
            )}
          </>
        )}

        {/* ══ TAB 5: MEETINGS ══ */}
        {activeTab === 'meetings' && (
          <>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
              <h2 style={{ fontSize: 18, fontWeight: 700, color: 'var(--navy-700)' }}>Scheduled Meetings</h2>
              <button style={s.primaryBtn} onClick={openNewMeetingModal}><Plus size={16} /> New Meeting</button>
            </div>
            
            {meetingsLoading ? (
              <div style={{ padding: 40, textAlign: 'center', color: 'var(--text-muted)' }}>Loading meetings...</div>
            ) : meetings.length === 0 ? (
              <div style={{ ...s.card, textAlign: 'center', padding: 48, color: 'var(--text-muted)' }}>
                No meetings scheduled.
              </div>
            ) : (
              <div style={{ display: 'grid', gap: 16 }}>
                {meetings.map(m => (
                  <div key={m.id} style={{ ...s.card, opacity: m.status === 'cancelled' ? 0.6 : 1, borderLeft: `4px solid ${m.status === 'cancelled' ? '#9CA3AF' : 'var(--navy-500)'}`, marginBottom: 0 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                          <span style={{ fontWeight: 700, fontSize: 16, color: 'var(--text-primary)' }}>{m.title}</span>
                          {m.status === 'cancelled' && <span style={s.badge('missing')}>Cancelled</span>}
                        </div>
                        <div style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 8 }}>
                          <Calendar size={14} style={{ display: 'inline', verticalAlign: 'text-bottom' }} /> {m.meeting_date} · {(m.start_time || '').substring(0, 5)} - {(m.end_time || '').substring(0, 5)}
                        </div>
                        <div style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 8 }}>
                          <Video size={14} style={{ display: 'inline', verticalAlign: 'text-bottom' }} /> {m.location || 'No location set'}
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                          Target: {m.audience_type === 'all_staff' ? 'All Staff' : m.audience_type === 'department' ? `Dept: ${m.department}` : 'Individuals'}
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: 8 }}>
                        <button style={s.ghostBtn} onClick={() => openEditMeetingModal(m)}><FileEdit size={14} /> Edit</button>
                        <button style={{...s.ghostBtn, color: m.status === 'scheduled' ? 'var(--status-error-text)' : 'var(--status-success-text)'}} onClick={() => toggleCancelMeeting(m)}>
                          {m.status === 'scheduled' ? <><XCircle size={14} /> Cancel</> : <><CheckCircle size={14} /> Restore</>}
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}

      <Modal
        isOpen={showMeetingModal}
        onClose={() => setShowMeetingModal(false)}
        title={editingMeeting ? 'Edit Meeting' : 'New Meeting'}
        maxWidth={500}
        padding={24}
      >
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div>
                <label style={s.label}>Title</label>
                <input style={s.input} value={meetTitle} onChange={e => setMeetTitle(e.target.value)} />
              </div>
              <div style={{ display: 'flex', gap: 12 }}>
                <div style={{ flex: 1 }}>
                  <label style={s.label}>Date</label>
                  <input type="date" style={s.input} value={meetDate} onChange={e => setMeetDate(e.target.value)} />
                </div>
                <div style={{ flex: 1 }}>
                  <label style={s.label}>Start Time</label>
                  <input type="time" style={s.input} value={meetStart} onChange={e => setMeetStart(e.target.value)} />
                </div>
                <div style={{ flex: 1 }}>
                  <label style={s.label}>End Time</label>
                  <input type="time" style={s.input} value={meetEnd} onChange={e => setMeetEnd(e.target.value)} />
                </div>
              </div>
              <div>
                <label style={s.label}>Location / Link</label>
                <input style={s.input} value={meetLoc} onChange={e => setMeetLoc(e.target.value)} />
              </div>
              <div>
                <label style={s.label}>Audience Type</label>
                <select style={s.input} value={meetAudience} onChange={e => setMeetAudience(e.target.value)}>
                  <option value="all_staff">All Staff</option>
                  <option value="department">Specific Department</option>
                  <option value="individual">Specific Individuals</option>
                </select>
              </div>
              {meetAudience === 'department' && (
                <div>
                  <label style={s.label}>Department</label>
                  <input style={s.input} placeholder="e.g. Science" value={meetDept} onChange={e => setMeetDept(e.target.value)} />
                </div>
              )}
              {meetAudience === 'individual' && (
                <div>
                  <label style={s.label}>Select Teachers</label>
                  <div style={{ maxHeight: 150, overflowY: 'auto', border: `1px solid ${'var(--border)'}`, borderRadius: 8, padding: 8, background: '#fff' }}>
                    {profilesData.map(t => (
                      <label key={t.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: 4, cursor: 'pointer' }}>
                        <input type="checkbox" checked={meetAttendees.includes(t.id)} onChange={e => {
                          if (e.target.checked) setMeetAttendees(prev => [...prev, t.id]);
                          else setMeetAttendees(prev => prev.filter(id => id !== t.id));
                        }} />
                        <span style={{ fontSize: 13 }}>{t.name}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}
              <div>
                <label style={s.label}>Agenda / Description</label>
                <textarea style={{...s.input, minHeight: 80, resize: 'vertical'}} value={meetDesc} onChange={e => setMeetDesc(e.target.value)} />
              </div>
            </div>
            
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 12, marginTop: 24 }}>
              <button type="button" style={s.ghostBtn} onClick={() => setShowMeetingModal(false)}>Cancel</button>
              <button type="button" style={s.primaryBtn} onClick={saveMeeting} disabled={meetSaving}>
                {meetSaving ? 'Saving...' : 'Save Meeting'}
              </button>
            </div>
      </Modal>

        {/* ══ TAB: ATTENDANCE ══ */}
        {activeTab === 'attendance' && (() => {
          const todayIso = formatDateISO(new Date());
          const classOptions = [...new Set(
            attSessions
              .filter(ses => !attStreamFilter || ses.stream === attStreamFilter)
              .map(ses => ses.class)
              .filter(Boolean)
          )].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

          const filtered = attSessions.filter(ses => {
            if (attDateFilter && ses.date !== attDateFilter) return false;
            if (attStreamFilter && ses.stream !== attStreamFilter) return false;
            if (attClassFilter && ses.class !== attClassFilter) return false;
            return true;
          });

          const absentees = extractAbsenteesFromSessions(attSessions, {
            date: attDateFilter,
            stream: attStreamFilter,
            cls: attClassFilter,
            statusFilter: attStatusFilter,
            search: attSearchTerm,
          });
          const absentOnlyCount = extractAbsenteesFromSessions(attSessions, {
            date: attDateFilter,
            stream: attStreamFilter,
            cls: attClassFilter,
            statusFilter: 'Absent',
          }).length;
          const leaveOnlyCount = extractAbsenteesFromSessions(attSessions, {
            date: attDateFilter,
            stream: attStreamFilter,
            cls: attClassFilter,
            statusFilter: 'Leave',
          }).length;

          return (
            <>
              <div style={{...s.card, display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'flex-end'}}>
                <div style={{flex: 1, minWidth: 165}}>
                  <label htmlFor="att-date-filter" style={{...s.label, display: 'block'}}>Filter by Date</label>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <input
                      id="att-date-filter"
                      type="date"
                      style={{...s.input, flex: 1}}
                      value={attDateFilter}
                      onChange={e => setAttDateFilter(e.target.value)}
                    />
                    <button
                      type="button"
                      onClick={() => setAttDateFilter(attDateFilter ? '' : todayIso)}
                      style={{
                        background: 'var(--bg-surface-hover)',
                        border: '1px solid var(--border)',
                        borderRadius: 'var(--radius-md)',
                        padding: '0 10px',
                        fontSize: 12,
                        fontWeight: 600,
                        color: 'var(--navy-700)',
                        cursor: 'pointer',
                        whiteSpace: 'nowrap',
                      }}
                      title={attDateFilter ? 'Show all dates' : 'Reset filter to today'}
                    >
                      {attDateFilter ? 'All Dates' : 'Today'}
                    </button>
                  </div>
                </div>
                <div style={{flex: 1, minWidth: 140}}>
                  <label htmlFor="att-stream-filter" style={{...s.label, display: 'block'}}>Filter by Stream</label>
                  <select
                    id="att-stream-filter"
                    style={s.input}
                    value={attStreamFilter}
                    onChange={e => { setAttStreamFilter(e.target.value); setAttClassFilter(''); }}
                  >
                    <option value="">All Streams</option>
                    <option value="Science">Science</option>
                    <option value="Commerce">Commerce</option>
                  </select>
                </div>
                <div style={{flex: 1, minWidth: 140}}>
                  <label htmlFor="att-class-filter" style={{...s.label, display: 'block'}}>Filter by Class</label>
                  <select
                    id="att-class-filter"
                    style={s.input}
                    value={attClassFilter}
                    onChange={e => setAttClassFilter(e.target.value)}
                  >
                    <option value="">All Classes</option>
                    {classOptions.map(cls => (
                      <option key={cls} value={cls}>{cls}</option>
                    ))}
                  </select>
                </div>
                <button type="button" style={s.primaryBtn} onClick={fetchAttendanceSessions}>Refresh</button>
                <button
                  type="button"
                  style={{ ...s.primaryBtn, background: 'var(--maroon-900, #731313)', color: '#fff', fontWeight: 700 }}
                  onClick={() => navigate(`/attendance?date=${attDateFilter || todayIso}&stream=${attStreamFilter || 'Science'}${attClassFilter ? `&class=${encodeURIComponent(attClassFilter)}` : ''}`)}
                >
                  <PenLine size={14} style={{ marginRight: 6 }} /> Take / Edit Attendance
                </button>
                <button
                  type="button"
                  style={{ ...s.primaryBtn, background: 'var(--color-gold-500, #c9a227)', color: '#0b1f3a', fontWeight: 700 }}
                  onClick={handleTriggerAbsenceSms}
                >
                  <Send size={14} /> Send Absence SMS to Parents
                </button>
              </div>

              {attLoading ? (
                <Spinner label="Loading attendance sessions..." />
              ) : (
                <>
                  {/* ── Absentees List Card ── */}
                  <div className="card" style={{ padding: 0, overflow: 'hidden', marginBottom: 20 }}>
                    <div style={{
                      padding: '14px 18px',
                      borderBottom: '1px solid var(--border)',
                      display: 'flex',
                      flexWrap: 'wrap',
                      gap: 12,
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      background: '#FFFBFB',
                    }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                        <UserX size={18} color="#991B1B" />
                        <h3 style={{ margin: 0, fontSize: 15, fontWeight: 700, color: 'var(--navy-900)' }}>
                          Absentees List ({absentees.length})
                        </h3>
                        <span style={{ ...s.badge('missing'), fontSize: 12 }}>
                          Absent: {absentOnlyCount}
                        </span>
                        <span style={{ ...s.badge('draft'), fontSize: 12 }}>
                          On Leave: {leaveOnlyCount}
                        </span>
                      </div>

                      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
                        <select
                          aria-label="Filter absentee status"
                          style={{...s.input, width: 'auto', minWidth: 145, padding: '6px 10px', fontSize: 13}}
                          value={attStatusFilter}
                          onChange={e => setAttStatusFilter(e.target.value)}
                        >
                          <option value="Absent">Absent Only</option>
                          <option value="Absent_Leave">Absent & Leave</option>
                          <option value="Leave">Leave Only</option>
                        </select>

                        <div style={{ position: 'relative', minWidth: 210 }}>
                          <Search size={14} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)', pointerEvents: 'none' }} />
                          <input
                            type="search"
                            aria-label="Search absentees"
                            placeholder="Search student, roll no, class..."
                            style={{...s.input, paddingLeft: 30, paddingTop: 6, paddingBottom: 6, fontSize: 13}}
                            value={attSearchTerm}
                            onChange={e => setAttSearchTerm(e.target.value)}
                          />
                        </div>

                        <button
                          type="button"
                          onClick={() => handleExportAbsenteesCsv(absentees)}
                          disabled={absentees.length === 0}
                          style={{
                            background: 'var(--bg-surface)',
                            border: '1px solid var(--border)',
                            borderRadius: 'var(--radius-md)',
                            padding: '7px 12px',
                            fontSize: 12,
                            fontWeight: 600,
                            color: absentees.length === 0 ? 'var(--text-muted)' : 'var(--navy-900)',
                            cursor: absentees.length === 0 ? 'not-allowed' : 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 6,
                          }}
                        >
                          <Download size={13} /> Export CSV
                        </button>
                      </div>
                    </div>

                    {absentees.length === 0 ? (
                      <div style={{ textAlign: 'center', padding: '28px 20px', color: 'var(--text-muted)', fontSize: 14 }}>
                        {filtered.length === 0
                          ? 'No attendance sessions recorded for the selected date/filters yet.'
                          : 'No students match the selected absentee filter.'}
                      </div>
                    ) : (
                      <div className="table-responsive">
                        <table className="table">
                          <thead>
                            <tr>
                              <th style={s.th}>Roll No</th>
                              <th style={s.th}>Student Name</th>
                              <th style={s.th}>Class / Batch</th>
                              <th style={s.th}>Date</th>
                              <th style={s.th}>Status</th>
                              <th style={s.th}>Parent Phone</th>
                              <th style={s.th}>Remarks</th>
                              <th style={{...s.th, textAlign: 'right'}}>Action</th>
                            </tr>
                          </thead>
                          <tbody>
                            {absentees.map(row => (
                              <tr key={row.id}>
                                <td style={{...s.td, fontWeight: 700, color: 'var(--navy-900)'}}>{row.rollNumber}</td>
                                <td style={s.td}>
                                  {row.studentId ? (
                                    <Link
                                      to={`/student/${row.studentId}`}
                                      style={{ fontWeight: 600, color: 'var(--navy-900)', textDecoration: 'underline', textUnderlineOffset: 2 }}
                                    >
                                      {row.studentName}
                                    </Link>
                                  ) : (
                                    <span style={{ fontWeight: 600 }}>{row.studentName}</span>
                                  )}
                                </td>
                                <td style={s.td}>{row.stream} · {row.year} · <strong>{row.className}</strong></td>
                                <td style={s.td}>{row.date}</td>
                                <td style={s.td}>
                                  <span style={s.badge(row.status === 'Leave' ? 'draft' : 'missing')}>
                                    {row.status}
                                  </span>
                                </td>
                                <td style={s.td}>
                                  {row.parentPhone ? (
                                    <a href={`tel:${row.parentPhone}`} style={{ color: 'var(--navy-700)', fontWeight: 500, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                                      <Phone size={12} /> {row.parentPhone}
                                    </a>
                                  ) : '—'}
                                </td>
                                <td style={{...s.td, color: 'var(--text-muted)', fontSize: 13}}>{row.remarks || '—'}</td>
                                <td style={{...s.td, textAlign: 'right'}}>
                                  <button
                                    type="button"
                                    onClick={() => navigate(`/attendance?stream=${row.stream}&year=${row.year}&class=${encodeURIComponent(row.className)}&date=${row.date}&edit=true`)}
                                    style={{
                                      background: 'var(--bg-surface-hover)',
                                      border: '1px solid var(--border)',
                                      padding: '5px 10px',
                                      borderRadius: 'var(--radius-md)',
                                      fontSize: 12,
                                      fontWeight: 600,
                                      cursor: 'pointer',
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: 5,
                                      color: 'var(--maroon-900, #731313)'
                                    }}
                                  >
                                    <PenLine size={12} /> Edit Session
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>

                  {/* ── Class Sessions Summary Table ── */}
                  {filtered.length === 0 ? (
                    <div className="card" style={{ textAlign: 'center', padding: 40, color: 'var(--text-muted)' }}>
                      No attendance records found for the selected filters.
                    </div>
                  ) : (
                    <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
                      <div style={{ padding: '12px 18px', borderBottom: '1px solid var(--border)', fontWeight: 700, fontSize: 14, color: 'var(--navy-900)' }}>
                        Class Attendance Sessions ({filtered.length})
                      </div>
                      <div className="table-responsive">
                      <table className="table">
                        <thead>
                          <tr>
                            <th style={s.th}>Date</th>
                            <th style={s.th}>Stream</th>
                            <th style={s.th}>Year</th>
                            <th style={s.th}>Class</th>
                            <th style={s.th}>Total</th>
                            <th style={s.th}>Present</th>
                            <th style={s.th}>Absent</th>
                            <th style={s.th}>Leave</th>
                            <th style={s.th}>%</th>
                            <th style={{...s.th, textAlign: 'right'}}>Action</th>
                          </tr>
                        </thead>
                        <tbody>
                          {filtered.map(ses => {
                            const records = ses.attendance_records || [];
                            const totalStudents = records.length;
                            const stats = calculateAttendanceStats(records);
                            const pct = stats.percentage;
                            return (
                              <tr key={ses.id}>
                                <td style={s.td}>{ses.date}</td>
                                <td style={s.td}>{ses.stream}</td>
                                <td style={s.td}>{ses.year}</td>
                                <td style={s.td}><strong>{ses.class}</strong></td>
                                <td style={s.td}>{totalStudents}</td>
                                <td style={{...s.td, color: 'var(--status-success)', fontWeight: 600}}>{stats.presentCount}</td>
                                <td style={{...s.td, color: 'var(--status-error)', fontWeight: 600}}>{stats.absentCount}</td>
                                <td style={{...s.td, color: '#B45309', fontWeight: 600}}>{stats.leaveCount}</td>
                                <td style={s.td}>
                                  <span style={{
                                    ...s.badge(pct === null ? 'draft' : pct >= 75 ? 'submitted' : pct >= 50 ? 'draft' : 'missing'),
                                  }}>{stats.displayPercentage}</span>
                                </td>
                                <td style={{...s.td, textAlign: 'right'}}>
                                  <button
                                    type="button"
                                    onClick={() => navigate(`/attendance?stream=${ses.stream}&year=${ses.year}&class=${encodeURIComponent(ses.class)}&date=${ses.date}&edit=true`)}
                                    style={{
                                      background: 'var(--bg-surface-hover)',
                                      border: '1px solid var(--border)',
                                      padding: '5px 12px',
                                      borderRadius: 'var(--radius-md)',
                                      fontSize: 12,
                                      fontWeight: 600,
                                      cursor: 'pointer',
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: 6,
                                      color: 'var(--maroon-900, #731313)'
                                    }}
                                    title="Edit this session's attendance"
                                  >
                                    <PenLine size={13} /> Edit Attendance
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                      </div>
                    </div>
                  )}
                </>
              )}
            </>
          );
        })()}

        {/* ══ TAB: TESTS ══ */}
        {activeTab === 'tests' && (
          <>
            <div className="card" style={{ display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'flex-end', marginBottom: 20 }}>
              <div style={{flex: 1, minWidth: 160}}>
                <div style={s.label}>Filter by Stream</div>
                <select className="input" value={testsStreamFilter} onChange={e => setTestsStreamFilter(e.target.value)}>
                  <option value="">All Streams</option>
                  <option value="Science">Science</option>
                  <option value="Commerce">Commerce</option>
                </select>
              </div>
              <button type="button" className="btn btn-primary" onClick={fetchAdminTests}>Refresh</button>
            </div>

            {testsLoading ? (
              <Spinner label="Loading tests..." />
            ) : (() => {
              const filtered = adminTests.filter(t => {
                if (testsStreamFilter && t.stream !== testsStreamFilter) return false;
                return true;
              });
              return filtered.length === 0 ? (
                <div className="card" style={{ textAlign: 'center', padding: 40, color: 'var(--text-muted)' }}>
                  No tests created yet.
                </div>
              ) : (
                <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
                  <div className="table-responsive">
                  <table className="table">
                    <thead>
                      <tr>
                        <th style={s.th}>Test Name</th>
                        <th style={s.th}>Stream</th>
                        <th style={s.th}>Year</th>
                        <th style={s.th}>Class</th>
                        <th style={s.th}>Subjects</th>
                        <th style={s.th}>Created</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filtered.map(t => (
                        <tr key={t.id}>
                          <td style={{...s.td, fontWeight: 600}}>{t.name}</td>
                          <td style={s.td}>{t.stream}</td>
                          <td style={s.td}>{t.year}</td>
                          <td style={s.td}><strong>{t.class}</strong></td>
                          <td style={s.td}>
                            {(t.subjects || []).map((sub, i) => (
                              <span key={i} style={{
                                display: 'inline-block', padding: '2px 8px', borderRadius: 6,
                                background: 'var(--bg-surface-hover)', color: 'var(--navy-700)',
                                fontSize: 12, fontWeight: 500, marginRight: 6, marginBottom: 4,
                                border: '1px solid var(--border)',
                              }}>
                                {sub.name} ({sub.maxMarks})
                              </span>
                            ))}
                          </td>
                          <td style={{...s.td, color: 'var(--text-muted)', fontSize: 13}}>
                            {new Date(t.created_at).toLocaleDateString('en-IN', {day: 'numeric', month: 'short', year: 'numeric'})}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  </div>
                </div>
              );
            })()}
          </>
        )}

      <NotifyTeacherModal isOpen={showNotifyModal} onClose={() => setShowNotifyModal(false)} />
      </div>
    </Layout>
  );
}

