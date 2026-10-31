import type { Role } from "../types";

export function homePathForRole(role: Role | string): string {
  switch (role) {
    case "super_admin":
      return "/super-admin";
    case "admin":
      return "/admin";
    case "mechanic":
      return "/mechanic";
    case "shop_owner":
      return "/shop";
    default:
      return "/dashboard";
  }
}
