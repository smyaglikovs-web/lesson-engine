// Authenticated master-password identity, not an ordinary D1 admin account.
export function isDiagnosticOwner(user) {
  return user?.id === 'master_owner' && user.role === 'admin' && user.isMaster === true;
}
