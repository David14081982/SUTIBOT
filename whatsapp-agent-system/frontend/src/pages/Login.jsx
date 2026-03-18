// src/pages/Login.jsx
import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../store/AuthContext';
import { Bot } from 'lucide-react';

export default function Login() {
  const { login }  = useAuth();
  const navigate   = useNavigate();
  const [email, setEmail]       = useState('');
  const [password, setPassword] = useState('');
  const [error, setError]       = useState('');
  const [loading, setLoading]   = useState(false);

  useEffect(() => { localStorage.removeItem('token'); }, []);

  async function handleSubmit(e) {
    e.preventDefault();
    setError(''); setLoading(true);
    try {
      await login(email, password);
      navigate('/');
    } catch(err) {
      if (!err.response) setError('No se puede conectar al servidor. Verifica que el backend esté corriendo.');
      else setError(err.response?.data?.error || 'Error al iniciar sesión');
    } finally { setLoading(false); }
  }

  return (
    <div className="min-h-screen bg-surface flex items-center justify-center p-4" style={{background: 'linear-gradient(135deg, #f0f9e8 0%, #f0f2f5 50%, #e8f0fe 100%)'}}>

      {/* Decoración fondo */}
      <div className="absolute inset-0 overflow-hidden pointer-events-none">
        <div className="absolute top-1/4 left-1/4 w-64 h-64 bg-lime-200/30 rounded-full blur-3xl" />
        <div className="absolute bottom-1/4 right-1/4 w-48 h-48 bg-blue-200/20 rounded-full blur-3xl" />
      </div>

      <div className="relative w-full max-w-sm">
        {/* Logo */}
        <div className="text-center mb-8">
          <div className="inline-flex items-center justify-center w-16 h-16 bg-lime-500 rounded-2xl mb-4 shadow-card-md">
            <Bot className="w-8 h-8 text-white" />
          </div>
          <h1 className="text-2xl font-bold text-text-primary">WhatsApp Agent</h1>
          <p className="text-text-secondary text-sm mt-1">Panel de control de agentes</p>
        </div>

        {/* Card */}
        <div className="bg-surface-card rounded-2xl p-8 shadow-card-lg border border-surface-border">
          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <label className="block text-sm font-medium text-text-primary mb-2">Correo electrónico</label>
              <input type="email" value={email} onChange={e => setEmail(e.target.value)} required autoFocus
                className="w-full bg-surface-input border border-surface-border rounded-xl px-4 py-3 text-text-primary placeholder-text-muted text-sm
                           focus:outline-none focus:border-lime-400 focus:ring-2 focus:ring-lime-100 transition-all"
                placeholder="agente@empresa.com" />
            </div>

            <div>
              <label className="block text-sm font-medium text-text-primary mb-2">Contraseña</label>
              <input type="password" value={password} onChange={e => setPassword(e.target.value)} required
                className="w-full bg-surface-input border border-surface-border rounded-xl px-4 py-3 text-text-primary placeholder-text-muted text-sm
                           focus:outline-none focus:border-lime-400 focus:ring-2 focus:ring-lime-100 transition-all"
                placeholder="••••••••" />
            </div>

            {error && (
              <div className="bg-red-50 border border-red-200 rounded-xl p-3 text-sm text-red-600 flex items-start gap-2">
                <span className="mt-0.5">⚠️</span>
                <span>{error}</span>
              </div>
            )}

            <button type="submit" disabled={loading}
              className="w-full bg-lime-500 hover:bg-lime-600 active:bg-lime-700 disabled:opacity-50
                         text-white font-semibold rounded-xl py-3 text-sm transition-all duration-200
                         shadow-sm hover:shadow-md flex items-center justify-center gap-2">
              {loading
                ? <><span className="w-4 h-4 border-2 border-white/40 border-t-white rounded-full animate-spin" />Iniciando sesión...</>
                : 'Iniciar sesión'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
