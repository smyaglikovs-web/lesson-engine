// Explicit navigation state wins over a stale address left by an in-app transition.
export function resolveRoomMode(mode, isTeacher, search = '') {
  if (isTeacher) return 'live';
  if (['live', 'homework', 'practice'].includes(mode)) return mode;
  const params = new URLSearchParams(search);
  return params.has('trainer') ? 'practice' : params.has('homework') ? 'homework' : 'live';
}

export function roomExitTarget(user) {
  if (user?.isMaster || ['admin', 'teacher'].includes(user?.role)) {
    return { path: '/teacher', view: 'library', isTeacher: true };
  }
  if (user?.role === 'student') return { path: '/student', view: 'student_dashboard', isTeacher: false };
  return { path: '/', view: 'role_select', isTeacher: false };
}

// Keep established live/homework drafts; private replay must not read or erase them.
export function roomDraftKey(mode, roomId, studentId) {
  if(mode==='assigned')return 'ls_assignment_'+JSON.stringify([roomId,studentId]);
  return mode === 'practice'
    ? 'ls_practice_' + JSON.stringify([roomId, studentId])
    : 'ls_ans_' + roomId;
}
