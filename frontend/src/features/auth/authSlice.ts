import { createSlice, type PayloadAction } from "@reduxjs/toolkit";
import type { User } from "../../types";

interface AuthState {
  user: User | null;
  access: string | null;
  refresh: string | null;
}

function loadStoredAuth(): AuthState {
  const empty: AuthState = { user: null, access: null, refresh: null };
  try {
    const stored = localStorage.getItem("bike_auth");
    if (!stored) return empty;
    const parsed = JSON.parse(stored) as AuthState;
    if (!parsed?.access || !parsed?.refresh || !parsed?.user) {
      localStorage.removeItem("bike_auth");
      return empty;
    }
    const payload = JSON.parse(atob(parsed.access.split(".")[1] || ""));
    const expiresAt = typeof payload.exp === "number" ? payload.exp * 1000 : 0;
    if (expiresAt && Date.now() >= expiresAt) {
      localStorage.removeItem("bike_auth");
      return empty;
    }
    return parsed;
  } catch {
    localStorage.removeItem("bike_auth");
    return empty;
  }
}

const initial: AuthState = loadStoredAuth();

const authSlice = createSlice({
  name: "auth",
  initialState: initial,
  reducers: {
    setCredentials(
      state,
      action: PayloadAction<{ user: User; access: string; refresh: string }>,
    ) {
      state.user = action.payload.user;
      state.access = action.payload.access;
      state.refresh = action.payload.refresh;
      localStorage.setItem("bike_auth", JSON.stringify(state));
    },
    updateUser(state, action: PayloadAction<User>) {
      state.user = action.payload;
      localStorage.setItem("bike_auth", JSON.stringify(state));
    },
    logout(state) {
      state.user = null;
      state.access = null;
      state.refresh = null;
      localStorage.removeItem("bike_auth");
    },
  },
});

export const { setCredentials, updateUser, logout } = authSlice.actions;
export default authSlice.reducer;
