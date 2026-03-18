// src/App.jsx
import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './store/AuthContext';
import { SocketProvider } from './store/SocketContext';
import Layout from './components/layout/Layout';
import Login from './pages/Login';
import Conversations from './pages/Conversations';
import Metrics from './pages/Metrics';
import Agents from './pages/Agents';
import FAQ from './pages/FAQ';
import WhatsApp from './pages/WhatsApp';
import Birthdays from './pages/Birthdays';
import Settings from './pages/Settings';
import Prestamos from './pages/Prestamos';
import KnowledgeBase from './pages/KnowledgeBase';

function RequireAuth({ children }) {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="min-h-screen bg-surface flex items-center justify-center">
        <div className="w-8 h-8 border-2 border-lime-200 border-t-lime-500 rounded-full animate-spin" />
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace />;
  return children;
}

function RequireAdmin({ children }) {
  const { user } = useAuth();
  if (user?.role !== 'admin') return <Navigate to="/" replace />;
  return children;
}

function RequireScreen({ screenKey, children }) {
  const { user, canAccess } = useAuth();
  if (user?.role === 'admin') return children;
  if (!canAccess(screenKey)) return <Navigate to="/" replace />;
  return children;
}

export default function App() {
  return (
    <AuthProvider>
      <SocketProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/login" element={<Login />} />

            <Route path="/" element={
              <RequireAuth>
                <Layout />
              </RequireAuth>
            }>
              <Route index element={
                <RequireScreen screenKey="conversations">
                  <Conversations />
                </RequireScreen>
              } />

              <Route path="metrics" element={
                <RequireScreen screenKey="metrics">
                  <Metrics />
                </RequireScreen>
              } />

              <Route path="agents" element={
                <RequireAdmin><Agents /></RequireAdmin>
              } />

              <Route path="faq" element={
                <RequireScreen screenKey="faq">
                  <FAQ />
                </RequireScreen>
              } />

              <Route path="whatsapp" element={
                <RequireScreen screenKey="whatsapp">
                  <WhatsApp />
                </RequireScreen>
              } />

              <Route path="birthdays" element={
                <RequireScreen screenKey="birthdays">
                  <Birthdays />
                </RequireScreen>
              } />

              <Route path="settings" element={<Settings />} />

              <Route path="prestamos" element={
                <RequireAdmin><Prestamos /></RequireAdmin>
              } />

              {/* Base de Conocimiento — solo admin */}
              <Route path="knowledge-base" element={
                <RequireAdmin><KnowledgeBase /></RequireAdmin>
              } />
            </Route>

            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
      </SocketProvider>
    </AuthProvider>
  );
}
