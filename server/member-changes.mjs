// Told (workspace, user, new role or null) when a member is removed, leaves or gets another role: what they linked to the
// workspace ends with the right to it. A module without imports, because workspaces.mjs and telegram.mjs load each other.
export const memberChanged = new Set()
export const tellMemberChange = (workspace, user, role) => {
  for (const fn of memberChanged) fn(workspace, user, role)
}
