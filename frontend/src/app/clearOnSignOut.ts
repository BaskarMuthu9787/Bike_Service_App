import type { Middleware } from "@reduxjs/toolkit";
import { api } from "./api";

/** The next person on this device must never see what the last one had loaded. */
export const clearOnSignOut: Middleware = (store) => (next) => (action) => {
  const userId = () => store.getState().auth.user?.id;
  const before = userId();
  const result = next(action);
  if (before != null && userId() !== before) {
    store.dispatch(api.util.resetApiState());
  }
  return result;
};
