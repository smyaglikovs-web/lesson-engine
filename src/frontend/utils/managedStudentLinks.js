export const inviteFromHash = hash => {
  const match=String(hash || '').match(/^#student-invite=([a-f0-9]{64})$/);
  return match?.[1]||null;
};
export const studentInviteUrl = (origin,token) => origin+'/#student-invite='+token;
export const studentAssignmentUrl = (origin,id) => origin+'/?assignment='+encodeURIComponent(id);

export const telegramAccessFromHash=hash=>String(hash||'').match(/^#telegram-access=([A-Za-z0-9_-]{43})$/)?.[1]||null;
