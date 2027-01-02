import { lazy, Suspense } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { Provider } from "react-redux";
import { CssBaseline, ThemeProvider, createTheme } from "@mui/material";
import { SnackbarProvider } from "notistack";
import { store } from "./app/store";
import { ProtectedRoute } from "./components/ProtectedRoute";
import AppLayout from "./layouts/AppLayout";
import { PageRouteSkeleton } from "./components/ui";
import LandingPage from "./features/auth/LandingPage";
const AuthPage = lazy(() => import("./features/auth/AuthPage"));
import VerticalLayout from "./features/vertical/VerticalLayout";
import { BookingsRouteEntry, PartsRouteEntry } from "./features/vertical/RoleRoutedPages";

const CustomerDashboard = lazy(() => import("./features/bookings/CustomerDashboard"));
const BikesPage = lazy(() => import("./features/bikes/BikesPage"));
const CarsPage = lazy(() => import("./features/cars/CarsPage"));
const VerticalChoosePage = lazy(() => import("./features/vertical/VerticalChoosePage"));
const LegacyCustomerRedirect = lazy(() => import("./features/vertical/LegacyCustomerRedirect"));
const NewBookingPage = lazy(() => import("./features/bookings/NewBookingPage"));
const BookingsPage = lazy(() => import("./features/bookings/BookingsPage"));
const BookingDetailPage = lazy(() => import("./features/bookings/BookingDetailPage"));
const BookingBillingPage = lazy(() => import("./features/bookings/BookingBillingPage"));
const BookingWorkApprovalPage = lazy(() => import("./features/bookings/BookingWorkApprovalPage"));
const MechanicDashboard = lazy(() => import("./features/mechanics/MechanicDashboard"));
const NearbyRequestsPage = lazy(() =>
  import("./features/mechanics/MechanicDashboard").then((m) => ({ default: m.NearbyRequestsPage })),
);
const MechanicTeamPage = lazy(() => import("./features/mechanics/MechanicTeamPage"));
const AdminDashboard = lazy(() => import("./features/admin/AdminDashboard"));
const AdminMechanicsPage = lazy(() =>
  import("./features/admin/AdminDashboard").then((m) => ({ default: m.AdminMechanicsPage })),
);
const AdminDisputesPage = lazy(() => import("./features/admin/AdminDisputesPage"));
const PaymentsPage = lazy(() => import("./features/payments/PaymentsPage"));
const PartsSearchPage = lazy(() => import("./features/parts/PartsSearchPage"));
const ShopOwnerPortal = lazy(() => import("./features/shop/ShopOwnerPortal"));
const ShowroomPortal = lazy(() => import("./features/showroom/ShowroomPortal"));
const AdminShowroomsPage = lazy(() => import("./features/admin/AdminShowroomsPage"));
const SuperAdminDashboard = lazy(() => import("./features/superadmin/SuperAdminDashboard"));

const theme = createTheme({
  typography: {
    fontFamily: '"Anek Latin", system-ui, sans-serif',
  },
  palette: {
    primary: { main: "#0b5d3b" },
    secondary: { main: "#ffc61a" },
  },
});

function FallBack() {
  return <PageRouteSkeleton />;
}

export default function App() {
  return (
    <Provider store={store}>
      <ThemeProvider theme={theme}>
        <CssBaseline />
        <SnackbarProvider
          maxSnack={3}
          autoHideDuration={3500}
          anchorOrigin={{ vertical: "top", horizontal: "center" }}
        >
          <BrowserRouter>
            <Suspense fallback={<FallBack />}>
              <Routes>
                <Route path="/" element={<LandingPage />} />
                <Route path="/login" element={<AuthPage initial="login" />} />
                <Route path="/register" element={<AuthPage initial="register" />} />

                <Route element={<ProtectedRoute />}>
                  <Route element={<AppLayout />}>
                    <Route path="/choose-vertical" element={<VerticalChoosePage />} />
                    <Route path="/dashboard" element={<LegacyCustomerRedirect />} />
                    <Route path="/bikes" element={<Navigate to="/bike/bikes" replace />} />
                    <Route path="/bookings" element={<BookingsRouteEntry />} />
                    <Route path="/bookings/new" element={<LegacyCustomerRedirect />} />
                    <Route path="/payments" element={<LegacyCustomerRedirect />} />
                    <Route path="/parts" element={<PartsRouteEntry />} />

                    <Route element={<ProtectedRoute roles={["customer"]} />}>
                      <Route path="/bike" element={<VerticalLayout vertical="bike" />}>
                        <Route path="dashboard" element={<CustomerDashboard />} />
                        <Route path="bikes" element={<BikesPage />} />
                        <Route path="bookings" element={<BookingsPage />} />
                        <Route path="bookings/new" element={<NewBookingPage />} />
                        <Route path="payments" element={<PaymentsPage />} />
                        <Route path="parts" element={<PartsSearchPage />} />
                      </Route>
                      <Route path="/car" element={<VerticalLayout vertical="car" />}>
                        <Route path="dashboard" element={<CustomerDashboard />} />
                        <Route path="cars" element={<CarsPage />} />
                        <Route path="bookings" element={<BookingsPage />} />
                        <Route path="bookings/new" element={<NewBookingPage />} />
                        <Route path="payments" element={<PaymentsPage />} />
                        <Route path="parts" element={<PartsSearchPage />} />
                      </Route>
                    </Route>

                    <Route path="/bookings/:id" element={<BookingDetailPage />} />
                    <Route path="/bookings/:id/work-approval" element={<BookingWorkApprovalPage />} />
                    <Route path="/bookings/:id/billing" element={<BookingBillingPage />} />

                    <Route element={<ProtectedRoute roles={["mechanic"]} />}>
                      <Route path="/mechanic" element={<MechanicDashboard />} />
                      <Route path="/mechanic/requests" element={<NearbyRequestsPage />} />
                      <Route path="/mechanic/team" element={<MechanicTeamPage />} />
                    </Route>

                    <Route element={<ProtectedRoute roles={["shop_owner"]} />}>
                      <Route path="/shop" element={<ShopOwnerPortal />} />
                    </Route>

                    <Route element={<ProtectedRoute roles={["car_showroom"]} />}>
                      <Route path="/showroom" element={<ShowroomPortal />} />
                    </Route>

                    <Route element={<ProtectedRoute roles={["admin"]} />}>
                      <Route path="/admin" element={<AdminDashboard />} />
                      <Route path="/admin/mechanics" element={<AdminMechanicsPage />} />
                      <Route path="/admin/showrooms" element={<AdminShowroomsPage />} />
                      <Route path="/admin/disputes" element={<AdminDisputesPage />} />
                    </Route>

                    <Route element={<ProtectedRoute roles={["super_admin"]} />}>
                      <Route path="/super-admin" element={<SuperAdminDashboard />} />
                    </Route>
                  </Route>
                </Route>

                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </Suspense>
          </BrowserRouter>
        </SnackbarProvider>
      </ThemeProvider>
    </Provider>
  );
}
