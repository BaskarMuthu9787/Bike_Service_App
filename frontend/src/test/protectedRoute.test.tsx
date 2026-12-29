import { configureStore } from "@reduxjs/toolkit";
import { render, screen } from "@testing-library/react";
import { Provider } from "react-redux";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { ProtectedRoute } from "../components/ProtectedRoute";
import authReducer from "../features/auth/authSlice";
import type { User } from "../types";

function renderWithAuth(user: User | null, access: string | null, roles?: User["role"][]) {
  const store = configureStore({
    reducer: { auth: authReducer },
    preloadedState: {
      auth: { user, access, refresh: access ? "refresh" : null },
    },
  });
  return render(
    <Provider store={store}>
      <MemoryRouter initialEntries={["/secret"]}>
        <Routes>
          <Route path="/login" element={<div>Login page</div>} />
          <Route path="/dashboard" element={<div>Customer home</div>} />
          <Route element={<ProtectedRoute roles={roles} />}>
            <Route path="/secret" element={<div>Secret page</div>} />
          </Route>
        </Routes>
      </MemoryRouter>
    </Provider>,
  );
}

const customer: User = {
  id: 1,
  email: "c@test.com",
  phone: "9000000001",
  first_name: "Cust",
  last_name: "Omer",
  full_name: "Cust Omer",
  role: "customer",
  is_verified: true,
  city: "Chennai",
};

describe("ProtectedRoute", () => {
  it("sends anonymous users to login", () => {
    renderWithAuth(null, null);
    expect(screen.getByText("Login page")).toBeInTheDocument();
  });

  it("renders the page for a signed-in customer", () => {
    renderWithAuth(customer, "token");
    expect(screen.getByText("Secret page")).toBeInTheDocument();
  });

  it("redirects a customer away from mechanic-only routes", () => {
    renderWithAuth(customer, "token", ["mechanic"]);
    expect(screen.getByText("Customer home")).toBeInTheDocument();
  });
});
