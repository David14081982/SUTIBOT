// src/pages/HistorialPrestamos.jsx
import React, { useState, useEffect, useCallback } from 'react';
import API from '../lib/api';
import {
  History, CheckCircle, XCircle, RefreshCw, Search,
  ChevronLeft, ChevronRight, Filter, X,
} from 'lucide-react';
import clsx from 'clsx';

const PAGE_SIZE = 20;

export default function HistorialPrestamos() {
  const [rows,       setRows]       = useState([]);
  const [stats,      setStats]      = useState(null);
  const [total,      setTotal]      = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [page,       setPage]       = useState(1);
  const [loading,    setLoading]    = useState(false);
  const [error,      setError]      = useState(null);

  // Filtros
  const [search,    setSearch]    = useState('');
  const [status,    setStatus]    = useState('');
  const [dateFrom,  setDateFrom]  = useState('');
  const [dateTo,    setDateTo]    = useState('');

  // Valores aplicados (se actualizan al buscar)
  const [applied, setApplied] = useState({ search: '', status: '', dateFrom: '', dateTo: '' });

  const hasActiveFilters = applied.search || applied.status || applied.dateFrom || applied.dateTo;

  const load = useCallback(async (p = 1, filters = applied) => {
    setLoading(true);
    setError(null);
    try {
      const params = { page: p, limit: PAGE_SIZE };
      if (filters.status)   params.status    = filters.status;
      if (filters.search)   params.search    = filters.search;
      if (filters.dateFrom) params.date_from = filters.dateFrom;
      if (filters.dateTo)   params.date_to   = filters.dateTo;

      const [histRes, statsRes] = await Promise.all([
        API.get('/loans/history', { params }),
        API.get('/loans/stats'),
      ]);
      setRows(histRes.data.data);
      setTotal(histRes.data.total);
      setTotalPages(histRes.data.totalPages);
      setPage(p);
      setStats(statsRes.data);
    } catch(err) {
      setError(err.response?.data?.error || 'Error al cargar historial');
    } finally {
      setLoading(false);
    }
  }, [applied]);

  useEffect(() => { load(1, { search: '', status: '', dateFrom: '', dateTo: '' }); }, []);

  function applyFilters() {
    const f = { search, status, dateFrom, dateTo };
    setApplied(f);
    load(1, f);
  }

  function clearFilters() {
    setSearch(''); setStatus(''); setDateFrom(''); setDateTo('');
    const empty = { search: '', status: '', dateFrom: '', dateTo: '' };
    setApplied(empty);
    load(1, empty);
  }

  function handlePageChange(p) {
    load(p, applied);
  }

  const statCards = stats ? [
    { label: 'Total registros', value: stats.total,  color: 'text-text-secondary' },
    { label: 'Enviados',        value: stats.sent,   color: 'text-lime-700'       },
    { label: 'Errores',         value: stats.errors, color: 'text-red-600'        },
    { label: 'Hoy',             value: stats.today,  color: 'text-blue-600'       },
  ] : [];

  return (
    <div className="p-6 max-w-5xl mx-auto">

      {/* Header */}
      <div className="mb-6">
        <div className="flex items-center gap-3 mb-1">
          <div className="w-8 h-8 bg-lime-50 border border-lime-200 rounded-xl flex items-center justify-center">
            <History className="w-4 h-4 text-lime-700" />
          </div>
          <h1 className="text-xl font-bold text-text-primary">Historial de Préstamos</h1>
        </div>
        <p className="text-text-muted text-sm ml-11">
          Registro completo de notificaciones enviadas a titulares de préstamos
        </p>
      </div>

      {/* Stats */}
      {stats && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-6">
          {statCards.map(s => (
            <div key={s.label} className="bg-surface-card border border-surface-border rounded-2xl px-4 py-3 text-center shadow-card">
              <p className={clsx('text-2xl font-bold', s.color)}>{s.value}</p>
              <p className="text-text-muted text-xs mt-0.5">{s.label}</p>
            </div>
          ))}
        </div>
      )}

      {/* Filtros */}
      <div className="bg-surface-card border border-surface-border rounded-2xl p-4 mb-4 shadow-card">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">

          {/* Búsqueda */}
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-text-muted" />
            <input
              type="text"
              placeholder="Nombre o ID préstamo…"
              value={search}
              onChange={e => setSearch(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && applyFilters()}
              className="w-full pl-9 pr-3 py-2 text-sm bg-surface border border-surface-border rounded-xl focus:outline-none focus:border-lime-400 text-text-primary placeholder:text-text-muted"
            />
          </div>

          {/* Estado */}
          <div className="relative">
            <Filter className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-text-muted" />
            <select
              value={status}
              onChange={e => setStatus(e.target.value)}
              className="w-full pl-9 pr-3 py-2 text-sm bg-surface border border-surface-border rounded-xl focus:outline-none focus:border-lime-400 text-text-primary appearance-none"
            >
              <option value="">Todos los estados</option>
              <option value="sent">Enviados</option>
              <option value="error">Errores</option>
            </select>
          </div>

          {/* Desde */}
          <div>
            <input
              type="date"
              value={dateFrom}
              onChange={e => setDateFrom(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-surface border border-surface-border rounded-xl focus:outline-none focus:border-lime-400 text-text-primary"
            />
          </div>

          {/* Hasta */}
          <div>
            <input
              type="date"
              value={dateTo}
              onChange={e => setDateTo(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-surface border border-surface-border rounded-xl focus:outline-none focus:border-lime-400 text-text-primary"
            />
          </div>
        </div>

        <div className="flex items-center justify-between mt-3 pt-3 border-t border-surface-border">
          <span className="text-xs text-text-muted">
            {hasActiveFilters ? `${total} resultado(s) encontrado(s)` : `${total} registro(s) en total`}
          </span>
          <div className="flex gap-2">
            {hasActiveFilters && (
              <button onClick={clearFilters}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs text-text-secondary bg-surface border border-surface-border hover:bg-surface-hover rounded-xl transition-colors">
                <X className="w-3.5 h-3.5" />
                Limpiar
              </button>
            )}
            <button onClick={applyFilters} disabled={loading}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs text-white bg-lime-500 hover:bg-lime-600 disabled:opacity-50 rounded-xl transition-colors font-medium">
              {loading
                ? <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                : <Search className="w-3.5 h-3.5" />}
              Buscar
            </button>
          </div>
        </div>
      </div>

      {/* Error */}
      {error && (
        <div className="bg-red-50 border border-red-200 rounded-2xl p-4 mb-4 flex items-center gap-3">
          <XCircle className="w-5 h-5 text-red-600 flex-shrink-0" />
          <p className="text-sm text-red-600">{error}</p>
        </div>
      )}

      {/* Tabla */}
      <div className="bg-surface-card border border-surface-border rounded-2xl shadow-card overflow-hidden">
        {loading && rows.length === 0 ? (
          <div className="flex items-center justify-center py-20">
            <RefreshCw className="w-6 h-6 text-text-muted animate-spin" />
          </div>
        ) : rows.length === 0 ? (
          <div className="text-center py-20 text-text-muted">
            <History className="w-12 h-12 mx-auto mb-3 opacity-30" />
            <p className="font-medium">Sin registros</p>
            <p className="text-sm mt-1">
              {hasActiveFilters
                ? 'Ningún registro coincide con los filtros aplicados'
                : 'Aún no se han enviado notificaciones de préstamos'}
            </p>
            {hasActiveFilters && (
              <button onClick={clearFilters}
                className="mt-4 px-4 py-2 text-sm bg-surface border border-surface-border hover:bg-surface-hover rounded-xl transition-colors text-text-secondary">
                Limpiar filtros
              </button>
            )}
          </div>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-surface-border bg-surface">
                <th className="text-left text-text-muted font-medium px-5 py-3">Titular</th>
                <th className="text-left text-text-muted font-medium px-5 py-3 hidden md:table-cell">ID Préstamo</th>
                <th className="text-left text-text-muted font-medium px-5 py-3 hidden lg:table-cell">Teléfono</th>
                <th className="text-center text-text-muted font-medium px-5 py-3">Estado</th>
                <th className="text-right text-text-muted font-medium px-5 py-3">Fecha de envío</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(entry => (
                <tr key={entry.id} className="border-b border-surface-border last:border-0 hover:bg-surface-hover transition-colors">
                  <td className="px-5 py-3">
                    <div className="flex items-center gap-2">
                      <div className="w-8 h-8 bg-lime-50 text-lime-700 rounded-full flex items-center justify-center text-xs font-bold flex-shrink-0">
                        {entry.nombre?.[0]?.toUpperCase() || '?'}
                      </div>
                      <p className="font-medium text-text-primary">{entry.nombre}</p>
                    </div>
                  </td>
                  <td className="px-5 py-3 text-text-secondary hidden md:table-cell font-mono text-xs">
                    {entry.loan_id}
                  </td>
                  <td className="px-5 py-3 text-text-secondary hidden lg:table-cell">
                    {entry.telefono}
                  </td>
                  <td className="px-5 py-3 text-center">
                    {entry.status === 'sent' ? (
                      <span className="inline-flex items-center gap-1 text-xs bg-lime-50 text-lime-700 border border-lime-200 px-2.5 py-1 rounded-full font-medium">
                        <CheckCircle className="w-3 h-3" /> Enviado
                      </span>
                    ) : (
                      <span
                        className="inline-flex items-center gap-1 text-xs bg-red-50 text-red-600 border border-red-200 px-2.5 py-1 rounded-full font-medium cursor-help"
                        title={entry.error_message || 'Error desconocido'}
                      >
                        <XCircle className="w-3 h-3" /> Error
                      </span>
                    )}
                    {entry.status === 'error' && entry.error_message && (
                      <p className="text-xs text-red-500 mt-1 max-w-[180px] truncate" title={entry.error_message}>
                        {entry.error_message}
                      </p>
                    )}
                  </td>
                  <td className="px-5 py-3 text-right text-text-muted text-xs whitespace-nowrap">
                    {new Date(entry.sent_at).toLocaleString('es-MX', {
                      day: '2-digit', month: 'short', year: 'numeric',
                      hour: '2-digit', minute: '2-digit',
                    })}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Paginación */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between mt-4">
          <p className="text-xs text-text-muted">
            Página {page} de {totalPages} · {total} registro(s)
          </p>
          <div className="flex gap-1">
            <button
              onClick={() => handlePageChange(page - 1)}
              disabled={page === 1 || loading}
              className="p-2 rounded-xl border border-surface-border bg-surface-card hover:bg-surface-hover disabled:opacity-40 transition-colors text-text-secondary"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>

            {Array.from({ length: Math.min(5, totalPages) }, (_, i) => {
              let p;
              if (totalPages <= 5) {
                p = i + 1;
              } else if (page <= 3) {
                p = i + 1;
              } else if (page >= totalPages - 2) {
                p = totalPages - 4 + i;
              } else {
                p = page - 2 + i;
              }
              return (
                <button key={p}
                  onClick={() => handlePageChange(p)}
                  disabled={loading}
                  className={clsx(
                    'w-9 h-9 rounded-xl text-xs font-medium border transition-colors',
                    p === page
                      ? 'bg-lime-50 text-lime-700 border-lime-200'
                      : 'bg-surface-card text-text-secondary border-surface-border hover:bg-surface-hover'
                  )}>
                  {p}
                </button>
              );
            })}

            <button
              onClick={() => handlePageChange(page + 1)}
              disabled={page === totalPages || loading}
              className="p-2 rounded-xl border border-surface-border bg-surface-card hover:bg-surface-hover disabled:opacity-40 transition-colors text-text-secondary"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
