/** Names shared by the proxy, route handlers and UI. */
export const ACTIVITY_COOKIE = "sig_activity";

/**
 * The single message shown for EVERY failed login (wrong ID, wrong password, locked, inactive, inactive role),
 * so an anonymous caller cannot tell the cases apart (SRS SEC-02; Milestone 3 §2).
 */
export const GENERIC_LOGIN_ERROR =
  "Invalid User ID or password, or the account is unavailable. Contact your administrator if this continues.";

/** Where every signed-in user lands; the dashboard content follows the role panel (D-2). */
export const LANDING_PATH = "/dashboard";
export const LOGIN_PATH = "/login";
export const CHANGE_PASSWORD_PATH = "/change-password";

export type Panel = "admin" | "advisor" | "customer" | "investor";
export type PermissionAction = "view" | "add" | "edit" | "delete";
export type DataScope = "all" | "own" | "self_downline";
