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
import PromptIA from './pages/PromptIA';
import LoanNotifications from './pages/LoanNotifications';
import AccountState from './pages/AccountState';
import HistorialPrestamos from './pages/HistorialPrestamos';
import AuditoriaPrestamos from './pages/AuditoriaPrestamos';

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
                <RequireScreen screenKey="agents"><Agents /></RequireScreen>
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

              <Route path="settings" element={
                <RequireScreen screenKey="settings"><Settings /></RequireScreen>
              } />

              <Route path="prestamos" element={
                <RequireScreen screenKey="prestamos"><Prestamos /></RequireScreen>
              } />

              <Route path="knowledge-base" element={
                <RequireScreen screenKey="knowledge-base"><KnowledgeBase /></RequireScreen>
              } />
              <Route path="prompt-ia" element={
                <RequireScreen screenKey="prompt-ia"><PromptIA /></RequireScreen>
              } />

              <Route path="loan-notifications" element={
                <RequireScreen screenKey="loan-notifications"><LoanNotifications /></RequireScreen>
              } />

              <Route path="account-state" element={
                <RequireScreen screenKey="account-state"><AccountState /></RequireScreen>
              } />

              <Route path="historial-prestamos" element={
                <RequireScreen screenKey="historial-prestamos"><HistorialPrestamos /></RequireScreen>
              } />

              <Route path="auditoria-prestamos" element={
                <RequireScreen screenKey="historial-prestamos"><AuditoriaPrestamos /></RequireScreen>
              } />
            </Route>

            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
      </SocketProvider>
    </AuthProvider>
  );
}
