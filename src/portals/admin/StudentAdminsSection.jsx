import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Clock,
  Phone,
  Search,
  ShieldCheck,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { GlassModal, StatusBadge } from '../../components/GlassUI';
import { isGroupPrivateLocation } from '../../utils/hostelUtils';
import { formatTimestampTime } from '../../utils/dateUtils';

function buildAssignmentScopeOptions(hostels = [], stayGroups = []) {
  const approvedHostels = hostels.filter(
    (h) => h.status === 'approved' && !isGroupPrivateLocation(h)
  );
  const approvedGroups = stayGroups.filter((g) => g.status === 'approved');
  return { approvedHostels, approvedGroups };
}

function resolveDefaultScopeForUser(user, groupMemberships = [], approvedHostels = [], approvedGroups = []) {
  if (!user) {
    return {
      scopeType: approvedHostels.length > 0 ? 'hostel' : 'group',
      scopeId: approvedHostels[0]?.id || approvedGroups[0]?.id || '',
    };
  }
  const activeMem = groupMemberships.find(
    (m) => m.user_id === user.id && m.status === 'active'
  );
  if (activeMem && approvedGroups.some((g) => g.id === activeMem.group_id)) {
    return { scopeType: 'group', scopeId: activeMem.group_id };
  }
  if (user.hostel_id && approvedHostels.some((h) => h.id === user.hostel_id)) {
    return { scopeType: 'hostel', scopeId: user.hostel_id };
  }
  return {
    scopeType: approvedHostels.length > 0 ? 'hostel' : 'group',
    scopeId: approvedHostels[0]?.id || approvedGroups[0]?.id || '',
  };
}

/**
 * Reusable modal to assign a specific student as Student Admin for any approved Hostel or Group.
 */
export function AssignStudentAdminModal({
  open,
  user,
  hostels = [],
  stayGroups = [],
  groupMemberships = [],
  existingAssignments = [],
  busy = false,
  onClose,
  onAssign,
  onRemove,
}) {
  const { approvedHostels, approvedGroups } = useMemo(
    () => buildAssignmentScopeOptions(hostels, stayGroups),
    [hostels, stayGroups]
  );

  const [scopeType, setScopeType] = useState('hostel');
  const [scopeId, setScopeId] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open || !user) return;
    const def = resolveDefaultScopeForUser(user, groupMemberships, approvedHostels, approvedGroups);
    setScopeType(def.scopeType);
    setScopeId(def.scopeId);
    setNotes('');
  }, [open, user?.id, groupMemberships, approvedHostels, approvedGroups]);

  const userActiveAssignments = useMemo(
    () => existingAssignments.filter((a) => a.user_id === user?.id && a.status === 'active'),
    [existingAssignments, user?.id]
  );

  const scopeOptions = scopeType === 'hostel' ? approvedHostels : approvedGroups;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!user || !scopeId || submitting) return;
    setSubmitting(true);
    try {
      const res = await onAssign?.({
        userId: user.id,
        scopeType,
        scopeId,
        notes: notes.trim(),
      });
      if (res !== false) {
        setNotes('');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <GlassModal
      open={Boolean(open && user)}
      onClose={onClose}
      eyebrow="STUDENT ADMIN DELEGATION"
      title={user ? `Student Admin: ${user.full_name}` : ''}
      subtitle="Allows this student to see today's count for the chosen hostel or group and enter the actual number of people (multiple admins allowed)."
      maxWidth="max-w-lg"
    >
      {user ? (
        <div className="space-y-4">
          <div className="rounded-[18px] border border-[#DFD5C5] bg-[#F5F0E7] p-3.5 text-xs space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-display text-sm font-extrabold text-[#191817]">
                {user.full_name}
              </span>
              {user.student_id ? (
                <span className="rounded-full bg-white px-2 py-0.5 font-mono text-[10px] font-bold text-[#5C544D]">
                  ID: {user.student_id}
                </span>
              ) : null}
              {user.room_number ? (
                <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-bold text-[#5C544D]">
                  {user.room_number}
                </span>
              ) : null}
            </div>
            <p className="text-[#5C544D]">{user.email}</p>
            {user.phone ? (
              <p className="text-[#5C544D] tabular-nums">{user.phone}</p>
            ) : null}
          </div>

          {userActiveAssignments.length > 0 ? (
            <div className="space-y-2">
              <p className="text-[11px] font-extrabold tracking-[0.08em] text-[#5C544D] uppercase">
                Current Student Admin Roles ({userActiveAssignments.length})
              </p>
              <div className="space-y-1.5">
                {userActiveAssignments.map((a) => (
                  <div
                    key={a.id}
                    className="flex items-center justify-between gap-2 rounded-[14px] border border-[#B9DBC9] bg-[#EAF6EF] px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="rounded-full bg-[#17593A] px-2 py-0.5 text-[9.5px] font-extrabold text-white uppercase">
                          {a.scope_type}
                        </span>
                        <span className="truncate font-bold text-[#191817]">{a.scope_name}</span>
                      </div>
                      {a.notes ? (
                        <p className="mt-0.5 text-[10.5px] text-[#5C544D]">{a.notes}</p>
                      ) : null}
                    </div>
                    <button
                      type="button"
                      disabled={busy || submitting}
                      onClick={() => onRemove?.(a)}
                      className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-full border border-[#DC2626]/35 bg-white px-2.5 text-[10px] font-bold text-[#991B1B] hover:bg-[#DC2626] hover:text-white"
                    >
                      <Trash2 className="h-3 w-3" />
                      <span>Remove</span>
                    </button>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          <form onSubmit={handleSubmit} className="space-y-3 border-t border-[#DFD5C5] pt-3.5">
            <div className="flex items-center gap-2">
              {['hostel', 'group'].map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => {
                    setScopeType(t);
                    const opts = t === 'hostel' ? approvedHostels : approvedGroups;
                    setScopeId(opts[0]?.id || '');
                  }}
                  className={`flex-1 cursor-pointer rounded-full border py-2 text-xs font-bold transition ${
                    scopeType === t
                      ? 'border-[#191817] bg-[#191817] text-[#FAF7F1]'
                      : 'border-[#DFD5C5] bg-[#FAF7F1] text-[#5C544D] hover:border-[#E66B50]'
                  }`}
                >
                  {t === 'hostel'
                    ? `Hostel (${approvedHostels.length})`
                    : `Stay Group (${approvedGroups.length})`}
                </button>
              ))}
            </div>

            <div>
              <label className="mb-1 block text-xs font-bold text-[#24211E]">
                {scopeType === 'hostel' ? 'Select Hostel' : 'Select Stay Group'}
              </label>
              <select
                value={scopeId}
                onChange={(e) => setScopeId(e.target.value)}
                required
                className="fb-input text-xs font-bold"
              >
                {scopeOptions.length === 0 ? (
                  <option value="">
                    No approved {scopeType === 'hostel' ? 'hostels' : 'stay groups'} available
                  </option>
                ) : (
                  scopeOptions.map((item) => (
                    <option key={item.id} value={item.id}>
                      {scopeType === 'hostel'
                        ? item.name
                        : `${item.group_name}${item.group_code ? ` (${item.group_code})` : ''}`}
                    </option>
                  ))
                )}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-bold text-[#24211E]">
                Role Note (Optional)
              </label>
              <input
                type="text"
                maxLength={300}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g. 2nd floor representative, Room 204..."
                className="fb-input text-xs"
              />
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={onClose} className="fb-btn-cream text-xs">
                Close
              </button>
              <button
                type="submit"
                disabled={!scopeId || submitting || busy}
                className="fb-btn-coral text-xs disabled:opacity-60"
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                <span>{submitting ? 'Assigning...' : 'Make Student Admin'}</span>
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </GlassModal>
  );
}

/**
 * Dedicated Admin view inside People tab to search any student (by name or Student ID),
 * assign unlimited Student Admins per hostel or group, remove access, and audit toggles.
 */
export function StudentAdminsSection({
  users = [],
  hostels = [],
  stayGroups = [],
  groupMemberships = [],
  assignments = [],
  auditLogs = [],
  canManage = true,
  onAssign,
  onRemove,
}) {
  const [studentQuery, setStudentQuery] = useState('');
  const [selectedUser, setSelectedUser] = useState(null);
  const [scopeType, setScopeType] = useState('hostel');
  const [scopeId, setScopeId] = useState('');
  const [notes, setNotes] = useState('');
  const [assigning, setAssigning] = useState(false);
  const [removingId, setRemovingId] = useState('');
  const [filterScopeType, setFilterScopeType] = useState('all');
  const [listSearch, setListSearch] = useState('');

  const hostelMap = useMemo(() => new Map(hostels.map((h) => [h.id, h])), [hostels]);
  const { approvedHostels, approvedGroups } = useMemo(
    () => buildAssignmentScopeOptions(hostels, stayGroups),
    [hostels, stayGroups]
  );

  const approvedUsers = useMemo(
    () => users.filter((u) => u.status === 'approved'),
    [users]
  );

  const matchingStudents = useMemo(() => {
    const q = studentQuery.trim().toLowerCase();
    if (!q) return [];
    return approvedUsers
      .filter((u) => {
        const hName = hostelMap.get(u.hostel_id)?.name?.toLowerCase() || '';
        return (
          String(u.full_name || '').toLowerCase().includes(q) ||
          String(u.student_id || '').toLowerCase().includes(q) ||
          String(u.email || '').toLowerCase().includes(q) ||
          String(u.phone || '').toLowerCase().includes(q) ||
          String(u.room_number || '').toLowerCase().includes(q) ||
          hName.includes(q)
        );
      })
      .slice(0, 8);
  }, [approvedUsers, studentQuery, hostelMap]);

  const handleSelectStudent = (u) => {
    setSelectedUser(u);
    setStudentQuery('');
    const def = resolveDefaultScopeForUser(u, groupMemberships, approvedHostels, approvedGroups);
    setScopeType(def.scopeType);
    setScopeId(def.scopeId);
  };

  const handleAssignSubmit = async (e) => {
    e.preventDefault();
    if (!selectedUser || !scopeId || assigning) return;
    setAssigning(true);
    try {
      const res = await onAssign?.({
        userId: selectedUser.id,
        scopeType,
        scopeId,
        notes: notes.trim(),
      });
      if (res !== false) {
        setNotes('');
        setSelectedUser(null);
      }
    } finally {
      setAssigning(false);
    }
  };

  const filteredAssignments = useMemo(() => {
    const q = listSearch.trim().toLowerCase();
    return assignments.filter((a) => {
      if (filterScopeType !== 'all' && a.scope_type !== filterScopeType) return false;
      if (!q) return true;
      return (
        String(a.student_name || '').toLowerCase().includes(q) ||
        String(a.student_id_code || '').toLowerCase().includes(q) ||
        String(a.student_email || '').toLowerCase().includes(q) ||
        String(a.student_phone || '').toLowerCase().includes(q) ||
        String(a.scope_name || '').toLowerCase().includes(q) ||
        String(a.group_code || '').toLowerCase().includes(q)
      );
    });
  }, [assignments, filterScopeType, listSearch]);

  const scopeCounts = useMemo(() => {
    const byScope = new Map();
    for (const a of assignments) {
      const k = `${a.scope_type}:${a.scope_id}`;
      byScope.set(k, (byScope.get(k) || 0) + 1);
    }
    return byScope;
  }, [assignments]);

  const scopeOptions = scopeType === 'hostel' ? approvedHostels : approvedGroups;

  return (
    <div className="space-y-4">
      {/* Search & Assign Card */}
      {canManage ? (
        <div className="glass-card rounded-[26px] p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="font-display text-base font-extrabold text-[#191817]">
                Make a Student Admin
              </h3>
              <p className="text-xs text-[#5C544D]">
                Search any approved student by name, Student ID / USN, phone, or email and assign
                them to a hostel or stay group. You can add as many Student Admins per hostel or
                group as you need.
              </p>
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#B9DBC9] bg-[#EAF6EF] px-3 py-1 text-[11px] font-bold text-[#17593A]">
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>Daily Headcount Only • No /admin Access</span>
            </span>
          </div>

          <p className="rounded-[16px] border border-[#F3B34F]/55 bg-[#FFF8E6] px-3.5 py-2.5 text-[11.5px] font-medium text-[#8B5A12]">
            Assigned regular students see the <strong>Manage</strong> tab in the Student Portal (<code>/</code>)
            to enter today&apos;s headcount. Markaz Admin accounts stay in <code>/admin</code> and can update
            any hostel or group directly with <strong>Set actual count</strong> on Kitchen Overview.
          </p>

          {!selectedUser ? (
            <div className="space-y-2">
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#82786F]" />
                <input
                  type="text"
                  value={studentQuery}
                  onChange={(e) => setStudentQuery(e.target.value)}
                  placeholder="Search student name, Student ID / USN, phone, or email..."
                  className="fb-input py-3 pl-10 text-xs font-medium sm:text-sm"
                />
              </div>

              {studentQuery.trim() ? (
                matchingStudents.length === 0 ? (
                  <p className="rounded-[16px] border border-[#DFD5C5] bg-[#F5F0E7] px-4 py-3 text-xs font-semibold text-[#5C544D]">
                    No approved students match &ldquo;{studentQuery.trim()}&rdquo;.
                  </p>
                ) : (
                  <div className="divide-y divide-[#DFD5C5] overflow-hidden rounded-[18px] border border-[#DFD5C5] bg-white">
                    {matchingStudents.map((u) => {
                      const hostelName = hostelMap.get(u.hostel_id)?.name || 'Unassigned';
                      const activeCount = assignments.filter((a) => a.user_id === u.id).length;
                      return (
                        <button
                          key={u.id}
                          type="button"
                          onClick={() => handleSelectStudent(u)}
                          className="flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-[#FFF4F1]"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-display text-sm font-extrabold text-[#191817]">
                                {u.full_name}
                              </span>
                              {u.student_id ? (
                                <span className="rounded-full bg-[#F5F0E7] px-2 py-0.5 font-mono text-[10px] font-bold text-[#5C544D]">
                                  ID: {u.student_id}
                                </span>
                              ) : null}
                              {activeCount > 0 ? (
                                <span className="rounded-full bg-[#EAF6EF] px-2 py-0.5 text-[10px] font-extrabold text-[#17593A]">
                                  {activeCount} active role{activeCount === 1 ? '' : 's'}
                                </span>
                              ) : null}
                            </div>
                            <p className="truncate text-xs text-[#5C544D]">
                              {hostelName}
                              {u.room_number ? ` • ${u.room_number}` : ''}
                              {u.phone ? ` • ${u.phone}` : ''}
                            </p>
                          </div>
                          <span className="shrink-0 rounded-full bg-[#191817] px-3 py-1.5 text-[11px] font-bold text-[#FAF7F1]">
                            Select
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )
              ) : null}
            </div>
          ) : (
            <form onSubmit={handleAssignSubmit} className="space-y-3 rounded-[20px] border border-[#DFD5C5] bg-[#FAF7F1] p-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-[10px] font-extrabold tracking-[0.1em] text-[#B64D36] uppercase">
                    Selected Student
                  </p>
                  <p className="font-display text-sm font-extrabold text-[#191817]">
                    {selectedUser.full_name}{' '}
                    {selectedUser.student_id ? (
                      <span className="font-mono text-xs font-bold text-[#5C544D]">
                        ({selectedUser.student_id})
                      </span>
                    ) : null}
                  </p>
                  <p className="text-xs text-[#5C544D]">
                    {hostelMap.get(selectedUser.hostel_id)?.name || 'Unassigned'} •{' '}
                    {selectedUser.email}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedUser(null)}
                  className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-[#DFD5C5] bg-white text-[#5C544D] hover:text-[#191817]"
                  aria-label="Clear selected student"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="flex items-center gap-1.5">
                  {['hostel', 'group'].map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => {
                        setScopeType(t);
                        const opts = t === 'hostel' ? approvedHostels : approvedGroups;
                        setScopeId(opts[0]?.id || '');
                      }}
                      className={`flex-1 cursor-pointer rounded-full border py-2.5 text-xs font-bold transition ${
                        scopeType === t
                          ? 'border-[#191817] bg-[#191817] text-[#FAF7F1]'
                          : 'border-[#DFD5C5] bg-white text-[#5C544D] hover:border-[#E66B50]'
                      }`}
                    >
                      {t === 'hostel' ? 'Hostel' : 'Group'}
                    </button>
                  ))}
                </div>

                <select
                  aria-label={scopeType === 'hostel' ? 'Select Hostel' : 'Select Group'}
                  value={scopeId}
                  onChange={(e) => setScopeId(e.target.value)}
                  required
                  className="fb-input bg-white py-2.5 text-xs font-bold sm:col-span-2"
                >
                  {scopeOptions.length === 0 ? (
                    <option value="">
                      No approved {scopeType === 'hostel' ? 'hostels' : 'groups'}
                    </option>
                  ) : (
                    scopeOptions.map((item) => {
                      const count = scopeCounts.get(`${scopeType}:${item.id}`) || 0;
                      const base =
                        scopeType === 'hostel'
                          ? item.name
                          : `${item.group_name}${item.group_code ? ` (${item.group_code})` : ''}`;
                      return (
                        <option key={item.id} value={item.id}>
                          {base}
                          {count > 0 ? ` — ${count} admin${count === 1 ? '' : 's'}` : ''}
                        </option>
                      );
                    })
                  )}
                </select>
              </div>

              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <input
                  type="text"
                  maxLength={300}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Optional note (e.g. 2nd floor rep, monitors roommates)"
                  className="fb-input flex-1 bg-white py-2.5 text-xs"
                />
                <button
                  type="submit"
                  disabled={!scopeId || assigning}
                  className="fb-btn-coral shrink-0 py-2.5 text-xs disabled:opacity-60"
                >
                  <ShieldCheck className="h-4 w-4" />
                  <span>{assigning ? 'Assigning...' : 'Assign Student Admin'}</span>
                </button>
              </div>
            </form>
          )}
        </div>
      ) : null}

      {/* Active Assignments List */}
      <div className="glass-card rounded-[26px] p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-base font-extrabold text-[#191817]">
              Active Student Admins ({assignments.length})
            </h3>
            <p className="text-xs text-[#5C544D]">
              Hostel &amp; group helpers who can enter today&apos;s actual headcount before the daily cutoff.
            </p>
          </div>
          <div className="flex items-center gap-1 rounded-full border border-[#DFD5C5] bg-[#F5F0E7] p-1">
            {[
              { id: 'all', label: `All (${assignments.length})` },
              {
                id: 'hostel',
                label: `Hostels (${assignments.filter((a) => a.scope_type === 'hostel').length})`,
              },
              {
                id: 'group',
                label: `Groups (${assignments.filter((a) => a.scope_type === 'group').length})`,
              },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterScopeType(tab.id)}
                className={`cursor-pointer rounded-full px-3 py-1 text-[11px] font-bold transition ${
                  filterScopeType === tab.id
                    ? 'bg-[#191817] text-[#FAF7F1]'
                    : 'text-[#5C544D] hover:text-[#191817]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#82786F]" />
          <input
            type="text"
            value={listSearch}
            onChange={(e) => setListSearch(e.target.value)}
            placeholder="Filter active student admins by name, Student ID, hostel, or group..."
            className="fb-input py-2.5 pl-9 text-xs font-medium"
          />
        </div>

        {filteredAssignments.length === 0 ? (
          <div className="rounded-[18px] border border-[#DFD5C5] bg-[#F5F0E7] p-6 text-center text-xs font-semibold text-[#5C544D]">
            {assignments.length === 0
              ? 'No Student Admins assigned yet. Search a student above to delegate access.'
              : 'No Student Admins match your current filter.'}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
            {filteredAssignments.map((a) => (
              <div
                key={a.id}
                className="flex flex-col justify-between gap-3 rounded-[20px] border border-[#DFD5C5] bg-white p-4"
              >
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-extrabold uppercase ${
                        a.scope_type === 'group'
                          ? 'bg-[#191817] text-[#F3B34F]'
                          : 'bg-[#EAF6EF] text-[#17593A]'
                      }`}
                    >
                      {a.scope_type === 'group' ? (
                        <Users className="h-3 w-3" />
                      ) : (
                        <Building2 className="h-3 w-3" />
                      )}
                      <span>{a.scope_type}</span>
                    </span>
                    <StatusBadge
                      status={a.scope_status === 'suspended' ? 'rejected' : 'approved'}
                      label={a.scope_name || a.scope_id}
                    />
                    {a.group_code ? (
                      <span className="rounded-full border border-[#DFD5C5] bg-[#FAF7F1] px-2 py-0.5 font-mono text-[10px] font-bold text-[#5C544D]">
                        {a.group_code}
                      </span>
                    ) : null}
                  </div>

                  <div>
                    <h4 className="font-display text-sm font-extrabold text-[#191817]">
                      {a.student_name}{' '}
                      {a.student_id_code ? (
                        <span className="font-mono text-xs font-bold text-[#5C544D]">
                          ({a.student_id_code})
                        </span>
                      ) : null}
                    </h4>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-[#5C544D]">
                      <span>{a.student_email}</span>
                      {a.student_phone ? (
                        <span className="inline-flex items-center gap-1 tabular-nums">
                          <Phone className="h-3 w-3" />
                          {a.student_phone}
                        </span>
                      ) : null}
                    </div>
                  </div>

                  {a.notes ? (
                    <p className="rounded-[12px] bg-[#F5F0E7] px-2.5 py-1.5 text-[11px] font-medium text-[#5C544D]">
                      Note: {a.notes}
                    </p>
                  ) : null}

                  {!a.is_active_member ? (
                    <p className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#8B5A12]">
                      <AlertTriangle className="h-3.5 w-3.5" />
                      <span>External helper (not currently residing in this {a.scope_type})</span>
                    </p>
                  ) : null}
                </div>

                <div className="flex items-center justify-between gap-2 border-t border-[#DFD5C5]/75 pt-2.5 text-[10.5px] text-[#82786F]">
                  <span className="inline-flex items-center gap-1 truncate">
                    <Clock className="h-3 w-3 shrink-0" />
                    <span className="truncate">
                      By {a.assigned_by_email || 'Admin'}
                      {a.assigned_at ? ` • ${new Date(a.assigned_at).toLocaleDateString()}` : ''}
                    </span>
                  </span>

                  {canManage ? (
                    <button
                      type="button"
                      disabled={removingId === a.id}
                      onClick={async () => {
                        setRemovingId(a.id);
                        try {
                          await onRemove?.(a);
                        } finally {
                          setRemovingId('');
                        }
                      }}
                      className="inline-flex min-h-[32px] shrink-0 cursor-pointer items-center gap-1 rounded-full border border-[#DC2626]/35 bg-[#FEF2F2] px-3 py-1 text-[11px] font-bold text-[#991B1B] transition hover:bg-[#DC2626] hover:text-white disabled:opacity-60"
                    >
                      <Trash2 className="h-3 w-3" />
                      <span>{removingId === a.id ? 'Removing...' : 'Remove'}</span>
                    </button>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Recent Student Admin Toggle Activity */}
      <div className="glass-card rounded-[26px] p-4 sm:p-5 space-y-3">
        <div>
          <h3 className="font-display text-sm font-extrabold text-[#191817]">
            Recent Student Admin Toggle Log ({auditLogs.length})
          </h3>
          <p className="text-[11px] text-[#5C544D]">
            Tracks every time a Student Admin switches another student&apos;s Sehri ON or OFF.
          </p>
        </div>

        {auditLogs.length === 0 ? (
          <p className="text-xs font-medium text-[#82786F]">
            No Student Admin toggles recorded yet.
          </p>
        ) : (
          <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1">
            {auditLogs.slice(0, 40).map((log) => (
              <div
                key={log.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-[14px] border border-[#DFD5C5] bg-[#FAF7F1] px-3 py-2 text-[11px]"
              >
                <div className="flex flex-wrap items-center gap-1.5 text-[#191817]">
                  <CheckCircle2
                    className={`h-3.5 w-3.5 shrink-0 ${
                      log.new_available ? 'text-[#17593A]' : 'text-[#E66B50]'
                    }`}
                  />
                  <span className="font-bold">{log.actor_name || 'Student Admin'}</span>
                  <span className="text-[#5C544D]">marked</span>
                  <span className="font-bold">{log.target_name || 'Student'}</span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[9.5px] font-extrabold ${
                      log.new_available
                        ? 'bg-[#191817] text-[#FAF7F1]'
                        : 'bg-[#EDE5D8] text-[#5C544D]'
                    }`}
                  >
                    {log.new_available ? 'ON' : 'OFF'}
                  </span>
                  <span className="text-[#5C544D]">
                    for Day {log.ramadan_day}
                    {log.scope_name ? ` • ${log.scope_name}` : ''}
                  </span>
                </div>
                <span className="text-[10px] font-medium text-[#82786F] tabular-nums">
                  {formatTimestampTime(log.created_at)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
