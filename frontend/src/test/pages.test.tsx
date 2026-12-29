import { screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AdminDashboard, { AdminMechanicsPage } from "../features/admin/AdminDashboard";
import AuthPage from "../features/auth/AuthPage";
import BikesPage from "../features/bikes/BikesPage";
import BookingBillingPage from "../features/bookings/BookingBillingPage";
import BookingDetailPage from "../features/bookings/BookingDetailPage";
import BookingWorkApprovalPage from "../features/bookings/BookingWorkApprovalPage";
import BookingsPage from "../features/bookings/BookingsPage";
import CustomerDashboard from "../features/bookings/CustomerDashboard";
import NewBookingPage from "../features/bookings/NewBookingPage";
import CarsPage from "../features/cars/CarsPage";
import MechanicDashboard, { NearbyRequestsPage } from "../features/mechanics/MechanicDashboard";
import MechanicTeamPage from "../features/mechanics/MechanicTeamPage";
import PartsSearchPage from "../features/parts/PartsSearchPage";
import PaymentsPage from "../features/payments/PaymentsPage";
import ShopOwnerPortal from "../features/shop/ShopOwnerPortal";
import SuperAdminDashboard from "../features/superadmin/SuperAdminDashboard";
import VerticalChoosePage from "../features/vertical/VerticalChoosePage";
import { stubAppFetch } from "./mockApi";
import { renderPage } from "./renderPage";

vi.mock("../components/LocationMap", () => ({
  default: () => <div>Map</div>,
}));

describe("app pages", () => {
  beforeEach(() => {
    stubAppFetch();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("shows login and register actions", async () => {
    renderPage(<AuthPage initial="login" />, { role: null });
    expect(screen.getByRole("button", { name: "Sign in" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Create account" })).toBeInTheDocument();
  });

  it("lets a customer choose bike or car", () => {
    renderPage(<VerticalChoosePage />, { role: "customer", vertical: null });
    expect(screen.getByText("What do you need today?")).toBeInTheDocument();
  });

  it("renders the customer dashboard", async () => {
    renderPage(<CustomerDashboard />, { role: "customer" });
    expect(await screen.findByText("Book service")).toBeInTheDocument();
  });

  it("renders bike and car garage pages", async () => {
    renderPage(<BikesPage />, { role: "customer" });
    expect(await screen.findByText("My bikes")).toBeInTheDocument();
    renderPage(<CarsPage />, { role: "customer", vertical: "car" });
    expect(await screen.findByText("My cars")).toBeInTheDocument();
  });

  it("renders bookings, new booking, payments, and parts pages", async () => {
    renderPage(<BookingsPage />, { role: "customer" });
    expect(await screen.findByText("Bookings")).toBeInTheDocument();
    renderPage(<NewBookingPage />, { role: "customer" });
    expect(await screen.findByText("Raise service request")).toBeInTheDocument();
    renderPage(<PaymentsPage />, { role: "customer" });
    expect(await screen.findByText("Payment history")).toBeInTheDocument();
    renderPage(<PartsSearchPage />, { role: "customer" });
    expect(await screen.findByText("Parts nearby")).toBeInTheDocument();
  });

  it("renders booking detail, billing, and work approval shells", async () => {
    renderPage(<BookingDetailPage />, { role: "customer", path: "/bookings/1", route: "/bookings/:id" });
    await waitFor(() => {
      expect(screen.getByRole("status")).toBeInTheDocument();
    });
    renderPage(<BookingBillingPage />, { role: "customer", path: "/bookings/1/billing", route: "/bookings/:id/billing" });
    renderPage(<BookingWorkApprovalPage />, {
      role: "customer",
      path: "/bookings/1/work-approval",
      route: "/bookings/:id/work-approval",
    });
    expect(await screen.findByText("Loading repair approval")).toBeInTheDocument();
  });

  it("renders mechanic console, nearby requests, and team pages", async () => {
    renderPage(<MechanicDashboard />, { role: "mechanic" });
    expect(await screen.findByText("Field console")).toBeInTheDocument();
    renderPage(<NearbyRequestsPage />, { role: "mechanic" });
    expect(await screen.findByText("Nearby requests")).toBeInTheDocument();
    renderPage(<MechanicTeamPage />, { role: "mechanic" });
    expect(await screen.findByText("Workshop team")).toBeInTheDocument();
  });

  it("renders shop onboarding for a new shop owner", async () => {
    renderPage(<ShopOwnerPortal />, { role: "shop_owner" });
    expect(await screen.findByText("Set up your shop")).toBeInTheDocument();
  });

  it("renders admin and super-admin dashboards", async () => {
    renderPage(<AdminDashboard />, { role: "admin" });
    expect(await screen.findByText("Admin dashboard")).toBeInTheDocument();
  });

  it("renders mechanic management and super-admin dashboards", async () => {
    renderPage(<AdminMechanicsPage />, { role: "admin" });
    expect(await screen.findByText("Mechanic management")).toBeInTheDocument();
    renderPage(<SuperAdminDashboard />, { role: "super_admin" });
    expect(await screen.findByText("Super admin — platform monitor")).toBeInTheDocument();
  });
});
