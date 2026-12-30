import { configureStore } from "@reduxjs/toolkit";
import { render } from "@testing-library/react";
import { SnackbarProvider } from "notistack";
import type { ReactElement } from "react";
import { Provider } from "react-redux";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { api } from "../app/api";
import authReducer from "../features/auth/authSlice";
import verticalReducer from "../features/vertical/verticalSlice";
import type { Role, ServiceVertical, User } from "../types";

export function makeUser(role: Role): User {
  return {
    id: 1,
    email: `${role}@test.com`,
    phone: "9000000001",
    first_name: "Phase",
    last_name: "User",
    full_name: "Phase User",
    role,
    is_verified: true,
    city: "Chennai",
    preferred_vertical: "bike",
  };
}

export function renderPage(
  ui: ReactElement,
  {
    role = "customer",
    path = "/",
    route = "/",
    vertical = "bike",
  }: {
    role?: Role | null;
    path?: string;
    route?: string;
    vertical?: ServiceVertical | null;
  } = {},
) {
  const user = role ? makeUser(role) : null;
  const store = configureStore({
    reducer: {
      auth: authReducer,
      vertical: verticalReducer,
      [api.reducerPath]: api.reducer,
    },
    middleware: (getDefault) => getDefault().concat(api.middleware),
    preloadedState: {
      auth: {
        user,
        access: user ? "token" : null,
        refresh: user ? "refresh" : null,
      },
      vertical: { current: vertical },
    },
  });

  return render(
    <Provider store={store}>
      <SnackbarProvider>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path={route} element={ui} />
          </Routes>
        </MemoryRouter>
      </SnackbarProvider>
    </Provider>,
  );
}
