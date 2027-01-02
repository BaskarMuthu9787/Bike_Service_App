import type { Role } from "../types";

export type RoleShell =
  | "role-customer"
  | "role-mechanic"
  | "role-shop"
  | "role-admin"
  | "role-platform";

export type RoleHeroVariant = "customer" | "mechanic" | "shop" | "admin" | "platform" | "neutral";

export function roleShellClass(role?: Role | string | null): RoleShell {
  switch (role) {
    case "mechanic":
      return "role-mechanic";
    case "shop_owner":
    case "car_showroom":
      return "role-shop";
    case "admin":
      return "role-admin";
    case "super_admin":
      return "role-platform";
    default:
      return "role-customer";
  }
}

export function heroVariantForRole(role?: Role | string | null): RoleHeroVariant {
  switch (role) {
    case "mechanic":
      return "mechanic";
    case "shop_owner":
    case "car_showroom":
      return "shop";
    case "admin":
      return "admin";
    case "super_admin":
      return "platform";
    case "customer":
      return "customer";
    default:
      return "neutral";
  }
}

export const ROLE_PILL: Record<string, { label: string; title: string }> = {
  customer: { label: "Rider", title: "Customer — book & track service" },
  mechanic: { label: "Mechanic", title: "Field mechanic — jobs & GPS" },
  shop_owner: { label: "Parts shop", title: "Shop owner — stock & sales" },
  car_showroom: { label: "Showroom", title: "Car showroom — part requests & orders" },
  admin: { label: "Ops admin", title: "Operations admin" },
  super_admin: { label: "Platform", title: "Platform monitor" },
};
