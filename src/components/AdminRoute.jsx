import React from "react";
import { Navigate, Outlet } from "react-router-dom";
import { isAdminUser, isAuthenticated } from "../utils/auth";

export default function AdminRoute() {
  if (!isAuthenticated()) {
    return <Navigate to="/login" replace />;
  }

  return isAdminUser() ? <Outlet /> : <Navigate to="/" replace />;
}
