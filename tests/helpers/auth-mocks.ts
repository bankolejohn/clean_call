/**
 * Shared auth mock values. `guardApi('ADMIN')` reads the role from the
 * verified user's `app_metadata.role`, so admin-success test paths must
 * supply it on the mocked `auth.getUser()` result.
 */
export const ADMIN_USER = {
  id: "admin-id",
  app_metadata: { role: "admin" },
} as const;

/** Resolved value for a mocked `auth.getUser()` returning an admin. */
export const adminGetUserResult = () => ({ data: { user: ADMIN_USER } });
