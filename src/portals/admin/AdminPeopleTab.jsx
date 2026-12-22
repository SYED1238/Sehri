import React, { useEffect, useMemo, useState } from 'react';
import {
  Ban,
  Building2,
  CalendarDays,
  Edit3,
  GraduationCap,
  Mail,
  Phone,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Users,
} from 'lucide-react';
import { GlassModal, StatusBadge } from '../../components/GlassUI';
import { AccountRevokeModal } from './AccountRevokeModal';
import { AssignStudentAdminModal, StudentAdminsSection } from './StudentAdminsSection';
import { getGregorianDateForRamadanDay } from '../../utils/dateUtils';
import {
  ensureAdminUserOverridesLoaded,
  getUserCalendarAvailability,
} from '../../services/dataService';
import {
  COMMON_COURSES,
  formatGenderLabel,
  formatStudentAcademicLine,
  GENDER_OPTIONS,
  SEMESTER_OPTIONS,
} from '../../utils/studentUtils';

export function AdminPeopleTab({
  users,
  hostels,
  stayGroups = [],
  groupMemberships = [],
  studentAdminAssignments = [],
  studentAdminAuditLogs = [],
  settings,
  pendingDeletionCount = 0,
  canManage = true,
  canRevoke = false,
  onOpenDeletionQueue,
  onUpdateUser,
  onRevokeUser,
  onReinstateUser,
  onSetUserDayAvailability,
  onAssignStudentAdmin,
  onRemoveStudentAdmin,
}) {
  const [subView, setSubView] = useState('directory'); // 'directory' | 'student_admins'
  const [search, setSearch] = useState('');
  const [filterHostel, setFilterHostel] = useState('all');
  const [filterRole, setFilterRole] = useState('all');
  const [filterGender, setFilterGender] = useState('all');
  const [filterStatus, setFilterStatus] = useState('all');

  const [editingUser, setEditingUser] = useState(null);
  const [calendarUser, setCalendarUser] = useState(null);
  const [studentAdminModalUser, setStudentAdminModalUser] = useState(null);
  const [studentAdminBusy, setStudentAdminBusy] = useState(false);
  const [loadingUserCalendar, setLoadingUserCalendar] = useState(false);
  const [revokeState, setRevokeState] = useState(null); // { action: 'revoke'|'reinstate', user }
  const [revokeBusy, setRevokeBusy] = useState(false);

  useEffect(() => {
    if (!calendarUser?.id) {
      setLoadingUserCalendar(false);
      return;
    }
    let cancelled = false;
    setLoadingUserCalendar(true);
    void ensureAdminUserOverridesLoaded(calendarUser.id).finally(() => {
      if (!cancelled) setLoadingUserCalendar(false);
    });
    return () => {
      cancelled = true;
    };
  }, [calendarUser?.id]);

  const hostelMap = useMemo(() => new Map(hostels.map((h) => [h.id, h])), [hostels]);
  const assignmentsByUserId = useMemo(() => {
    const map = new Map();
    for (const a of studentAdminAssignments) {
      if (a.status !== 'active') continue;
      if (!map.has(a.user_id)) map.set(a.user_id, []);
      map.get(a.user_id).push(a);
    }
    return map;
  }, [studentAdminAssignments]);

  const handleAssignStudentAdmin = async (payload) => {
    setStudentAdminBusy(true);
    try {
      return await onAssignStudentAdmin?.(payload);
    } finally {
      setStudentAdminBusy(false);
    }
  };

  const handleRemoveStudentAdmin = async (assignment) => {
    setStudentAdminBusy(true);
    try {
      return await onRemoveStudentAdmin?.(assignment);
    } finally {
      setStudentAdminBusy(false);
    }
  };

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      if (filterHostel !== 'all' && u.hostel_id !== filterHostel) return false;
      if (filterRole !== 'all' && u.role !== filterRole) return false;
      if (filterGender !== 'all' && (u.gender || '') !== filterGender) return false;
      if (filterStatus !== 'all' && u.status !== filterStatus) return false;
      if (q) {
        const hName = hostelMap.get(u.hostel_id)?.name?.toLowerCase() || '';
        const match =
          String(u?.full_name || '').toLowerCase().includes(q) ||
          String(u?.email || '').toLowerCase().includes(q) ||
          String(u?.phone || '').toLowerCase().includes(q) ||
          (u.college || '').toLowerCase().includes(q) ||
          (u.course || '').toLowerCase().includes(q) ||
          (u.semester || '').toLowerCase().includes(q) ||
          (u.qualification || '').toLowerCase().includes(q) ||
          (u.program || '').toLowerCase().includes(q) ||
          (u.branch || '').toLowerCase().includes(q) ||
          (u.stream || '').toLowerCase().includes(q) ||
          (u.academic_level || '').toLowerCase().includes(q) ||
          (u.profession || '').toLowerCase().includes(q) ||
          (u.student_id || '').toLowerCase().includes(q) ||
          (u.room_number || '').toLowerCase().includes(q) ||
          (u.gender || '').toLowerCase().includes(q) ||
          hName.includes(q);
        if (!match) return false;
      }
      return true;
    });
  }, [users, search, filterHostel, filterRole, filterGender, filterStatus, hostelMap]);

  const handleEditSave = (e) => {
    e.preventDefault();
    if (!editingUser) return;
    const nextSemester = String(editingUser.academic_level || editingUser.semester || '').trim();
    onUpdateUser(editingUser.id, {
      full_name: editingUser.full_name,
      phone: editingUser.phone,
      gender: editingUser.gender || '',
      college: String(editingUser.college || '').trim(),
      course: String(editingUser.course || '').trim(),
      semester: nextSemester,
      qualification: String(editingUser.qualification || '').trim(),
      program: String(editingUser.program || '').trim(),
      branch: String(editingUser.branch || '').trim(),
      stream: String(editingUser.stream || '').trim(),
      academic_level: nextSemester,
      profession: String(editingUser.profession || '').trim(),
      student_id: String(editingUser.student_id || '').trim(),
      room_number: String(editingUser.room_number || '').trim(),
      role: editingUser.role,
      people_count: editingUser.role === 'guide' ? Number(editingUser.people_count) || 1 : 1,
      hostel_id: editingUser.hostel_id || null,
    });
    setEditingUser(null);
  };

  const handleConfirmRevoke = async ({ targetId, reason }) => {
    setRevokeBusy(true);
    try {
      const ok =
        revokeState?.action === 'reinstate'
          ? await onReinstateUser?.(targetId, reason)
          : await onRevokeUser?.(targetId, reason);
      if (ok !== false) setRevokeState(null);
    } finally {
      setRevokeBusy(false);
    }
  };

  const liveCalendarUser = calendarUser
    ? users.find((u) => u.id === calendarUser.id) || calendarUser
    : null;
  const userAvailabilityMap = liveCalendarUser
    ? getUserCalendarAvailability(liveCalendarUser.id)
    : {};

  return (
    <div className="space-y-4">
      {/* Sub-view switcher: Directory vs Student Admins */}
      <div className="glass-card flex flex-wrap items-center justify-between gap-2 rounded-[24px] p-3 sm:px-5">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSubView('directory')}
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-4 py-2 text-xs font-bold transition ${
              subView === 'directory'
                ? 'bg-[#191817] text-[#FAF7F1] shadow-xs'
                : 'bg-[#F5F0E7] text-[#5C544D] hover:bg-[#EDE5D8] hover:text-[#191817]'
            }`}
          >
            <Users className="h-3.5 w-3.5" />
            <span>Directory ({users.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setSubView('student_admins')}
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-4 py-2 text-xs font-bold transition ${
              subView === 'student_admins'
                ? 'bg-[#17593A] text-white shadow-xs'
                : 'bg-[#F5F0E7] text-[#5C544D] hover:bg-[#EAF6EF] hover:text-[#17593A]'
            }`}
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>Student Admins ({studentAdminAssignments.length})</span>
          </button>
        </div>
        <p className="hidden text-[11px] font-medium text-[#5C544D] sm:block">
          Delegate hostel or group helpers to mark absent students OFF/ON before cutoff.
        </p>
      </div>

      {subView === 'student_admins' ? (
        <StudentAdminsSection
          users={users}
          hostels={hostels}
          stayGroups={stayGroups}
          groupMemberships={groupMemberships}
          assignments={studentAdminAssignments}
          auditLogs={studentAdminAuditLogs}
          canManage={canManage}
          onAssign={handleAssignStudentAdmin}
          onRemove={handleRemoveStudentAdmin}
        />
      ) : (
      <>
      {/* Search & Filters */}
      <div className="glass-card rounded-[26px] p-4 sm:p-5 space-y-3">
        <div>
          <h2 className="font-display text-base font-extrabold text-[#191817] sm:text-lg">
            People &amp; Availability Directory
          </h2>
          <p className="text-xs text-[#5C544D]">
            Showing {filteredUsers.length} of {users.length} registered students &amp; guides
          </p>
        </div>

        <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-5">
          <div className="relative col-span-2 lg:col-span-1">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#82786F]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, course, sem, college..."
              className="fb-input py-2.5 pl-9 text-xs font-medium"
            />
          </div>

          <select
            aria-label="Filter by Hostel"
            value={filterHostel}
            onChange={(e) => setFilterHostel(e.target.value)}
            className="fb-input py-2.5 text-xs font-bold"
          >
            <option value="all">All Hostels</option>
            {hostels.map((h) => (
              <option key={h.id} value={h.id}>
                {h.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by Role"
            value={filterRole}
            onChange={(e) => setFilterRole(e.target.value)}
            className="fb-input py-2.5 text-xs font-bold"
          >
            <option value="all">All Roles</option>
            <option value="student">Students</option>
            <option value="guide">Guides</option>
          </select>

          <select
            aria-label="Filter by Gender"
            value={filterGender}
            onChange={(e) => setFilterGender(e.target.value)}
            className="fb-input py-2.5 text-xs font-bold"
          >
            <option value="all">All Genders</option>
            {GENDER_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by Status"
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
            className="fb-input py-2.5 text-xs font-bold"
          >
            <option value="all">All Statuses</option>
            <option value="approved">Approved</option>
            <option value="pending">Pending</option>
            <option value="rejected">Rejected</option>
            <option value="revoked">Revoked</option>
          </select>
        </div>
      </div>

      {/* Directory List */}
      {canRevoke && pendingDeletionCount > 0 && onOpenDeletionQueue ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[22px] border border-[#DC2626]/30 bg-[#FEF2F2] px-4 py-3 text-xs text-[#7F1D1D]">
          <div className="flex items-center gap-2.5">
            <ShieldAlert className="h-4 w-4 shrink-0 text-[#DC2626]" />
            <span className="font-bold">
              {pendingDeletionCount} web account deletion request(s) awaiting purge review.
            </span>
          </div>
          <button
            type="button"
            onClick={onOpenDeletionQueue}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[#DC2626] px-3.5 py-1.5 text-[11px] font-bold text-white transition hover:bg-[#B91C1C]"
          >
            <Trash2 className="h-3 w-3" />
            <span>Open Deletion Requests</span>
          </button>
        </div>
      ) : null}

      <div className="space-y-2.5">
        {filteredUsers.length === 0 ? (
          <div className="glass-card rounded-[26px] p-8 text-center text-sm font-semibold text-[#5C544D]">
            No people match your filters.
          </div>
        ) : (
          filteredUsers.map((u) => {
            const hostel = hostelMap.get(u.hostel_id);
            const userSaList = assignmentsByUserId.get(u.id) || [];
            const academicSummary = [
              formatStudentAcademicLine(u),
              u.student_id ? `ID: ${u.student_id}` : '',
              u.room_number || '',
            ]
              .filter(Boolean)
              .join(' • ');

            return (
              <div
                key={u.id}
                className="glass-card flex flex-col gap-3.5 rounded-[22px] p-4 sm:p-5 md:flex-row md:items-center md:justify-between md:gap-4"
              >
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                    <h3 className="font-display text-[15px] font-extrabold leading-snug text-[#191817]">
                      {u.full_name}
                    </h3>
                    <StatusBadge
                      status={u.role}
                      label={
                        u.role === 'guide'
                          ? `Guide • ${u.people_count} meals`
                          : 'Student • 1 meal'
                      }
                    />
                    {u.gender ? (
                      <span className="shrink-0 whitespace-nowrap rounded-full border border-[#DFD5C5] bg-[#FAF7F1] px-2.5 py-0.5 text-[10px] font-extrabold text-[#191817]">
                        {formatGenderLabel(u.gender)}
                      </span>
                    ) : null}
                    <StatusBadge status={u.status} />
                    {userSaList.length > 0 ? (
                      <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-[#B9DBC9] bg-[#EAF6EF] px-2.5 py-0.5 text-[10px] font-extrabold text-[#17593A]">
                        <ShieldCheck className="h-3 w-3" />
                        <span>
                          Student Admin • {userSaList[0].scope_name || userSaList[0].scope_type}
                          {userSaList.length > 1 ? ` +${userSaList.length - 1}` : ''}
                        </span>
                      </span>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-xs text-[#5C544D]">
                    <span className="inline-flex min-w-0 items-center gap-1.5 break-all">
                      <Mail className="h-3.5 w-3.5 shrink-0 text-[#82786F]" />
                      <span>{u.email}</span>
                    </span>
                    {u.phone ? (
                      <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap tabular-nums">
                        <Phone className="h-3.5 w-3.5 shrink-0 text-[#82786F]" />
                        <span>{u.phone}</span>
                      </span>
                    ) : null}
                  </div>

                  {academicSummary ? (
                    <p className="flex items-start gap-1.5 text-xs font-medium text-[#24211E]">
                      <GraduationCap className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#E66B50]" />
                      <span className="min-w-0 break-words">{academicSummary}</span>
                    </p>
                  ) : null}

                  <p className="flex items-start gap-1.5 text-xs font-semibold text-[#B64D36]">
                    <Building2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#B64D36]" />
                    <span className="min-w-0 break-words">
                      Hostel:{' '}
                      {hostel
                        ? hostel.name
                        : u.status === 'pending'
                          ? 'Profile created — awaiting hostel selection'
                          : 'Unassigned'}
                    </span>
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 border-t border-[#DFD5C5]/75 pt-3 md:shrink-0 md:border-t-0 md:pt-0">
                  {canManage ? (
                    <>
                      <button
                        type="button"
                        onClick={() => setCalendarUser(u)}
                        className="fb-btn-charcoal min-h-[38px] flex-1 px-3.5 py-1.5 text-xs md:flex-initial"
                      >
                        <CalendarDays className="h-3.5 w-3.5 shrink-0 text-[#F3B34F]" />
                        <span>Availability</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingUser({ ...u })}
                        className="fb-btn-cream min-h-[38px] flex-1 px-3.5 py-1.5 text-xs md:flex-initial"
                      >
                        <Edit3 className="h-3.5 w-3.5 shrink-0" />
                        <span>Edit</span>
                      </button>
                      {u.status === 'approved' && onAssignStudentAdmin ? (
                        <button
                          type="button"
                          onClick={() => setStudentAdminModalUser(u)}
                          className={`inline-flex min-h-[38px] flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-bold transition md:flex-initial ${
                            userSaList.length > 0
                              ? 'border-[#17593A] bg-[#EAF6EF] text-[#17593A] hover:bg-[#17593A] hover:text-white'
                              : 'border-[#DFD5C5] bg-[#FAF7F1] text-[#191817] hover:border-[#17593A] hover:bg-[#EAF6EF] hover:text-[#17593A]'
                          }`}
                        >
                          <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                          <span>{userSaList.length > 0 ? 'Manage Admin' : 'Student Admin'}</span>
                        </button>
                      ) : null}
                    </>
                  ) : null}
                  {canRevoke ? (
                    u.status === 'revoked' ? (
                      <button
                        type="button"
                        onClick={() => setRevokeState({ action: 'reinstate', user: u })}
                        className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-full border border-[#B9DBC9] bg-[#EAF6EF] px-3.5 py-1.5 text-xs font-bold text-[#17593A] transition hover:bg-[#17593A] hover:text-white"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>Reinstate</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setRevokeState({ action: 'revoke', user: u })}
                        className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-full border border-[#DC2626]/40 bg-[#FEF2F2] px-3.5 py-1.5 text-xs font-bold text-[#991B1B] transition hover:bg-[#DC2626] hover:text-white"
                        aria-label={`Revoke ${u.full_name}`}
                      >
                        <Ban className="h-3.5 w-3.5" />
                        <span>Revoke</span>
                      </button>
                    )
                  ) : null}
                </div>
              </div>
            );
          })
        )}
      </div>
      </>
      )}

      <AssignStudentAdminModal
        open={Boolean(studentAdminModalUser)}
        user={studentAdminModalUser}
        hostels={hostels}
        stayGroups={stayGroups}
        groupMemberships={groupMemberships}
        existingAssignments={studentAdminAssignments}
        busy={studentAdminBusy}
        onClose={() => setStudentAdminModalUser(null)}
        onAssign={handleAssignStudentAdmin}
        onRemove={handleRemoveStudentAdmin}
      />

      {/* Edit User Modal */}
      <GlassModal
        open={Boolean(editingUser)}
        onClose={() => setEditingUser(null)}
        eyebrow="DIRECTORY EDIT"
        title="Edit Recipient Profile"
        subtitle={editingUser?.email}
      >
        {editingUser ? (
          <form onSubmit={handleEditSave} className="space-y-3.5">
            <div>
              <label className="mb-1 block text-xs font-bold text-[#24211E]">Full Name</label>
              <input
                type="text"
                value={editingUser.full_name}
                onChange={(e) => setEditingUser((u) => ({ ...u, full_name: e.target.value }))}
                className="fb-input"
                required
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-bold text-[#24211E]">Phone</label>
                <input
                  type="text"
                  value={editingUser.phone}
                  onChange={(e) => setEditingUser((u) => ({ ...u, phone: e.target.value }))}
                  className="fb-input"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-[#24211E]">Account Status</label>
                <div className="flex min-h-[44px] items-center rounded-2xl border border-[#DFD5C5] bg-[#F5F0E7] px-3.5">
                  <StatusBadge status={editingUser.status} />
                </div>
                <p className="mt-0.5 text-[10px] font-medium text-[#82786F]">
                  {canRevoke
                    ? 'Use Approvals or Revoke / Reinstate actions to change account status.'
                    : 'Status changes & account revocation require Master Admin authority.'}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-bold text-[#24211E]">Role</label>
                <select
                  value={editingUser.role}
                  onChange={(e) => setEditingUser((u) => ({ ...u, role: e.target.value }))}
                  className="fb-input font-semibold"
                >
                  <option value="student">Student</option>
                  <option value="guide">Guide</option>
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold text-[#24211E]">People Count</label>
                <input
                  type="number"
                  min={1}
                  max={200}
                  disabled={editingUser.role === 'student'}
                  value={editingUser.role === 'student' ? 1 : editingUser.people_count}
                  onChange={(e) => setEditingUser((u) => ({ ...u, people_count: e.target.value }))}
                  className="fb-input font-bold disabled:bg-[#EDE5D8]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-bold text-[#24211E]">Gender</label>
                <select
                  value={editingUser.gender || ''}
                  onChange={(e) => setEditingUser((u) => ({ ...u, gender: e.target.value }))}
                  className="fb-input font-semibold"
                >
                  <option value="">Not specified</option>
                  {GENDER_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-[#24211E]">Room / Block</label>
                <input
                  type="text"
                  value={editingUser.room_number || ''}
                  onChange={(e) => setEditingUser((u) => ({ ...u, room_number: e.target.value }))}
                  placeholder="e.g. Room 204"
                  className="fb-input"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-bold text-[#24211E]">
                College / University
              </label>
              <input
                type="text"
                value={editingUser.college || ''}
                onChange={(e) => setEditingUser((u) => ({ ...u, college: e.target.value }))}
                placeholder="College or institution"
                className="fb-input"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-bold text-[#24211E]">
                  Course / Branch
                </label>
                <input
                  type="text"
                  list="admin-course-options"
                  value={editingUser.course || ''}
                  onChange={(e) => setEditingUser((u) => ({ ...u, course: e.target.value }))}
                  placeholder="e.g. B.Tech CSE"
                  className="fb-input"
                />
                <datalist id="admin-course-options">
                  {COMMON_COURSES.map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-[#24211E]">
                  Semester / Academic Level
                </label>
                <input
                  type="text"
                  list="admin-semester-options"
                  value={editingUser.academic_level || editingUser.semester || ''}
                  onChange={(e) =>
                    setEditingUser((u) => ({
                      ...u,
                      semester: e.target.value,
                      academic_level: e.target.value,
                    }))
                  }
                  placeholder="e.g. Semester 4, 2nd PUC, CRMI"
                  className="fb-input"
                />
                <datalist id="admin-semester-options">
                  {SEMESTER_OPTIONS.map((sem) => (
                    <option key={sem} value={sem} />
                  ))}
                </datalist>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-bold text-[#24211E]">
                  Qualification
                </label>
                <input
                  type="text"
                  value={editingUser.qualification || ''}
                  onChange={(e) =>
                    setEditingUser((u) => ({ ...u, qualification: e.target.value }))
                  }
                  placeholder="e.g. Engineering, PUC, Medical"
                  className="fb-input"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-[#24211E]">
                  Profession (if non-student)
                </label>
                <input
                  type="text"
                  value={editingUser.profession || ''}
                  onChange={(e) =>
                    setEditingUser((u) => ({ ...u, profession: e.target.value }))
                  }
                  placeholder="e.g. Software / IT Professional"
                  className="fb-input"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-bold text-[#24211E]">Program</label>
                <input
                  type="text"
                  value={editingUser.program || ''}
                  onChange={(e) => setEditingUser((u) => ({ ...u, program: e.target.value }))}
                  placeholder="e.g. B.Tech, B.E., MBBS"
                  className="fb-input"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-[#24211E]">
                  Branch / Combination
                </label>
                <input
                  type="text"
                  value={editingUser.branch || ''}
                  onChange={(e) => setEditingUser((u) => ({ ...u, branch: e.target.value }))}
                  placeholder="e.g. CSE, PCMC"
                  className="fb-input"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-[#24211E]">Stream</label>
                <input
                  type="text"
                  value={editingUser.stream || ''}
                  onChange={(e) => setEditingUser((u) => ({ ...u, stream: e.target.value }))}
                  placeholder="e.g. Science, Commerce"
                  className="fb-input"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-bold text-[#24211E]">
                Student ID / USN / Roll No.
              </label>
              <input
                type="text"
                value={editingUser.student_id || ''}
                onChange={(e) => setEditingUser((u) => ({ ...u, student_id: e.target.value }))}
                placeholder="USN / Roll No."
                className="fb-input"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-bold text-[#24211E]">Assigned Hostel</label>
              <select
                value={editingUser.hostel_id || ''}
                onChange={(e) => setEditingUser((u) => ({ ...u, hostel_id: e.target.value }))}
                className="fb-input font-semibold"
              >
                <option value="">Unassigned</option>
                {hostels.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.name} ({h.status})
                  </option>
                ))}
              </select>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                className="fb-btn-cream text-xs"
              >
                Cancel
              </button>
              <button type="submit" className="fb-btn-coral text-xs">
                Save User
              </button>
            </div>
          </form>
        ) : null}
      </GlassModal>

      {/* Admin 30-Day Availability Override Modal */}
      <GlassModal
        open={Boolean(liveCalendarUser)}
        onClose={() => setCalendarUser(null)}
        eyebrow="AVAILABILITY OVERRIDE"
        title={liveCalendarUser ? `30-Day Calendar: ${liveCalendarUser.full_name}` : ''}
        subtitle="Admin override: tap any Ramadan day (1–30) to toggle ON or OFF."
        maxWidth="max-w-2xl"
      >
        {liveCalendarUser ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-[#5C544D]">
              <div className="flex items-center gap-2">
                <Users className="h-4 w-4 text-[#E66B50]" />
                <span>
                  {liveCalendarUser.role === 'guide'
                    ? `Guide managing ${liveCalendarUser.people_count} meals`
                    : 'Individual Student (1 meal)'}
                </span>
              </div>
              {loadingUserCalendar ? (
                <span className="text-[11px] font-medium text-[#82786F]">
                  Loading full 30-day history...
                </span>
              ) : null}
            </div>

            <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
              {Array.from({ length: 30 }, (_, i) => i + 1).map((day) => {
                const isOn = userAvailabilityMap[day] !== false;
                const dInfo = getGregorianDateForRamadanDay(settings.ramadan_start_date, day);
                const isToday = day === Number(settings.current_ramadan_day);
                return (
                  <button
                    key={day}
                    type="button"
                    onClick={() => onSetUserDayAvailability(liveCalendarUser, day, !isOn)}
                    className={`cursor-pointer rounded-[16px] border p-2.5 text-left transition ${
                      isOn
                        ? 'border-[#DFD5C5] bg-[#FFFFFF] text-[#191817] hover:border-[#E66B50]'
                        : 'border-[#DFD5C5] bg-[#EDE5D8]/75 text-[#82786F] hover:bg-[#E5DAC8]'
                    } ${isToday ? 'ring-2 ring-[#E66B50]' : ''}`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-display text-[11px] font-extrabold">Day {day}</span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[9px] font-extrabold ${
                          isOn ? 'bg-[#191817] text-[#FAF7F1]' : 'bg-[#DFD5C5] text-[#5C544D]'
                        }`}
                      >
                        {isOn ? 'ON' : 'OFF'}
                      </span>
                    </div>
                    <span className="block text-[10px] text-[#82786F]">{dInfo.shortLabel}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}
      </GlassModal>

      <AccountRevokeModal
        open={Boolean(revokeState)}
        action={revokeState?.action || 'revoke'}
        targetType="student"
        target={
          revokeState?.user
            ? {
                id: revokeState.user.id,
                name: revokeState.user.full_name,
                email: revokeState.user.email,
                status: revokeState.user.status,
                subtitle: `${revokeState.user.role === 'guide' ? `Guide (${revokeState.user.people_count} meals)` : 'Student (1 meal)'} • ${hostelMap.get(revokeState.user.hostel_id)?.name || 'Unassigned'}`,
              }
            : null
        }
        busy={revokeBusy}
        onClose={() => setRevokeState(null)}
        onConfirm={handleConfirmRevoke}
      />
    </div>
  );
}
