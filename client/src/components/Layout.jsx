import { useState, useEffect, useRef } from 'react';
import { NavLink, useNavigate, useLocation, Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../api/supabase';
import { getReportByDate } from '../api/reportService';
import { isSaturdayDate } from '../utils/reportAggregation';
import { formatDateISO } from '../utils/week';
import { formatRoleLabel } from '../utils/roleUtils';
import { Modal } from './Modal';
import toast from 'react-hot-toast';
import {
  LayoutDashboard,
  GraduationCap,
  Users,
  Settings,
  HelpCircle,
  LogOut,
  Bell,
  ChevronDown,
  BookOpen,
  Calendar,
  CheckSquare,
  ClipboardList,
  Video,
  Bus,
  UserCheck,
  Shield,
  CheckCircle,
  Clock,
  ExternalLink,
  X,
  Menu,
  FileText
} from 'lucide-react';
import '../layout.css';

let cachedAnnRows = null;
let cachedAnnAt = 0;

export default function Layout({ children }) {
  const { user, profile, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  
  const [showNotifMenu, setShowNotifMenu] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const bellButtonRef = useRef(null);
  const notifContainerRef = useRef(null);
  // ponytail: native offline state + force teacher profile completion in 1 file (YAGNI on complex onboarding wizards or network frameworks)
  const [isOffline, setIsOffline] = useState(typeof navigator !== 'undefined' && !navigator.onLine);
  const [saturdayReportMissing, setSaturdayReportMissing] = useState(false);
  const [showSaturdayPopup, setShowSaturdayPopup] = useState(false);
  const todayIso = formatDateISO(new Date());
  const isSaturday = isSaturdayDate(todayIso);

  useEffect(() => {
    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  useEffect(() => {
    fetchNotifications();
  }, [user?.id]);

  useEffect(() => {
    let active = true;
    async function checkSaturdayReport() {
      if (!user?.id || profile?.role !== 'teacher' || !isSaturday) {
        if (active) {
          setSaturdayReportMissing(false);
          setShowSaturdayPopup(false);
        }
        return;
      }
      try {
        const rep = await getReportByDate(user.id, todayIso);
        if (!active) return;
        const missing = !rep || rep.status !== 'submitted';
        setSaturdayReportMissing(missing);
        setShowSaturdayPopup(missing && !location.pathname.startsWith('/report'));
      } catch {
        // Non-blocking fallback
      }
    }
    checkSaturdayReport();
    return () => { active = false; };
  }, [user?.id, profile?.role, isSaturday, todayIso, location.pathname]);

  function getReadNotifIds() {
    try {
      const raw = localStorage.getItem(`bgs_read_notifs_${user?.id || 'anon'}`);
      const parsed = raw ? JSON.parse(raw) : [];
      return new Set(Array.isArray(parsed) ? parsed.map(String) : []);
    } catch {
      return new Set();
    }
  }

  function saveReadNotifIds(idsSet) {
    try {
      localStorage.setItem(`bgs_read_notifs_${user?.id || 'anon'}`, JSON.stringify(Array.from(idsSet)));
    } catch {
      // Ignore storage quota errors
    }
  }

  useEffect(() => {
    if (!showNotifMenu) return undefined;

    function handleOutsideClick(event) {
      if (notifContainerRef.current && !notifContainerRef.current.contains(event.target)) {
        setShowNotifMenu(false);
      }
    }

    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        setShowNotifMenu(false);
        bellButtonRef.current?.focus();
      }
    }

    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [showNotifMenu]);

  async function fetchNotifications() {
    try {
      const now = Date.now();
      let ann = cachedAnnRows && now - cachedAnnAt < 60000 ? cachedAnnRows : null;
      if (!ann) {
        const { data } = await supabase
          .from('announcements')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(6);
        ann = data || [];
        cachedAnnRows = ann;
        cachedAnnAt = now;
      }

      const readIds = getReadNotifIds();
      const baseList = (ann && ann.length > 0)
        ? ann.map(a => ({
            id: String(a.id),
            title: a.title || 'New Institutional Announcement',
            message: a.body || 'Please review updated academic schedules.',
            time: a.created_at ? new Date(a.created_at).toLocaleDateString() : 'Today',
            type: 'announcement'
          }))
        : [
            { id: 'default-1', title: 'College Prayer Schedule', message: 'Prayer period (9:30 – 9:45 AM) is established across all timetables.', time: 'Today', type: 'schedule' },
            { id: 'default-2', title: 'Academic Marks Protection', message: 'System Update: Mark entry is now strictly locked to authorized teaching faculty.', time: 'Yesterday', type: 'security' },
            { id: 'default-3', title: 'Free Period Detection Live', message: 'Automated free faculty discovery tool is now active on dashboard.', time: '2 days ago', type: 'feature' }
          ];

      const hydrated = baseList.map(n => ({
        ...n,
        read: readIds.has(String(n.id))
      }));
      setNotifications(hydrated);
      setUnreadCount(hydrated.filter(n => !n.read).length);
    } catch (e) {
      console.error(e);
    }
  }

  function markAllRead() {
    const readIds = getReadNotifIds();
    notifications.forEach(n => readIds.add(String(n.id)));
    saveReadNotifIds(readIds);
    setNotifications(prev => prev.map(n => ({ ...n, read: true })));
    setUnreadCount(0);
  }

  async function handleLogout() {
    await logout();
    navigate('/login');
  }

  const name = profile?.name || user?.user_metadata?.full_name || 'Admin User';
  const roleDisplay = formatRoleLabel(profile?.role);
  const avatarUrl = user?.user_metadata?.avatar_url || null;

  if (isOffline && !location.pathname.startsWith('/attendance')) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', background: '#0B0F19', color: '#F8FAFC', padding: 24, textAlign: 'center' }}>
        <div style={{ marginBottom: 24 }}>
          <img src="/no-network.png" alt="Offline Meme" style={{ width: 220, maxWidth: '100%', borderRadius: 16, border: '4px solid rgba(255,255,255,0.1)' }} />
        </div>
        <h1 style={{ fontSize: 32, fontWeight: 800, marginBottom: 12 }}>No Network Connection</h1>
        <p style={{ color: '#94A3B8', maxWidth: 440, marginBottom: 28, fontSize: '1.05rem', lineHeight: 1.6 }}>
          You appear to be offline. Please verify your internet connection or Wi-Fi settings to access the BGS Institutional Server.
        </p>
        <button 
          onClick={() => window.location.reload()} 
          style={{ background: '#3B82F6', color: '#fff', border: 'none', padding: '14px 32px', borderRadius: 12, fontSize: '1.05rem', fontWeight: 700, cursor: 'pointer', boxShadow: '0 4px 18px rgba(59, 130, 246, 0.4)', transition: 'transform 0.2s' }}
        >
          Retry Connection
        </button>
      </div>
    );
  }

  return (
    <div className="app-layout">
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>
      {/* Mobile Sidebar Overlay */}
      <div className={`sidebar-overlay ${sidebarOpen ? 'open' : ''}`} aria-hidden="true" onClick={() => setSidebarOpen(false)} />

      {/* Left Sidebar */}
      <aside className={`sidebar ${sidebarOpen ? 'open' : ''}`} onClick={() => { if (window.innerWidth <= 1024) setSidebarOpen(false); }}>
        <div className="sidebar-header" style={{ position: 'relative' }}>
          {sidebarOpen && (
            <button
              type="button"
              aria-label="Close navigation menu"
              onClick={(e) => { e.stopPropagation(); setSidebarOpen(false); }}
              style={{ position: 'absolute', top: 10, right: 10, background: 'rgba(255,255,255,0.15)', border: 'none', color: '#fff', padding: '6px', borderRadius: '50%', cursor: 'pointer', display: 'flex' }}
            >
              <X size={18} />
            </button>
          )}
          <div style={{ width: '68px', height: '68px', margin: '0 auto 12px auto', borderRadius: '50%', overflow: 'hidden', background: '#ffffff', border: '2px solid rgba(255, 255, 255, 0.25)', boxShadow: '0 4px 12px rgba(0,0,0,0.3)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '4px' }}>
            <img src="/Logo-removebg-preview.png" alt="BGS Logo" style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
          </div>
          <div className="sidebar-title">BGS PU College Sidlaghatta</div>
          <div className="sidebar-subtitle">{profile?.role === 'admin' ? 'Admin Portal' : 'Teachers Portal'}</div>
        </div>

        <nav className="sidebar-menu">
          {profile?.role === 'admin' ? (
            <>
              <div className="sidebar-menu-label">Admin Menu</div>
              <NavLink to="/admin" end className={({ isActive }) => `sidebar-item ${isActive ? 'active' : ''}`}>
                <LayoutDashboard size={20} /> Admin Portal
              </NavLink>
              <NavLink to="/students" className={({ isActive }) => `sidebar-item ${isActive ? 'active' : ''}`}>
                <Users size={20} /> Students
              </NavLink>
              <NavLink to="/attendance" className={({ isActive }) => `sidebar-item ${isActive ? 'active' : ''}`}>
                <UserCheck size={20} /> Class Attendance
              </NavLink>
              <NavLink to="/admin/attendance" className={({ isActive }) => `sidebar-item ${isActive ? 'active' : ''}`}>
                <Clock size={20} /> Biometric Logs
              </NavLink>
              <NavLink to="/academic" className={({ isActive }) => `sidebar-item ${isActive ? 'active' : ''}`}>
                <BookOpen size={20} /> Academic
              </NavLink>
              <NavLink to="/admin/timetable" className={({ isActive }) => `sidebar-item ${isActive ? 'active' : ''}`}>
                <Calendar size={20} /> Timetable
              </NavLink>
              <NavLink to="/personnel" className={({ isActive }) => `sidebar-item ${isActive ? 'active' : ''}`}>
                <Users size={20} /> Personnel
              </NavLink>
              <NavLink to="/free-teachers" className={({ isActive }) => `sidebar-item ${isActive ? 'active' : ''}`}>
                <UserCheck size={20} /> Free Teachers
              </NavLink>
              <NavLink to="/admin/tasks" className={({ isActive }) => `sidebar-item ${isActive ? 'active' : ''}`}>
                <CheckSquare size={20} /> Event Tasks
              </NavLink>
              <NavLink to="/marks" className={({ isActive }) => `sidebar-item ${isActive ? 'active' : ''}`}>
                <ClipboardList size={20} /> Test Marks
              </NavLink>
              <NavLink to="/admin/export" className={({ isActive }) => `sidebar-item ${isActive ? 'active' : ''}`}>
                <FileText size={20} /> Export Reports
              </NavLink>
            </>
          ) : (
            <>
              <div className="sidebar-menu-label">Teacher Portal</div>
              <NavLink to="/dashboard" className={({ isActive }) => `sidebar-item ${isActive ? 'active' : ''}`}>
                <LayoutDashboard size={20} /> Dashboard
              </NavLink>
              <NavLink to="/students" className={({ isActive }) => `sidebar-item ${isActive ? 'active' : ''}`}>
                <GraduationCap size={20} /> Student Reports
              </NavLink>
              <NavLink to="/marks" className={({ isActive }) => `sidebar-item ${isActive ? 'active' : ''}`}>
                <ClipboardList size={20} /> Mark Entry
              </NavLink>
              <NavLink to="/attendance" className={({ isActive }) => `sidebar-item ${isActive ? 'active' : ''}`}>
                <Users size={20} /> Attendance
              </NavLink>
              <NavLink to="/tasks" className={({ isActive }) => `sidebar-item ${isActive ? 'active' : ''}`}>
                <CheckSquare size={20} /> Event Tasks
              </NavLink>
              <NavLink to="/timetable" className={({ isActive }) => `sidebar-item ${isActive ? 'active' : ''}`}>
                <Calendar size={20} /> Timetable
              </NavLink>
              <NavLink to="/syllabus" className={({ isActive }) => `sidebar-item ${isActive ? 'active' : ''}`}>
                <BookOpen size={20} /> Syllabus Tracker
              </NavLink>
              <NavLink to="/meetings" className={({ isActive }) => `sidebar-item ${isActive ? 'active' : ''}`}>
                <Video size={20} /> Meetings
              </NavLink>
              <NavLink to="/report" className={({ isActive }) => `sidebar-item ${isActive ? 'active' : ''}`}>
                <FileText size={20} /> Daily Report
              </NavLink>
            </>
          )}

          <div className="sidebar-menu-label" style={{ marginTop: 18 }}>System</div>
          <NavLink to="/settings" className={({ isActive }) => `sidebar-item ${isActive ? 'active' : ''}`}>
            <Settings size={20} /> Settings
          </NavLink>
          <NavLink to="/privacy" className={({ isActive }) => `sidebar-item ${isActive ? 'active' : ''}`}>
            <Shield size={20} /> Privacy Policy
          </NavLink>
        </nav>

        <div className="sidebar-footer">
          <button className="sidebar-item" onClick={() => { window.location.href = 'mailto:shariffmudasirshariff@gmail.com'; }} style={{ cursor: 'pointer', width: '100%', background: 'transparent', border: 'none', font: 'inherit', color: 'inherit', textAlign: 'left', display: 'flex', alignItems: 'center', gap: 12 }}>
            <HelpCircle size={20} /> Support
          </button>
          <button
            type="button"
            className="sidebar-item"
            onClick={handleLogout}
            style={{ cursor: 'pointer', marginTop: 4, width: '100%', background: 'transparent', border: 'none', font: 'inherit', color: 'inherit', textAlign: 'left' }}
          >
            <LogOut size={20} aria-hidden="true" /> Logout
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="main-content">
        {/* Top Header */}
        <header className="top-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 28px' }}>
          <div style={{ display: 'flex', alignItems: 'center' }}>
            <button 
              className="mobile-menu-btn" 
              onClick={() => setSidebarOpen(true)} 
              aria-label="Open navigation menu"
            >
              <Menu size={24} />
            </button>
          </div>
          <div className="header-actions" style={{ display: 'flex', alignItems: 'center', gap: 24, position: 'relative', marginLeft: 'auto' }}>
            {/* Notification Bell */}
            <div ref={notifContainerRef} style={{ position: 'relative' }}>
              <button 
                ref={bellButtonRef}
                type="button"
                onClick={() => setShowNotifMenu(!showNotifMenu)} 
                className="btn btn-ghost" 
                style={{ padding: 8, borderRadius: '50%', background: showNotifMenu ? 'var(--bg-surface-hover)' : 'transparent', position: 'relative', border: 'none', cursor: 'pointer' }}
                title="View Notifications & Announcements"
                aria-label={`Notifications${unreadCount > 0 ? ` (${unreadCount} unread)` : ''}`}
                aria-expanded={showNotifMenu}
                aria-controls="institutional-notifications-menu"
              >
                <Bell size={22} className="header-icon" />
                {unreadCount > 0 && (
                  <span style={{ position: 'absolute', top: 6, right: 6, width: 9, height: 9, borderRadius: '50%', background: '#EF4444', border: '2px solid #fff' }}></span>
                )}
              </button>

              {/* Notifications Dropdown */}
              {showNotifMenu && (
                <div id="institutional-notifications-menu" role="region" aria-label="Institutional Notifications" className="notification-dropdown">
                  <div style={{ padding: '14px 18px', borderBottom: '1px solid var(--border-color)', background: 'var(--bg-surface-hover)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div style={{ fontWeight: 700, color: 'var(--maroon-900)', display: 'flex', alignItems: 'center', gap: 8 }}>
                      <Bell size={16} /> Institutional Notifications
                    </div>
                    {unreadCount > 0 && (
                      <button onClick={markAllRead} style={{ background: 'transparent', border: 'none', color: 'var(--maroon-900)', fontSize: '0.78rem', fontWeight: 600, cursor: 'pointer', textDecoration: 'underline' }}>
                        Mark all read
                      </button>
                    )}
                  </div>

                  <div style={{ maxHeight: 380, overflowY: 'auto' }}>
                    {notifications.length > 0 ? (
                      notifications.map(n => (
                        <div key={n.id} style={{ padding: '14px 18px', borderBottom: '1px solid var(--border-color)', background: n.read ? '#fff' : '#FFFBFB', display: 'flex', flexDirection: 'column', gap: 6 }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <span style={{ fontWeight: 600, color: 'var(--text-main)', fontSize: '0.92rem' }}>{n.title}</span>
                            <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)', fontWeight: 500 }}>{n.time}</span>
                          </div>
                          <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--text-muted)', lineHeight: 1.4 }}>{n.message}</p>
                        </div>
                      ))
                    ) : (
                      <div style={{ padding: 40, textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.9rem' }}>
                        No notifications currently active.
                      </div>
                    )}
                  </div>

                  <div style={{ padding: '10px 18px', background: 'var(--bg-surface-hover)', borderTop: '1px solid var(--border-color)', textAlign: 'center' }}>
                    <Link to="/meetings" onClick={() => setShowNotifMenu(false)} style={{ color: 'var(--maroon-900)', textDecoration: 'none', fontWeight: 600, fontSize: '0.85rem' }}>
                      Open All Announcements & SMS Logs →
                    </Link>
                  </div>
                </div>
              )}
            </div>

            <Link to="/settings" style={{ textDecoration: 'none', color: 'inherit' }}>
              <div className="user-profile">
                <img src={avatarUrl || "https://ui-avatars.com/api/?name=" + name + "&background=1f2937&color=fff"} alt="" className="user-avatar" />
                <div className="user-info">
                  <span className="user-name">{name}</span>
                  <span className="user-role">{roleDisplay}</span>
                </div>
                <ChevronDown size={16} className="header-icon" style={{ marginLeft: 4 }} />
              </div>
            </Link>
          </div>
        </header>

        {/* Page Content */}
        <main id="main-content" tabIndex={-1} className="page-content" style={{ display: 'flex', flexDirection: 'column', minHeight: 'calc(100vh - 72px)' }}>
          {saturdayReportMissing && profile?.role === 'teacher' && !location.pathname.startsWith('/report') && (
            <div style={{
              background: '#FFFBEB',
              border: '1px solid #F59E0B',
              borderLeft: '5px solid #D97706',
              borderRadius: 10,
              padding: '12px 18px',
              marginBottom: 18,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 12
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, color: '#92400E', fontSize: '0.9rem', fontWeight: 600 }}>
                <Clock size={18} />
                <span>Saturday Weekly Report Pending: Please fill and submit your report for today ({todayIso}).</span>
              </div>
              <button
                type="button"
                onClick={() => navigate(`/report/${todayIso}`)}
                style={{ background: '#D97706', color: '#fff', border: 'none', padding: '7px 14px', borderRadius: 8, fontWeight: 600, fontSize: '0.84rem', cursor: 'pointer' }}
              >
                Fill Report Now
              </button>
            </div>
          )}
          <div style={{ flex: 1 }}>
            {children}
          </div>
          <footer style={{ marginTop: 40, paddingTop: 20, paddingBottom: 16, borderTop: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, fontSize: '0.86rem', color: 'var(--text-main, #3F2314)' }}>
            <div>
              <strong>BGS PU College Sidlaghatta</strong> © {new Date().getFullYear()}. All Rights Reserved.
            </div>
            <div>
              Developed by <strong style={{ color: 'var(--text-main)' }}>Mudasir Shariff</strong> • Support: <a href="mailto:shariffmudasirshariff@gmail.com" style={{ color: 'var(--accent)', textDecoration: 'none', fontWeight: 600 }}>shariffmudasirshariff@gmail.com</a>
            </div>
          </footer>
        </main>
      </div>

      {/* Saturday Mandatory Report Popup */}
      <Modal
        isOpen={Boolean(showSaturdayPopup && saturdayReportMissing && profile?.role === 'teacher')}
        onClose={() => setShowSaturdayPopup(false)}
        headerVariant="none"
        maxWidth={440}
        padding={28}
        title="Saturday Report Reminder"
      >
        <div style={{ textAlign: 'center' }}>
          <div style={{ width: 52, height: 52, borderRadius: '50%', background: '#FEF3C7', color: '#D97706', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 14px auto' }}>
            <FileText size={26} aria-hidden="true" />
          </div>
          <h2 style={{ margin: '0 0 8px 0', fontSize: '1.25rem', fontWeight: 700, color: 'var(--maroon-900)' }}>
            Saturday Report Reminder
          </h2>
          <p style={{ margin: '0 0 20px 0', fontSize: '0.92rem', color: 'var(--text-muted)', lineHeight: 1.55 }}>
            Today is Saturday ({todayIso}). Please fill and submit your weekly teaching report. This reminder appears until your report is submitted.
          </p>
          <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => setShowSaturdayPopup(false)}
            >
              Remind Later
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                setShowSaturdayPopup(false);
                navigate(`/report/${todayIso}`);
              }}
            >
              Fill Report Now
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

