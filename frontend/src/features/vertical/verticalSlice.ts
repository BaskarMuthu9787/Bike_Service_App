import { createSlice, type PayloadAction } from "@reduxjs/toolkit";
import type { ServiceVertical } from "../../types";

const STORAGE_KEY = "service_vertical";

function loadVertical(): ServiceVertical | null {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    if (v === "bike" || v === "car") return v;
  } catch {
    /* ignore */
  }
  return null;
}

interface VerticalState {
  current: ServiceVertical | null;
}

const initial: VerticalState = { current: loadVertical() };

const verticalSlice = createSlice({
  name: "vertical",
  initialState: initial,
  reducers: {
    setVertical(state, action: PayloadAction<ServiceVertical>) {
      state.current = action.payload;
      localStorage.setItem(STORAGE_KEY, action.payload);
    },
    clearVertical(state) {
      state.current = null;
      localStorage.removeItem(STORAGE_KEY);
    },
  },
});

export const { setVertical, clearVertical } = verticalSlice.actions;
export default verticalSlice.reducer;