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
import AuthPage from "./features/auth/AuthPage";

const CustomerDashboard = lazy(() => import("./features/bookings/CustomerDashboard"));
const BikesPage = lazy(() => import("./features/bikes/BikesPage"));
const NewBookingPage = lazy(() => import("./features/bookings/NewBookingPage"));
const BookingsPage = lazy(() => import("./features/bookings/BookingsPage"));
const BookingDetailPage = lazy(() => import("./features/bookings/BookingDetailPage"));
const MechanicDashboard = lazy(() => import("./features/mechanics/MechanicDashboard"));
const NearbyRequestsPage = lazy(() =>
  import("./features/mechanics/MechanicDashboard").then((m) => ({ default: m.NearbyRequestsPage })),
);
const AdminDashboard = lazy(() => import("./features/admin/AdminDashboard"));
const AdminMechanicsPage = lazy(() =>
  import("./features/admin/AdminDashboard").then((m) => ({ default: m.AdminMechanicsPage })),
);
const PaymentsPage = lazy(() => import("./features/payments/PaymentsPage"));
const PartsSearchPage = lazy(() => import("./features/parts/PartsSearchPage"));
const ShopOwnerPortal = lazy(() => import("./features/shop/ShopOwnerPortal"));
const SuperAdminDashboard = lazy(() => import("./features/superadmin/SuperAdminDashboard"));

const theme = createTheme({
  typography: {
    fontFamily: '"DM Sans", system-ui, sans-serif',
  },
  palette: {
    primary: { main: "#1b4332" },
    secondary: { main: "#e9a825" },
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
        <SnackbarProvider maxSnack={3} autoHideDuration={3500}>
          <BrowserRouter>
            <Suspense fallback={<FallBack />}>
              <Routes>
                <Route path="/" element={<LandingPage />} />
                <Route path="/login" element={<AuthPage initial="login" />} />
                <Route path="/register" element={<AuthPage initial="register" />} />

                <Route element={<ProtectedRoute />}>
                  <Route element={<AppLayout />}>
                    <Route path="/dashboard" element={<CustomerDashboard />} />
                    <Route path="/bikes" element={<BikesPage />} />
                    <Route path="/bookings" element={<BookingsPage />} />
                    <Route path="/bookings/new" element={<NewBookingPage />} />
                    <Route path="/bookings/:id" element={<BookingDetailPage />} />
                    <Route path="/payments" element={<PaymentsPage />} />
                    <Route path="/parts" element={<PartsSearchPage />} />

                    <Route element={<ProtectedRoute roles={["mechanic"]} />}>
                      <Route path="/mechanic" element={<MechanicDashboard />} />
                      <Route path="/mechanic/requests" element={<NearbyRequestsPage />} />
                    </Route>

                    <Route element={<ProtectedRoute roles={["shop_owner"]} />}>
                      <Route path="/shop" element={<ShopOwnerPortal />} />
                    </Route>

                    <Route element={<ProtectedRoute roles={["admin"]} />}>
                      <Route path="/admin" element={<AdminDashboard />} />
                      <Route path="/admin/mechanics" element={<AdminMechanicsPage />} />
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
