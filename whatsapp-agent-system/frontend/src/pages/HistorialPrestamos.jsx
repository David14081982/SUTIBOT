// src/pages/HistorialPrestamos.jsx
import React, { useState, useEffect, useRef } from 'react';
import API from '../lib/api';
import {
  History, User, Search, ChevronRight, ChevronLeft,
  RefreshCw, AlertCircle, DollarSign, Calendar, Hash,
  Phone, CreditCard, Users, X, ArrowUp, ArrowDown,
  ArrowUpDown, SlidersHorizontal, Pencil, Save, Plus,
  CheckCircle, Trash2,
} from 'lucide-react';
import clsx from 'clsx';

// ─── Panel izquierdo: lista de usuarios ────────────────────────────────────────
function UserList({ users, loading, error, selected, onSelect }) {
  const [search, setSearch] = useState('');

  const filtered = users.filter(u =>
    u.nombre.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="px-4 py-3 border-b border-surface-border flex-shrink-0">
        <p className="text-xs font-semibold text-text-muted uppercase tracking-wide mb-2">
          Titulares
        </p>
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-text-muted" />
          <input
            type="text"
            placeholder="Buscar titular…"
            value={search}
            onChange={e => setSearch(e.target.value)}
            className="w-full pl-8 pr-3 py-1.5 text-xs bg-surface border border-surface-border rounded-lg focus:outline-none focus:border-lime-400 text-text-primary placeholder:text-text-muted"
          />
        </div>
      </div>

      {/* Lista */}
      <div className="flex-1 overflow-y-auto">
        {loading && (
          <div className="flex items-center justify-center py-10">
            <RefreshCw className="w-5 h-5 text-text-muted animate-spin" />
          </div>
        )}
        {error && !loading && (
          <div className="p-4 text-center">
            <AlertCircle className="w-8 h-8 text-red-400 mx-auto mb-2" />
            <p className="text-xs text-red-500">{error}</p>
          </div>
        )}
        {!loading && !error && filtered.length === 0 && (
          <div className="p-4 text-center text-text-muted">
            <Users className="w-8 h-8 mx-auto mb-2 opacity-30" />
            <p className="text-xs">{search ? 'Sin resultados' : 'Sin titulares'}</p>
          </div>
        )}
        {!loading && !error && filtered.map(u => (
          <button
            key={u.nombre}
            onClick={() => onSelect(u.nombre)}
            className={clsx(
              'w-full flex items-center gap-2.5 px-4 py-2.5 text-left border-b border-surface-border transition-colors',
              selected === u.nombre
                ? 'bg-lime-50 border-l-2 border-l-lime-500'
                : 'hover:bg-surface-hover'
            )}
          >
            <div className="w-7 h-7 rounded-full bg-lime-100 flex items-center justify-center flex-shrink-0">
              <span className="text-lime-700 text-xs font-bold">
                {u.nombre[0]?.toUpperCase()}
              </span>
            </div>
            <div className="flex-1 min-w-0">
              <p className={clsx(
                'text-xs font-medium truncate',
                selected === u.nombre ? 'text-lime-700' : 'text-text-primary'
              )}>
                {u.nombre}
              </p>
              <p className="text-xs text-text-muted">
                {u.total_prestamos} préstamo{u.total_prestamos !== 1 ? 's' : ''}
              </p>
            </div>
            {selected === u.nombre && (
              <ChevronRight className="w-3.5 h-3.5 text-lime-500 flex-shrink-0" />
            )}
          </button>
        ))}
      </div>

      {!loading && !error && users.length > 0 && (
        <div className="px-4 py-2 border-t border-surface-border flex-shrink-0">
          <p className="text-xs text-text-muted text-center">
            {filtered.length} titular{filtered.length !== 1 ? 'es' : ''}
            {search ? ` de ${users.length}` : ''}
          </p>
        </div>
      )}
    </div>
  );
}

// ─── Helpers numéricos ────────────────────────────────────────────────────────
function parseAmount(str) {
  if (!str) return 0;
  const n = parseFloat(String(str).replace(/[^0-9.]/g, ''));
  return isNaN(n) ? 0 : n;
}

function formatCurrency(amount) {
  if (amount === 0) return '—';
  return new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 }).format(amount);
}

const INACTIVE_STATUSES = ['pagado', 'liquidado', 'cancelado', 'cerrado', 'vencido'];
function isActive(loan) {
  if (!loan.estatus) return true;
  return !INACTIVE_STATUSES.some(s => loan.estatus.toLowerCase().includes(s));
}

// ─── Helper: parsear fecha DD/MM/YYYY o YYYY-MM-DD a timestamp ───────────────
function parseDate(str) {
  if (!str) return 0;
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return new Date(str).getTime();
  if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(str)) {
    const [d, m, y] = str.split('/');
    return new Date(`${y}-${m.padStart(2,'0')}-${d.padStart(2,'0')}`).getTime();
  }
  return 0;
}

// ─── Préstamos del usuario ──────────────────────────────────────────────────────
function LoanList({ nombre, loans, loading, error, onSelect, selectedLoanId }) {
  const [filterFondo,   setFilterFondo]   = useState('');
  const [filterEstatus, setFilterEstatus] = useState('');
  const [sortBy,        setSortBy]        = useState('');
  const [sortDir,       setSortDir]       = useState('asc');
  const scrollRef = useRef(null);

  // ESC para limpiar filtros
  useEffect(() => {
    function onKey(e) { if (e.key === 'Escape') clearAll(); }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  function clearAll() {
    setFilterFondo(''); setFilterEstatus('');
    setSortBy('');      setSortDir('asc');
  }

  function toggleSort(field) {
    if (sortBy !== field)       { setSortBy(field); setSortDir('asc'); }
    else if (sortDir === 'asc') { setSortDir('desc'); }
    else                        { setSortBy(''); setSortDir('asc'); }
  }

  if (loading) return (
    <div className="flex items-center justify-center h-full">
      <RefreshCw className="w-6 h-6 text-text-muted animate-spin" />
    </div>
  );
  if (error) return (
    <div className="flex flex-col items-center justify-center h-full text-center p-6">
      <AlertCircle className="w-10 h-10 text-red-400 mb-3" />
      <p className="text-sm text-red-500">{error}</p>
    </div>
  );

  // ── KPIs ────────────────────────────────────────────────────────────────────
  const activeLoans    = loans.filter(isActive);
  const totalPrestado  = loans.reduce((acc, l) => acc + parseAmount(l.cantidad), 0);
  const deudaActiva    = activeLoans.reduce((acc, l) => acc + parseAmount(l.total_a_pagar), 0);
  const cuotaQuincenal = activeLoans.reduce((acc, l) => {
    const plazo = parseFloat(l.plazo) || 0;
    return acc + (plazo > 0 ? parseAmount(l.total_a_pagar) / plazo : 0);
  }, 0);
  const kpis = [
    { label: 'Total préstamos', value: loans.length,              sub: `${activeLoans.length} activo${activeLoans.length !== 1 ? 's' : ''}`, color: 'text-text-primary', bg: 'bg-surface'   },
    { label: 'Total prestado',  value: formatCurrency(totalPrestado),  sub: 'suma de montos',          color: 'text-blue-700',        bg: 'bg-blue-50'  },
    { label: 'Deuda activa',    value: formatCurrency(deudaActiva),    sub: 'total a pagar activos',   color: 'text-amber-700',       bg: 'bg-amber-50' },
    { label: 'Cuota quincenal', value: formatCurrency(cuotaQuincenal), sub: 'acumulada activos',       color: 'text-lime-700',        bg: 'bg-lime-50'  },
  ];

  // ── Opciones únicas para dropdowns ──────────────────────────────────────────
  const fondoOptions   = [...new Set(loans.map(l => l.fondo).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'));
  const estatusOptions = [...new Set(loans.map(l => l.estatus).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'));

  // ── Filtrado + ordenamiento ──────────────────────────────────────────────────
  const filtered = [...loans]
    .filter(l => !filterFondo   || l.fondo   === filterFondo)
    .filter(l => !filterEstatus || l.estatus === filterEstatus)
    .sort((a, b) => {
      if (!sortBy) return 0;
      if (sortBy === 'inicio_descuento') {
        const diff = parseDate(a.inicio_descuento) - parseDate(b.inicio_descuento);
        return sortDir === 'asc' ? diff : -diff;
      }
      const va  = (a[sortBy] || '').toString();
      const vb  = (b[sortBy] || '').toString();
      const cmp = va.localeCompare(vb, 'es');
      return sortDir === 'asc' ? cmp : -cmp;
    });

  const hasFilters = !!(filterFondo || filterEstatus || sortBy);

  // ── Icono de ordenamiento ────────────────────────────────────────────────────
  function SortIcon({ field }) {
    if (sortBy !== field) return <ArrowUpDown className="w-3 h-3 opacity-30" />;
    return sortDir === 'asc'
      ? <ArrowUp   className="w-3 h-3 text-lime-600" />
      : <ArrowDown className="w-3 h-3 text-lime-600" />;
  }

  return (
    <div className="flex flex-col h-full">

      {/* ── Header usuario ─────────────────────────────────────────────────── */}
      <div className="px-6 py-4 border-b border-surface-border flex-shrink-0 bg-white">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-full bg-lime-100 flex items-center justify-center">
            <span className="text-lime-700 text-sm font-bold">{nombre[0]?.toUpperCase()}</span>
          </div>
          <div>
            <h2 className="text-base font-bold text-text-primary">{nombre}</h2>
            <p className="text-xs text-text-muted">{loans.length} préstamo{loans.length !== 1 ? 's' : ''}</p>
          </div>
        </div>
      </div>

      {/* ── KPI cards ──────────────────────────────────────────────────────── */}
      {loans.length > 0 && (
        <div className="px-4 pt-4 pb-2 grid grid-cols-2 gap-2 flex-shrink-0 border-b border-surface-border bg-white">
          {kpis.map(k => (
            <div key={k.label} className={`${k.bg} rounded-xl px-3 py-2.5 border border-surface-border`}>
              <p className="text-xs mb-0.5" style={{ color: '#252729' }}>{k.label}</p>
              <p className={`text-sm font-bold ${k.color} leading-tight`}>{k.value}</p>
              <p className="text-xs text-text-muted mt-0.5">{k.sub}</p>
            </div>
          ))}
        </div>
      )}

      {/* ── Panel de filtros fijo ───────────────────────────────────────────── */}
      {loans.length > 0 && (
        <div className="flex-shrink-0 border-b border-surface-border bg-surface px-4 py-3 space-y-2.5">

          {/* Fila 1: Fondo + Estatus */}
          <div className="grid grid-cols-2 gap-2">

            {/* Fondo */}
            <div>
              <button
                onClick={() => toggleSort('fondo')}
                className={clsx(
                  'flex items-center gap-1 mb-1.5 text-xs font-medium transition-colors',
                  sortBy === 'fondo' ? 'text-lime-700' : 'text-text-secondary hover:text-lime-600'
                )}
              >
                Fondo <SortIcon field="fondo" />
              </button>
              <select
                value={filterFondo}
                onChange={e => setFilterFondo(e.target.value)}
                className={clsx(
                  'w-full text-xs border rounded-lg px-2 py-1.5 focus:outline-none focus:border-lime-400 transition-colors',
                  filterFondo
                    ? 'bg-lime-50 border-lime-300 text-lime-700 font-medium'
                    : 'bg-surface-card border-surface-border text-text-primary'
                )}
              >
                <option value="">Todos</option>
                {fondoOptions.map(v => <option key={v} value={v}>{v}</option>)}
              </select>
            </div>

            {/* Estatus */}
            <div>
              <button
                onClick={() => toggleSort('estatus')}
                className={clsx(
                  'flex items-center gap-1 mb-1.5 text-xs font-medium transition-colors',
                  sortBy === 'estatus' ? 'text-lime-700' : 'text-text-secondary hover:text-lime-600'
                )}
              >
                Estatus <SortIcon field="estatus" />
              </button>
              <select
                value={filterEstatus}
                onChange={e => setFilterEstatus(e.target.value)}
                className={clsx(
                  'w-full text-xs border rounded-lg px-2 py-1.5 focus:outline-none focus:border-lime-400 transition-colors',
                  filterEstatus
                    ? 'bg-lime-50 border-lime-300 text-lime-700 font-medium'
                    : 'bg-surface-card border-surface-border text-text-primary'
                )}
              >
                <option value="">Todos</option>
                {estatusOptions.map(v => <option key={v} value={v}>{v}</option>)}
              </select>
            </div>
          </div>

          {/* Fila 2: Inicio descuento + contador + limpiar */}
          <div className="flex items-center gap-2">
            <button
              onClick={() => toggleSort('inicio_descuento')}
              className={clsx(
                'flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-lg border transition-colors',
                sortBy === 'inicio_descuento'
                  ? 'bg-lime-50 border-lime-300 text-lime-700 font-medium'
                  : 'bg-surface-card border-surface-border text-text-secondary hover:border-lime-300 hover:text-lime-600'
              )}
            >
              <Calendar className="w-3 h-3" />
              Inicio descuento
              <SortIcon field="inicio_descuento" />
            </button>

            <div className="flex items-center gap-2 ml-auto">
              <span className={clsx(
                'text-xs tabular-nums',
                hasFilters ? 'text-lime-700 font-semibold' : 'text-text-muted'
              )}>
                {filtered.length}{hasFilters && ` de ${loans.length}`}
              </span>

              {hasFilters && (
                <button
                  onClick={clearAll}
                  title="Limpiar filtros (ESC)"
                  className="flex items-center gap-1 text-xs text-text-secondary hover:text-red-500 px-2 py-1 rounded-lg border border-surface-border hover:border-red-200 bg-surface-card transition-colors"
                >
                  <X className="w-3 h-3" />
                  Limpiar
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ── Lista de préstamos ─────────────────────────────────────────────── */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto p-4 space-y-3">

        {loans.length === 0 && (
          <div className="text-center py-12 text-text-muted">
            <DollarSign className="w-10 h-10 mx-auto mb-2 opacity-30" />
            <p className="text-sm">Sin préstamos registrados</p>
          </div>
        )}

        {loans.length > 0 && filtered.length === 0 && (
          <div className="text-center py-12 text-text-muted">
            <SlidersHorizontal className="w-10 h-10 mx-auto mb-2 opacity-30" />
            <p className="text-sm font-medium text-text-primary">Sin resultados</p>
            <p className="text-xs mt-1">Ningún préstamo coincide con los filtros activos</p>
            <button
              onClick={clearAll}
              className="mt-3 text-xs text-lime-600 hover:text-lime-700 hover:underline"
            >
              Limpiar filtros
            </button>
          </div>
        )}

        {filtered.map(loan => (
          <button
            key={loan.loan_id}
            onClick={() => onSelect(loan.loan_id)}
            className={clsx(
              'w-full text-left rounded-2xl border p-4 transition-all',
              selectedLoanId === loan.loan_id
                ? 'bg-lime-50 border-lime-300 shadow-sm'
                : 'bg-surface-card border-surface-border hover:bg-surface-hover hover:border-lime-200'
            )}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex-1 min-w-0">
                <div className="flex items-center flex-wrap gap-1.5 mb-2">
                  <span className="text-xs font-mono bg-surface border border-surface-border px-2 py-0.5 rounded-lg text-text-secondary">
                    #{loan.loan_id}
                  </span>
                  {loan.fondo && (
                    <span className={clsx(
                      'text-xs px-2 py-0.5 rounded-full border',
                      filterFondo === loan.fondo
                        ? 'bg-lime-50 text-lime-700 border-lime-300'
                        : 'bg-blue-50 text-blue-700 border-blue-200'
                    )}>
                      {loan.fondo}
                    </span>
                  )}
                  {loan.estatus && (
                    <span className={clsx(
                      'text-xs px-2 py-0.5 rounded-full border',
                      filterEstatus === loan.estatus
                        ? 'bg-lime-50 text-lime-700 border-lime-300'
                        : 'bg-surface text-text-muted border-surface-border'
                    )}>
                      {loan.estatus}
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
                  <div className="flex items-center gap-1 text-text-secondary">
                    <DollarSign className="w-3 h-3 text-text-muted" />
                    <span className="font-medium text-text-primary">{loan.cantidad || '—'}</span>
                  </div>
                  <div className="flex items-center gap-1 text-text-secondary">
                    <CreditCard className="w-3 h-3 text-text-muted" />
                    <span>Total: {loan.total_a_pagar || '—'}</span>
                  </div>
                  <div className="flex items-center gap-1 text-text-secondary">
                    <Hash className="w-3 h-3 text-text-muted" />
                    <span>{loan.plazo ? `${loan.plazo} pagos` : '—'}</span>
                  </div>
                  {loan.fecha_autorizacion && (
                    <div className="flex items-center gap-1 text-text-secondary">
                      <Calendar className="w-3 h-3 text-text-muted" />
                      <span>{loan.fecha_autorizacion}</span>
                    </div>
                  )}
                  {loan.inicio_descuento && (
                    <div className="flex items-center gap-1 text-text-secondary col-span-2">
                      <Calendar className={clsx('w-3 h-3', sortBy === 'inicio_descuento' ? 'text-lime-500' : 'text-text-muted')} />
                      <span className="text-text-muted">Inicio desc.:</span>
                      <span className="font-medium text-text-primary">{loan.inicio_descuento}</span>
                    </div>
                  )}
                </div>
              </div>
              <ChevronRight className={clsx(
                'w-4 h-4 flex-shrink-0 mt-1 transition-colors',
                selectedLoanId === loan.loan_id ? 'text-lime-500' : 'text-text-muted'
              )} />
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}

// ─── Tabla de amortización ──────────────────────────────────────────────────────
function AmortizationView({ loanId, onBack }) {
  const [loan,    setLoan]    = useState(null);
  const [loading, setLoading] = useState(true);
  const [error,   setError]   = useState(null);

  useEffect(() => {
    setLoading(true); setError(null); setLoan(null);
    API.get(`/loans/catalog/${encodeURIComponent(loanId)}`)
      .then(({ data }) => setLoan(data))
      .catch(err => setError(err.response?.data?.error || 'Error al cargar préstamo'))
      .finally(() => setLoading(false));
  }, [loanId]);

  if (loading) return (
    <div className="flex items-center justify-center h-full">
      <RefreshCw className="w-6 h-6 text-text-muted animate-spin" />
    </div>
  );
  if (error) return (
    <div className="flex flex-col items-center justify-center h-full text-center p-6">
      <AlertCircle className="w-10 h-10 text-red-400 mb-3" />
      <p className="text-sm text-red-500">{error}</p>
      <button onClick={onBack} className="mt-3 text-xs text-text-muted hover:text-text-primary">
        ← Volver
      </button>
    </div>
  );

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="px-6 py-4 border-b border-surface-border flex-shrink-0">
        <button onClick={onBack}
          className="flex items-center gap-1 text-xs text-text-muted hover:text-lime-600 mb-3 transition-colors">
          <ChevronLeft className="w-3.5 h-3.5" /> Volver a préstamos
        </button>
        <h2 className="text-base font-bold text-text-primary mb-1">{loan.nombre}</h2>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-mono bg-surface border border-surface-border px-2 py-0.5 rounded-lg text-text-secondary">
            #{loan.loan_id}
          </span>
          {loan.fondo && (
            <span className="text-xs bg-blue-50 text-blue-700 border border-blue-200 px-2 py-0.5 rounded-full">
              {loan.fondo}
            </span>
          )}
          {loan.estatus && (
            <span className="text-xs bg-surface text-text-muted border border-surface-border px-2 py-0.5 rounded-full">
              {loan.estatus}
            </span>
          )}
        </div>
      </div>

      {/* Resumen */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-0 border-b border-surface-border flex-shrink-0">
        {[
          { label: 'Monto',      value: loan.cantidad      || '—', icon: DollarSign },
          { label: 'Total pagar',value: loan.total_a_pagar || '—', icon: CreditCard },
          { label: 'Plazo',      value: loan.plazo ? `${loan.plazo} pagos` : '—', icon: Hash },
          { label: 'WhatsApp',   value: loan.whatsapp !== 'SIN_TELEFONO' ? loan.whatsapp : '—', icon: Phone },
        ].map(s => (
          <div key={s.label} className="px-5 py-3 border-r border-surface-border last:border-0">
            <div className="flex items-center gap-1.5 mb-0.5">
              <s.icon className="w-3 h-3 text-text-muted" />
              <p className="text-xs text-text-muted">{s.label}</p>
            </div>
            <p className="text-sm font-semibold text-text-primary truncate">{s.value}</p>
          </div>
        ))}
      </div>

      {/* Tabla amortización */}
      <div className="flex-1 overflow-y-auto">
        <div className="px-6 py-3 border-b border-surface-border bg-surface flex-shrink-0">
          <p className="text-xs font-semibold text-text-secondary uppercase tracking-wide">
            Tabla de amortización · {loan.amortizacion?.length || 0} pagos
          </p>
        </div>

        {(!loan.amortizacion || loan.amortizacion.length === 0) ? (
          <div className="text-center py-12 text-text-muted">
            <Calendar className="w-10 h-10 mx-auto mb-2 opacity-30" />
            <p className="text-sm">Sin tabla de amortización disponible</p>
          </div>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-surface-border bg-surface sticky top-0">
                <th className="text-left text-text-muted font-medium px-6 py-2.5 text-xs">#</th>
                <th className="text-left text-text-muted font-medium px-6 py-2.5 text-xs">Fecha de pago</th>
                <th className="text-right text-text-muted font-medium px-6 py-2.5 text-xs">Cuota</th>
              </tr>
            </thead>
            <tbody>
              {loan.amortizacion.map((row, idx) => (
                <tr key={idx} className={clsx(
                  'border-b border-surface-border last:border-0 transition-colors',
                  idx % 2 === 0 ? 'bg-surface-card' : 'bg-surface'
                )}>
                  <td className="px-6 py-2.5 text-text-muted text-xs">{idx + 1}</td>
                  <td className="px-6 py-2.5 text-text-primary font-medium text-xs">
                    <div className="flex items-center gap-2">
                      <Calendar className="w-3 h-3 text-text-muted flex-shrink-0" />
                      {row.fecha}
                    </div>
                  </td>
                  <td className="px-6 py-2.5 text-right font-semibold text-lime-700 text-xs">
                    {row.cuota}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

// ─── Página principal ───────────────────────────────────────────────────────────
export default function HistorialPrestamos() {
  const [users,        setUsers]        = useState([]);
  const [usersLoading, setUsersLoading] = useState(true);
  const [usersError,   setUsersError]   = useState(null);

  const [selectedUser,   setSelectedUser]   = useState(null);
  const [loans,          setLoans]          = useState([]);
  const [loansLoading,   setLoansLoading]   = useState(false);
  const [loansError,     setLoansError]     = useState(null);

  const [selectedLoanId, setSelectedLoanId] = useState(null);

  // Cargar usuarios al montar
  useEffect(() => {
    setUsersLoading(true);
    setUsersError(null);
    API.get('/loans/catalog/users')
      .then(({ data }) => setUsers(data))
      .catch(err => setUsersError(err.response?.data?.error || 'Error al cargar titulares'))
      .finally(() => setUsersLoading(false));
  }, []);

  // Cargar préstamos al seleccionar usuario
  function handleSelectUser(nombre) {
    setSelectedUser(nombre);
    setSelectedLoanId(null);
    setLoans([]);
    setLoansLoading(true);
    setLoansError(null);
    API.get('/loans/catalog/by-user', { params: { nombre } })
      .then(({ data }) => setLoans(data))
      .catch(err => setLoansError(err.response?.data?.error || 'Error al cargar préstamos'))
      .finally(() => setLoansLoading(false));
  }

  function handleSelectLoan(loanId) {
    setSelectedLoanId(loanId);
  }

  function handleBackFromAmortization() {
    setSelectedLoanId(null);
  }

  return (
    <div className="flex h-full overflow-hidden">

      {/* ── Panel izquierdo: usuarios ─────────────────────────────────────── */}
      <aside className="w-64 flex-shrink-0 border-r border-surface-border bg-surface-card flex flex-col overflow-hidden">
        <div className="px-4 py-3 border-b border-surface-border flex items-center gap-2">
          <History className="w-4 h-4 text-lime-600" />
          <h1 className="text-sm font-bold text-text-primary">Historial de Préstamos</h1>
        </div>
        <UserList
          users={users}
          loading={usersLoading}
          error={usersError}
          selected={selectedUser}
          onSelect={handleSelectUser}
        />
      </aside>

      {/* ── Área principal ────────────────────────────────────────────────── */}
      <main className="flex-1 flex overflow-hidden">

        {/* Sin usuario seleccionado */}
        {!selectedUser && (
          <div className="flex-1 flex flex-col items-center justify-center text-text-muted p-8 text-center">
            <div className="w-16 h-16 bg-lime-50 border border-lime-200 rounded-2xl flex items-center justify-center mb-4">
              <User className="w-8 h-8 text-lime-400" />
            </div>
            <p className="font-medium text-text-primary">Selecciona un titular</p>
            <p className="text-sm mt-1">Elige un titular del panel izquierdo para ver sus préstamos</p>
          </div>
        )}

        {/* Usuario seleccionado: lista de préstamos + amortización */}
        {selectedUser && (
          <>
            {/* Lista de préstamos del usuario */}
            <div className={clsx(
              'border-r border-surface-border flex flex-col overflow-hidden',
              selectedLoanId ? 'w-80 flex-shrink-0' : 'flex-1'
            )}>
              <LoanList
                nombre={selectedUser}
                loans={loans}
                loading={loansLoading}
                error={loansError}
                onSelect={handleSelectLoan}
                selectedLoanId={selectedLoanId}
              />
            </div>

            {/* Amortización del préstamo seleccionado */}
            {selectedLoanId && (
              <div className="flex-1 flex flex-col overflow-hidden bg-surface-card">
                <AmortizationView
                  key={selectedLoanId}
                  loanId={selectedLoanId}
                  onBack={handleBackFromAmortization}
                />
              </div>
            )}

            {/* Placeholder cuando no hay préstamo seleccionado y hay lista */}
            {!selectedLoanId && loans.length > 0 && !loansLoading && (
              <div className="hidden" />
            )}
          </>
        )}
      </main>
    </div>
  );
}
