import { BrowserRouter, Routes, Route, Link } from "react-router-dom";
import { useState, useEffect } from "react";
import AuthForm from "./components/AuthForm";

import MoviesList from "./components/MoviesList";
import ProtectedRoute from "./components/ProtectedRoute";
import AdminRoute from "./components/AdminRoute";
import UpcomingMovies from "./components/upcomingMovies";
import MovieDescription from "./components/MovieDescription";
import NowPlayingMovies from "./components/NowPlayingMovies";
import SeatBooking from "./components/SeatBooking";
import ShowtimeSelection from "./components/ShowtimeSelection";
import CheckoutPage from './components/checkoutPage';
import BookingSuccess from './components/BookingSuccess';
import ReservationsPage from './components/ReservationsPage';
import AdminShowtimeManager from "./components/AdminShowtimeManager";
import MyShowtimeRequests from "./components/MyShowtimeRequests";
import AdminShowtimeRequests from "./components/AdminShowtimeRequests";
import heroImg from "./assets/hero.png";
import { isAdminUser, isAuthenticated as hasAccessToken } from "./utils/auth";

export default function App() {
  const [isAuthenticated, setIsAuthenticated] = useState(hasAccessToken());
  const [isAdmin, setIsAdmin] = useState(isAdminUser());

  useEffect(() => {
    const syncAuthState = () => {
      setIsAuthenticated(hasAccessToken());
      setIsAdmin(isAdminUser());
    };

    const onStorage = () => syncAuthState();
    const onAuth = () => syncAuthState();

    window.addEventListener("storage", onStorage);
    window.addEventListener("auth", onAuth);

    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("auth", onAuth);
    };
  }, []);

  function handleLogout() {
    localStorage.removeItem("accessToken");
    localStorage.removeItem("userRole");
    setIsAuthenticated(false);
    setIsAdmin(false);
    window.location.href = "/login";
  }

  return (
    <BrowserRouter>
      <header className="header attractive-header">
        <div className="header-left">
          <Link to="/" className="header-logo-link">
            <img src={heroImg} alt="Movie System Logo" className="header-logo" />
            <span className="header-title">Movie System</span>
          </Link>
        </div>
        <nav className="header-nav">
          {!isAuthenticated ? (
            <>
              <Link to="/login">Login</Link>
              <Link to="/signup">Sign Up</Link>
            </>
          ) : (
            <>
              <Link to="/reservations">My Reservations</Link>
              {!isAdmin && <Link to="/me/showtime-requests">My Showtime Requests</Link>}
              {isAdmin && <Link to="/admin/showtimes">Admin</Link>}
              {isAdmin && <Link to="/admin/showtime-requests">Showtime Requests</Link>}
              <button className="header-logout-btn" onClick={handleLogout}>Logout</button>
            </>
          )}
        </nav>
      </header>
      <main className="app-main">
        <Routes>
          <Route path="/" element={
            <>
              <NowPlayingMovies />
              <div className="section-divider" />
              <UpcomingMovies />
            </>
          } />
          <Route path="/login" element={<AuthForm mode="login" />} />
          <Route path="/signup" element={<AuthForm mode="signup" />} />
          <Route path="/booking-success" element={<BookingSuccess />} />
          <Route element={<ProtectedRoute />}>
            <Route path="/movies" element={<MoviesList />} />
            <Route path="/reservations" element={<ReservationsPage />} />
            <Route path="/me/showtime-requests" element={<MyShowtimeRequests />} />
            <Route path="/movie/:id/book" element={<ShowtimeSelection />} />
            <Route path="/movie/:id/book/seats" element={<SeatBooking />} />
            <Route path="/checkout" element={<CheckoutPage />} />
          </Route>
          <Route element={<AdminRoute />}>
            <Route path="/admin/showtimes" element={<AdminShowtimeManager />} />
            <Route path="/admin/showtime-requests" element={<AdminShowtimeRequests />} />
          </Route>
          <Route path="/movie/:id" element={<MovieDescription />} />
          {/* Add other routes here */}
        </Routes>
      </main>
    </BrowserRouter>
  );
}