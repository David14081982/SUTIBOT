// src/pages/HistorialPrestamos.jsx
import React, { useState, useEffect, useRef } from 'react';
import API from '../lib/api';
import {
  History, User, Search, ChevronRight, ChevronLeft,
  RefreshCw, AlertCircle, DollarSign, Calendar, Hash,
  Phone, CreditCard, Users, X, ArrowUp, ArrowDown,
  ArrowUpDown, SlidersHorizontal, Pencil, Save, Plus,
  CheckCircle, Trash2, Table2,
} from 'lucide-react';
import clsx from 'clsx';

// ─── Panel izquierdo: lista de usuarios ────────────────────────────────────────
function UserList({ users, loading, error, selected, onSelect, onSendAmort, sendingAmortFolio }) {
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
          <div
            key={u.folio}
            className={clsx(
              'w-full flex items-center gap-2.5 px-4 py-2.5 border-b border-surface-border transition-colors cursor-pointer',
              selected === u.folio
                ? 'bg-lime-50 border-l-2 border-l-lime-500'
                : 'hover:bg-surface-hover'
            )}
          >
            {/* Área clicable principal: selecciona el usuario */}
            <div className="flex items-center gap-2.5 flex-1 min-w-0 text-left" onClick={() => onSelect(u)}>
              <div className="w-7 h-7 rounded-full bg-lime-100 flex items-center justify-center flex-shrink-0">
                <span className="text-lime-700 text-xs font-bold">
                  {u.nombre[0]?.toUpperCase()}
                </span>
              </div>
              <div className="flex-1 min-w-0">
                <p className={clsx(
                  'text-xs font-medium truncate',
                  selected === u.folio ? 'text-lime-700' : 'text-text-primary'
                )}>
                  {u.nombre}
                </p>
                <p className="text-xs text-text-muted">
                  {u.total_prestamos} préstamo{u.total_prestamos !== 1 ? 's' : ''}
                </p>
              </div>
              {selected === u.folio && (
                <ChevronRight className="w-3.5 h-3.5 text-lime-500 flex-shrink-0" />
              )}
            </div>

            {/* Botón amortización */}
            {onSendAmort && (
              <button
                onClick={e => { e.stopPropagation(); onSendAmort(u.folio); }}
                disabled={sendingAmortFolio === u.folio}
                title="Enviar tabla de amortización de préstamos activos"
                className="flex-shrink-0 flex items-center gap-1 bg-amber-50 hover:bg-amber-100 text-amber-700 border border-amber-200 text-xs font-semibold px-2 py-1 rounded-lg transition-colors disabled:opacity-50"
              >
                <Table2 className="w-3 h-3" />
                {sendingAmortFolio === u.folio ? '…' : 'Amort.'}
              </button>
            )}
          </div>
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
  const [filterFondo,      setFilterFondo]      = useState('');
  const [filterEstatus,    setFilterEstatus]    = useState('');
  const [filterValidation, setFilterValidation] = useState(null); // null | 'any' | 1..5
  const [sortBy,           setSortBy]           = useState('');
  const [sortDir,          setSortDir]          = useState('asc');
  const scrollRef = useRef(null);

  // ESC para limpiar filtros
  useEffect(() => {
    function onKey(e) { if (e.key === 'Escape') clearAll(); }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  function clearAll() {
    setFilterFondo(''); setFilterEstatus(''); setFilterValidation(null);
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

  // ── Validaciones por préstamo (para chips de alerta) ─────────────────────────
  const loanAlerts = loans.reduce((map, l) => {
    map[l.loan_id] = runValidations(l);
    return map;
  }, {});
  const alertChips = [1, 2, 3, 4, 5]
    .map(r => ({ regla: r, count: loans.filter(l => loanAlerts[l.loan_id].some(a => a.regla === r)).length }))
    .filter(c => c.count > 0);
  const totalWithAlerts = loans.filter(l => loanAlerts[l.loan_id].length > 0).length;

  // ── Filtrado + ordenamiento ──────────────────────────────────────────────────
  const filtered = [...loans]
    .filter(l => !filterFondo   || l.fondo   === filterFondo)
    .filter(l => !filterEstatus || l.estatus === filterEstatus)
    .filter(l => {
      if (!filterValidation) return true;
      const alerts = loanAlerts[l.loan_id];
      if (filterValidation === 'any') return alerts.length > 0;
      return alerts.some(a => a.regla === filterValidation);
    })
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

  const hasFilters = !!(filterFondo || filterEstatus || sortBy || filterValidation);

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

      {/* ── Chips de alertas de validación ─────────────────────────────────── */}
      {loans.length > 0 && totalWithAlerts > 0 && (
        <div className="flex-shrink-0 border-b border-surface-border bg-amber-50 px-4 py-2.5">
          <div className="flex items-center gap-1.5 flex-wrap">
            <AlertCircle className="w-3.5 h-3.5 text-amber-600 flex-shrink-0" />
            <span className="text-xs font-semibold text-amber-700 mr-1">Alertas:</span>

            {/* Chip: todos con alguna alerta */}
            <button
              onClick={() => setFilterValidation(filterValidation === 'any' ? null : 'any')}
              className={clsx(
                'flex items-center gap-1 text-xs px-2 py-0.5 rounded-full border font-medium transition-colors',
                filterValidation === 'any'
                  ? 'bg-amber-500 border-amber-500 text-white'
                  : 'bg-white border-amber-300 text-amber-700 hover:bg-amber-100'
              )}
            >
              Todas · {totalWithAlerts}
            </button>

            {/* Chips por regla */}
            {alertChips.map(({ regla, count }) => (
              <button
                key={regla}
                onClick={() => setFilterValidation(filterValidation === regla ? null : regla)}
                title={['',
                  'Plazo ≠ nº de filas',
                  'Suma col O ≠ total a pagar',
                  'Suma col N ≠ col M',
                  'Col M + monto ≠ total a pagar',
                  'Col Q ≠ nº de filas',
                ][regla]}
                className={clsx(
                  'flex items-center gap-1 text-xs px-2 py-0.5 rounded-full border font-medium transition-colors',
                  filterValidation === regla
                    ? 'bg-red-500 border-red-500 text-white'
                    : 'bg-white border-red-200 text-red-600 hover:bg-red-50'
                )}
              >
                R{regla} · {count}
              </button>
            ))}
          </div>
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
                  {loanAlerts[loan.loan_id]?.length > 0 && (
                    <span className="flex items-center gap-0.5 text-xs px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-700 border border-amber-200 font-medium">
                      <AlertCircle className="w-2.5 h-2.5" />
                      {loanAlerts[loan.loan_id].length}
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

// ─── Validaciones de consistencia por préstamo ────────────────────────────────
const MARGIN = 1; // diferencia máxima permitida (1 peso)

function runValidations(loan) {
  const alerts = [];
  const rows = loan.amortizacion || [];
  // Usar campos pre-calculados del backend cuando están disponibles (vista lista),
  // si no, calcular desde las filas de amortización (vista detalle).
  const rowCount = loan.row_count ?? rows.length;

  // Regla 1: plazo declarado == número de filas
  const plazoNum = parseFloat(loan.plazo) || 0;
  if (plazoNum > 0 && plazoNum !== rowCount) {
    alerts.push({
      regla: 1,
      msg: `Plazo declarado (${plazoNum}) no coincide con el número de filas registradas (${rowCount}).`,
    });
  }

  // Regla 2: suma de col_o ≈ total_a_pagar
  const totalAPagar = parseAmount(loan.total_a_pagar);
  if (totalAPagar > 0) {
    const sumO = loan.sum_col_o ?? rows.reduce((acc, r) => acc + parseAmount(r.col_o), 0);
    if (sumO > 0 && Math.abs(sumO - totalAPagar) > MARGIN) {
      alerts.push({
        regla: 2,
        msg: `Suma acumulada col O (${formatCurrency(sumO)}) difiere del total a pagar (${formatCurrency(totalAPagar)}).`,
      });
    }
  }

  // Regla 3: suma de col_n ≈ col_m (total intereses declarado)
  const colM = parseAmount(loan.col_m);
  if (colM > 0) {
    const sumN = loan.sum_col_n ?? rows.reduce((acc, r) => acc + parseAmount(r.col_n), 0);
    if (sumN > 0 && Math.abs(sumN - colM) > MARGIN) {
      alerts.push({
        regla: 3,
        msg: `Suma acumulada col N (${formatCurrency(sumN)}) difiere del total en col M (${formatCurrency(colM)}).`,
      });
    }
  }

  // Regla 4: col_m + cantidad ≈ total_a_pagar
  const cantidad = parseAmount(loan.cantidad);
  if (colM > 0 && cantidad > 0 && totalAPagar > 0) {
    const calc = colM + cantidad;
    if (Math.abs(calc - totalAPagar) > MARGIN) {
      alerts.push({
        regla: 4,
        msg: `Col M (${formatCurrency(colM)}) + Monto (${formatCurrency(cantidad)}) = ${formatCurrency(calc)}, pero total a pagar es ${formatCurrency(totalAPagar)}.`,
      });
    }
  }

  // Regla 5: col_q == número de filas
  const colQ = parseFloat(loan.col_q) || 0;
  if (colQ > 0 && colQ !== rowCount) {
    alerts.push({
      regla: 5,
      msg: `Col Q declara ${colQ} pago${colQ !== 1 ? 's' : ''}, pero hay ${rowCount} fila${rowCount !== 1 ? 's' : ''} registradas.`,
    });
  }

  return alerts;
}

// ─── Tabla de amortización (con edición) ───────────────────────────────────────
function AmortizationView({ loanId, onBack }) {
  const [loan,       setLoan]       = useState(null);
  const [loading,    setLoading]    = useState(true);
  const [error,      setError]      = useState(null);

  const [editMode,   setEditMode]   = useState(false);
  const [editRows,   setEditRows]   = useState([]);
  const [saving,     setSaving]     = useState(false);
  const [saveError,  setSaveError]  = useState(null);
  const [saveOk,     setSaveOk]     = useState(false);

  function loadLoan() {
    setLoading(true); setError(null); setLoan(null);
    setSaveOk(false); setEditMode(false);
    API.get(`/loans/catalog/${encodeURIComponent(loanId)}`)
      .then(({ data }) => setLoan(data))
      .catch(err => setError(err.response?.data?.error || 'Error al cargar préstamo'))
      .finally(() => setLoading(false));
  }

  useEffect(() => { loadLoan(); }, [loanId]);

  function enterEditMode() {
    setSaveOk(false); setSaveError(null);
    // Clonar amortización para edición sin mutar el original
    setEditRows((loan.amortizacion || []).map(r => ({ ...r })));
    setEditMode(true);
  }

  function cancelEdit() {
    setEditMode(false); setSaveError(null);
  }

  function updateRow(idx, field, value) {
    setEditRows(prev => {
      const next = [...prev];
      next[idx] = { ...next[idx], [field]: value };
      return next;
    });
  }

  function addRow() {
    setEditRows(prev => [...prev, { fecha: '', cuota: '', _isNew: true }]);
  }

  function removeNewRow(idx) {
    setEditRows(prev => prev.filter((_, i) => i !== idx));
  }

  async function handleSave() {
    setSaveError(null);

    // Validar que ninguna fila esté vacía
    for (let i = 0; i < editRows.length; i++) {
      const r = editRows[i];
      if (!r.fecha.trim() || !r.cuota.trim()) {
        setSaveError(`Fila ${i + 1}: fecha y cuota no pueden estar vacías`);
        return;
      }
    }

    const original   = loan.amortizacion || [];
    // Filas existentes que cambiaron
    const updates = editRows
      .filter(r => r._sheet_row)
      .filter((r, idx) => {
        const orig = original[idx];
        return orig && (r.fecha !== orig.fecha || r.cuota !== orig.cuota);
      })
      .map(r => ({ _sheet_row: r._sheet_row, fecha: r.fecha.trim(), cuota: r.cuota.trim() }));

    // Filas nuevas
    const additions = editRows
      .filter(r => r._isNew)
      .map(r => ({ fecha: r.fecha.trim(), cuota: r.cuota.trim() }));

    if (updates.length === 0 && additions.length === 0) {
      setEditMode(false);
      return;
    }

    // Última fila del préstamo en la hoja (para insertar adyacente)
    const lastSheetRow = (loan.amortizacion?.length > 0)
      ? Math.max(...loan.amortizacion.map(r => r._sheet_row || 0)) || null
      : null;

    setSaving(true);
    try {
      await API.put(`/loans/catalog/${encodeURIComponent(loanId)}/amortization`, { updates, additions, lastSheetRow });
      setSaveOk(true);
      setEditMode(false);
      // Recargar desde backend (caché invalidado)
      loadLoan();
    } catch(err) {
      setSaveError(err.response?.data?.error || 'Error al guardar en la hoja de cálculo');
    } finally {
      setSaving(false);
    }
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
      <button onClick={onBack} className="mt-3 text-xs text-text-muted hover:text-text-primary">
        ← Volver
      </button>
    </div>
  );

  const displayRows = editMode ? editRows : (loan.amortizacion || []);

  return (
    <div className="flex flex-col h-full">

      {/* ── Header ─────────────────────────────────────────────────────────── */}
      <div className="px-6 py-4 border-b border-surface-border flex-shrink-0">
        <div className="flex items-start justify-between gap-3">
          <div className="flex-1 min-w-0">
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

          {/* Botones editar / guardar / cancelar */}
          <div className="flex-shrink-0 flex items-center gap-2 mt-6">
            {!editMode ? (
              <button onClick={enterEditMode}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-surface-card border border-surface-border hover:bg-surface-hover hover:border-lime-300 text-text-secondary hover:text-lime-700 rounded-xl transition-colors">
                <Pencil className="w-3.5 h-3.5" /> Editar
              </button>
            ) : (
              <>
                <button onClick={cancelEdit} disabled={saving}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-surface-card border border-surface-border hover:bg-surface-hover text-text-secondary rounded-xl transition-colors disabled:opacity-50">
                  <X className="w-3.5 h-3.5" /> Cancelar
                </button>
                <button onClick={handleSave} disabled={saving}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-lime-500 hover:bg-lime-600 text-white rounded-xl transition-colors disabled:opacity-50 shadow-sm">
                  {saving
                    ? <><RefreshCw className="w-3.5 h-3.5 animate-spin" /> Guardando…</>
                    : <><Save className="w-3.5 h-3.5" /> Guardar en Sheets</>}
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      {/* ── Resumen ─────────────────────────────────────────────────────────── */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-0 border-b border-surface-border flex-shrink-0">
        {[
          { label: 'Monto',       value: loan.cantidad      || '—', icon: DollarSign },
          { label: 'Total pagar', value: loan.total_a_pagar || '—', icon: CreditCard },
          { label: 'Plazo',       value: loan.plazo ? `${loan.plazo} pagos` : '—', icon: Hash },
          { label: 'WhatsApp',    value: loan.whatsapp !== 'SIN_TELEFONO' ? loan.whatsapp : '—', icon: Phone },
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

      {/* ── Mensajes de estado ──────────────────────────────────────────────── */}
      {saveOk && (
        <div className="mx-4 mt-3 flex items-center gap-2 bg-lime-50 border border-lime-200 rounded-xl px-4 py-2.5 flex-shrink-0">
          <CheckCircle className="w-4 h-4 text-lime-600 flex-shrink-0" />
          <p className="text-xs text-lime-700 font-medium">Cambios guardados correctamente en HISTORIAL P V2</p>
        </div>
      )}
      {saveError && (
        <div className="mx-4 mt-3 flex items-center gap-2 bg-red-50 border border-red-200 rounded-xl px-4 py-2.5 flex-shrink-0">
          <AlertCircle className="w-4 h-4 text-red-500 flex-shrink-0" />
          <p className="text-xs text-red-600">{saveError}</p>
        </div>
      )}

      {/* ── Alertas de validación ───────────────────────────────────────────── */}
      {!editMode && (() => {
        const validationAlerts = runValidations(loan);
        if (validationAlerts.length === 0) {
          return (
            <div className="mx-4 mt-3 flex items-center gap-2 bg-lime-50 border border-lime-200 rounded-xl px-4 py-2.5 flex-shrink-0">
              <CheckCircle className="w-4 h-4 text-lime-600 flex-shrink-0" />
              <p className="text-xs text-lime-700 font-medium">Datos consistentes — todas las validaciones pasaron correctamente</p>
            </div>
          );
        }
        return (
          <div className="mx-4 mt-3 flex-shrink-0 bg-amber-50 border border-amber-200 rounded-xl px-4 py-3">
            <div className="flex items-center gap-2 mb-2">
              <AlertCircle className="w-4 h-4 text-amber-600 flex-shrink-0" />
              <p className="text-xs font-semibold text-amber-800">
                {validationAlerts.length} inconsistencia{validationAlerts.length !== 1 ? 's' : ''} detectada{validationAlerts.length !== 1 ? 's' : ''} — ID #{loan.loan_id}
              </p>
            </div>
            <ul className="space-y-1">
              {validationAlerts.map(a => (
                <li key={a.regla} className="flex items-start gap-2 text-xs text-amber-700">
                  <span className="font-bold flex-shrink-0 bg-amber-200 text-amber-800 rounded px-1">R{a.regla}</span>
                  <span>{a.msg}</span>
                </li>
              ))}
            </ul>
          </div>
        );
      })()}

      {/* ── Tabla amortización ──────────────────────────────────────────────── */}
      <div className="flex-1 overflow-y-auto">
        <div className={clsx(
          'px-6 py-3 border-b border-surface-border flex items-center justify-between flex-shrink-0',
          editMode ? 'bg-amber-50' : 'bg-surface'
        )}>
          <p className={clsx(
            'text-xs font-semibold uppercase tracking-wide',
            editMode ? 'text-amber-700' : 'text-text-secondary'
          )}>
            {editMode ? '✏️  Modo edición' : 'Tabla de amortización'}
            {' · '}{displayRows.length} pago{displayRows.length !== 1 ? 's' : ''}
          </p>
          {editMode && (
            <button onClick={addRow}
              className="flex items-center gap-1 text-xs text-lime-700 hover:text-lime-800 bg-lime-50 border border-lime-200 hover:bg-lime-100 px-2.5 py-1 rounded-lg transition-colors font-medium">
              <Plus className="w-3.5 h-3.5" /> Agregar fila
            </button>
          )}
        </div>

        {displayRows.length === 0 && !editMode && (
          <div className="text-center py-12 text-text-muted">
            <Calendar className="w-10 h-10 mx-auto mb-2 opacity-30" />
            <p className="text-sm">Sin tabla de amortización disponible</p>
          </div>
        )}

        {displayRows.length === 0 && editMode && (
          <div className="text-center py-8 text-text-muted">
            <p className="text-sm">Sin filas — usa "Agregar fila" para comenzar</p>
          </div>
        )}

        {displayRows.length > 0 && (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-surface-border bg-surface sticky top-0">
                <th className="text-left text-text-muted font-medium px-4 py-2.5 text-xs w-10">#</th>
                <th className="text-left text-text-muted font-medium px-4 py-2.5 text-xs">Fecha de pago</th>
                <th className={clsx('font-medium px-4 py-2.5 text-xs', editMode ? 'text-left' : 'text-right')}>
                  Cuota
                </th>
                {editMode && <th className="w-8 px-2" />}
              </tr>
            </thead>
            <tbody>
              {displayRows.map((row, idx) => (
                <tr key={idx} className={clsx(
                  'border-b border-surface-border last:border-0 transition-colors',
                  editMode
                    ? row._isNew
                      ? 'bg-lime-50/60'
                      : 'bg-white hover:bg-amber-50/40'
                    : idx % 2 === 0 ? 'bg-surface-card' : 'bg-surface'
                )}>
                  <td className="px-4 py-2 text-text-muted text-xs">{idx + 1}</td>

                  {/* Fecha */}
                  <td className="px-4 py-2 text-xs">
                    {editMode ? (
                      <input
                        type="text"
                        value={row.fecha}
                        onChange={e => updateRow(idx, 'fecha', e.target.value)}
                        placeholder="DD/MM/YYYY"
                        className="w-full text-xs border border-surface-border rounded-lg px-2 py-1 focus:outline-none focus:border-lime-400 bg-white text-text-primary"
                      />
                    ) : (
                      <div className="flex items-center gap-2">
                        <Calendar className="w-3 h-3 text-text-muted flex-shrink-0" />
                        {row.fecha}
                      </div>
                    )}
                  </td>

                  {/* Cuota */}
                  <td className={clsx('px-4 py-2 text-xs', !editMode && 'text-right')}>
                    {editMode ? (
                      <input
                        type="text"
                        value={row.cuota}
                        onChange={e => updateRow(idx, 'cuota', e.target.value)}
                        placeholder="ej. 1500"
                        className="w-full text-xs border border-surface-border rounded-lg px-2 py-1 focus:outline-none focus:border-lime-400 bg-white text-text-primary"
                      />
                    ) : (
                      <span className="font-semibold text-lime-700">{row.cuota}</span>
                    )}
                  </td>

                  {/* Eliminar fila nueva */}
                  {editMode && (
                    <td className="px-2 py-2">
                      {row._isNew && (
                        <button onClick={() => removeNewRow(idx)}
                          className="p-1 rounded-lg hover:bg-red-50 text-text-muted hover:text-red-500 transition-colors"
                          title="Eliminar fila">
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </td>
                  )}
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

  const [selectedLoanId,    setSelectedLoanId]    = useState(null);
  const [sendingAmortFolio, setSendingAmortFolio] = useState(null);

  async function handleSendAmortizacion(folio) {
    if (sendingAmortFolio) return;
    setSendingAmortFolio(folio);
    try {
      await API.post('/loans/send-amortization-by-folio', { folio });
    } catch (e) {
      alert(e.response?.data?.error || 'Error al enviar amortización');
    } finally {
      setSendingAmortFolio(null);
    }
  }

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
  function handleSelectUser(user) {
    setSelectedUser(user);
    setSelectedLoanId(null);
    setLoans([]);
    setLoansLoading(true);
    setLoansError(null);
    API.get('/loans/catalog/by-user', { params: { folio: user.folio } })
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
      <aside className="w-80 flex-shrink-0 border-r border-surface-border bg-surface-card flex flex-col overflow-hidden">
        <div className="px-4 py-3 border-b border-surface-border flex items-center gap-2">
          <History className="w-4 h-4 text-lime-600" />
          <h1 className="text-sm font-bold text-text-primary">Historial de Préstamos</h1>
        </div>
        <UserList
          users={users}
          loading={usersLoading}
          error={usersError}
          selected={selectedUser?.folio ?? null}
          onSelect={handleSelectUser}
          onSendAmort={handleSendAmortizacion}
          sendingAmortFolio={sendingAmortFolio}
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
                nombre={selectedUser.nombre}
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
