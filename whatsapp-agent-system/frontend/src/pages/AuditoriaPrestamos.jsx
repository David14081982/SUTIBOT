// src/pages/AuditoriaPrestamos.jsx
import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import API from '../lib/api';
import {
  ShieldAlert, RefreshCw, AlertCircle, CheckCircle,
  Search, X, Download, ExternalLink, ChevronLeft, ChevronRight,
  CloudDownload,
} from 'lucide-react';
import clsx from 'clsx';

const REGLAS = [
  { id: 1, label: 'Plazo ≠ filas',        desc: 'El plazo declarado no coincide con el número de filas registradas' },
  { id: 2, label: 'Suma O ≠ total pagar', desc: 'La suma acumulada de col O difiere del total a pagar' },
  { id: 3, label: 'Suma N ≠ col M',       desc: 'La suma acumulada de col N difiere del total en col M' },
  { id: 4, label: 'M + monto ≠ total',    desc: 'Col M + monto del préstamo no coincide con el total a pagar' },
  { id: 5, label: 'Col Q ≠ filas',        desc: 'El contador en col Q no coincide con el número de filas' },
  { id: 6, label: 'Suma B ≠ total pagar', desc: 'La suma acumulada de col B (cuota) difiere del total a pagar' },
];

const PAGE_SIZE = 50;

function formatCurrency(str) {
  const n = parseFloat(String(str || '').replace(/[^0-9.]/g, ''));
  if (!n || isNaN(n)) return '—';
  return new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 }).format(n);
}

function exportCSV(items) {
  const headers = ['ID Préstamo', 'Nombre', 'Fondo', 'Estatus', 'Plazo', 'Monto', 'Total a Pagar', 'R1', 'R2', 'R3', 'R4', 'R5', 'R6', 'Detalle'];
  const rows = items.map(item => {
    const failSet = new Set(item.alerts.map(a => a.regla));
    return [
      item.loan_id,
      item.nombre,
      item.fondo   || '',
      item.estatus || '',
      item.plazo   || '',
      item.cantidad      || '',
      item.total_a_pagar || '',
      failSet.has(1) ? 'FALLA' : 'OK',
      failSet.has(2) ? 'FALLA' : 'OK',
      failSet.has(3) ? 'FALLA' : 'OK',
      failSet.has(4) ? 'FALLA' : 'OK',
      failSet.has(5) ? 'FALLA' : 'OK',
      failSet.has(6) ? 'FALLA' : 'OK',
      item.alerts.map(a => a.msg).join(' | '),
    ];
  });
  const csv = [headers, ...rows]
    .map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(','))
    .join('\n');
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  a.href = url; a.download = `auditoria-prestamos-${new Date().toISOString().slice(0,10)}.csv`;
  a.click(); URL.revokeObjectURL(url);
}

export default function AuditoriaPrestamos() {
  const navigate = useNavigate();
  const [data,    setData]    = useState(null);   // { total, items }
  const [loading, setLoading] = useState(true);
  const [error,   setError]   = useState(null);
  const [syncing, setSyncing] = useState(false);
  const [syncMsg, setSyncMsg] = useState(null);  // { ok, text }

  const [search,       setSearch]       = useState('');
  const [filterReglas, setFilterReglas] = useState([]); // [] = todas
  const [filterFondo,  setFilterFondo]  = useState('');
  const [page,         setPage]         = useState(1);
  const [sortCol,      setSortCol]      = useState('');
  const [sortDir,      setSortDir]      = useState('asc');

  function load() {
    setLoading(true); setError(null);
    API.get('/loans/validate/all')
      .then(({ data: d }) => { setData(d); setPage(1); })
      .catch(err => setError(err.response?.data?.error || 'Error al cargar auditoría'))
      .finally(() => setLoading(false));
  }

  function syncSheets() {
    setSyncing(true); setSyncMsg(null);
    API.post('/loans/sync')
      .then(({ data: d }) => {
        setSyncMsg({ ok: true, text: `Sincronizado · ${d.total_prestamos} préstamos cargados` });
        load();
      })
      .catch(err => setSyncMsg({ ok: false, text: err.response?.data?.error || 'Error al sincronizar' }))
      .finally(() => {
        setSyncing(false);
        setTimeout(() => setSyncMsg(null), 4000);
      });
  }

  useEffect(() => { load(); }, []);

  function toggleRegla(r) {
    setPage(1);
    setFilterReglas(prev =>
      prev.includes(r) ? prev.filter(x => x !== r) : [...prev, r]
    );
  }

  function toggleSort(col) {
    if (sortCol !== col) { setSortCol(col); setSortDir('asc'); }
    else if (sortDir === 'asc') setSortDir('desc');
    else { setSortCol(''); setSortDir('asc'); }
    setPage(1);
  }

  // ── Filtrado + ordenamiento ─────────────────────────────────────────────────
  const items = data?.items || [];

  const fondoOptions = useMemo(
    () => [...new Set(items.map(i => i.fondo).filter(Boolean))].sort(),
    [items]
  );

  const filtered = useMemo(() => {
    let result = items;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      result = result.filter(i =>
        String(i.loan_id).toLowerCase().includes(q) ||
        i.nombre.toLowerCase().includes(q)
      );
    }
    if (filterReglas.length > 0)
      result = result.filter(i => filterReglas.every(r => i.alerts.some(a => a.regla === r)));
    if (filterFondo)
      result = result.filter(i => i.fondo === filterFondo);
    if (sortCol) {
      result = [...result].sort((a, b) => {
        const va = String(a[sortCol] || '');
        const vb = String(b[sortCol] || '');
        const cmp = va.localeCompare(vb, 'es', { numeric: true });
        return sortDir === 'asc' ? cmp : -cmp;
      });
    }
    return result;
  }, [items, search, filterReglas, filterFondo, sortCol, sortDir]);

  // ── KPIs por regla ──────────────────────────────────────────────────────────
  const kpiCounts = REGLAS.map(r => ({
    ...r,
    count: items.filter(i => i.alerts.some(a => a.regla === r.id)).length,
  }));

  // ── Paginación ──────────────────────────────────────────────────────────────
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const pageItems  = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  function SortIndicator({ col }) {
    if (sortCol !== col) return <span className="text-text-muted opacity-40 text-xs">↕</span>;
    return <span className="text-lime-600 text-xs">{sortDir === 'asc' ? '↑' : '↓'}</span>;
  }

  // ── Encabezado de columna ordenable ────────────────────────────────────────
  function Th({ col, children, className = '' }) {
    return (
      <th
        onClick={() => toggleSort(col)}
        className={clsx(
          'px-3 py-2.5 text-left text-xs font-semibold text-text-secondary cursor-pointer select-none hover:text-text-primary transition-colors whitespace-nowrap',
          className
        )}
      >
        {children} <SortIndicator col={col} />
      </th>
    );
  }

  if (loading) return (
    <div className="flex items-center justify-center h-full">
      <RefreshCw className="w-6 h-6 text-text-muted animate-spin" />
    </div>
  );

  if (error) return (
    <div className="flex flex-col items-center justify-center h-full text-center p-8">
      <AlertCircle className="w-10 h-10 text-red-400 mb-3" />
      <p className="text-sm text-red-500 mb-4">{error}</p>
      <button onClick={load} className="text-xs text-lime-600 hover:underline">Reintentar</button>
    </div>
  );

  return (
    <div className="flex flex-col h-full overflow-hidden">

      {/* ── Header ─────────────────────────────────────────────────────────── */}
      <div className="px-6 py-4 border-b border-surface-border bg-surface-card flex-shrink-0 flex items-center justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 bg-amber-100 rounded-xl flex items-center justify-center">
            <ShieldAlert className="w-4 h-4 text-amber-600" />
          </div>
          <div>
            <h1 className="text-sm font-bold text-text-primary">Auditoría de Préstamos</h1>
            <p className="text-xs text-text-muted">
              {data?.total ?? 0} préstamo{data?.total !== 1 ? 's' : ''} con inconsistencias detectadas
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {syncMsg && (
            <span className={clsx(
              'text-xs px-2.5 py-1 rounded-lg font-medium',
              syncMsg.ok ? 'bg-lime-50 text-lime-700 border border-lime-200' : 'bg-red-50 text-red-600 border border-red-200'
            )}>
              {syncMsg.text}
            </span>
          )}
          {filtered.length > 0 && (
            <button
              onClick={() => exportCSV(filtered)}
              className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-xl border border-surface-border bg-surface-card hover:bg-surface-hover text-text-secondary hover:text-text-primary transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              Exportar CSV
            </button>
          )}
          <button
            onClick={syncSheets}
            disabled={syncing || loading}
            title="Fuerza relecura desde Google Sheets (HISTORIAL P V2) ignorando el caché"
            className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-xl border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-700 hover:text-blue-900 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <CloudDownload className={clsx('w-3.5 h-3.5', syncing && 'animate-pulse')} />
            {syncing ? 'Sincronizando…' : 'Sincronizar Sheets'}
          </button>
          <button
            onClick={load}
            disabled={loading || syncing}
            className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-xl border border-surface-border bg-surface-card hover:bg-surface-hover text-text-secondary hover:text-text-primary transition-colors disabled:opacity-50"
          >
            <RefreshCw className={clsx('w-3.5 h-3.5', loading && 'animate-spin')} />
            Actualizar
          </button>
        </div>
      </div>

      {/* Sin inconsistencias */}
      {items.length === 0 && (
        <div className="flex flex-col items-center justify-center flex-1 text-center p-8">
          <CheckCircle className="w-12 h-12 text-lime-400 mb-3" />
          <p className="text-sm font-semibold text-text-primary">Sin inconsistencias detectadas</p>
          <p className="text-xs text-text-muted mt-1">Todos los préstamos pasaron las 6 validaciones</p>
        </div>
      )}

      {items.length > 0 && (
        <>
          {/* ── KPIs por regla ─────────────────────────────────────────────── */}
          <div className="flex-shrink-0 px-6 pt-4 pb-3 grid grid-cols-6 gap-3 border-b border-surface-border bg-white">
            {kpiCounts.map(k => (
              <button
                key={k.id}
                onClick={() => toggleRegla(k.id)}
                title={k.desc}
                className={clsx(
                  'rounded-xl px-3 py-2.5 border text-left transition-all',
                  filterReglas.includes(k.id)
                    ? 'bg-red-50 border-red-300 shadow-sm'
                    : 'bg-surface border-surface-border hover:border-amber-300 hover:bg-amber-50'
                )}
              >
                <p className="text-xs text-text-muted mb-0.5 truncate">{k.label}</p>
                <p className={clsx(
                  'text-lg font-bold leading-tight',
                  filterReglas.includes(k.id) ? 'text-red-600' : k.count > 0 ? 'text-amber-600' : 'text-text-primary'
                )}>
                  {k.count}
                </p>
                <p className="text-xs text-text-muted mt-0.5">préstamo{k.count !== 1 ? 's' : ''}</p>
              </button>
            ))}
          </div>

          {/* ── Barra de filtros ───────────────────────────────────────────── */}
          <div className="flex-shrink-0 px-6 py-3 border-b border-surface-border bg-surface flex items-center gap-3 flex-wrap">

            {/* Búsqueda */}
            <div className="relative flex-1 min-w-[180px] max-w-xs">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-text-muted" />
              <input
                type="text"
                placeholder="Buscar por ID o nombre…"
                value={search}
                onChange={e => { setSearch(e.target.value); setPage(1); }}
                className="w-full pl-8 pr-3 py-1.5 text-xs bg-surface-card border border-surface-border rounded-lg focus:outline-none focus:border-lime-400 text-text-primary placeholder:text-text-muted"
              />
              {search && (
                <button onClick={() => { setSearch(''); setPage(1); }} className="absolute right-2 top-1/2 -translate-y-1/2">
                  <X className="w-3 h-3 text-text-muted hover:text-text-primary" />
                </button>
              )}
            </div>

            {/* Fondo */}
            {fondoOptions.length > 0 && (
              <select
                value={filterFondo}
                onChange={e => { setFilterFondo(e.target.value); setPage(1); }}
                className={clsx(
                  'text-xs border rounded-lg px-2 py-1.5 focus:outline-none focus:border-lime-400 transition-colors',
                  filterFondo
                    ? 'bg-lime-50 border-lime-300 text-lime-700 font-medium'
                    : 'bg-surface-card border-surface-border text-text-primary'
                )}
              >
                <option value="">Todos los fondos</option>
                {fondoOptions.map(f => <option key={f} value={f}>{f}</option>)}
              </select>
            )}

            {/* Chips de reglas activas */}
            {filterReglas.length > 0 && (
              <div className="flex items-center gap-1.5 flex-wrap">
                {filterReglas.map(r => (
                  <span key={r} className="flex items-center gap-1 text-xs px-2 py-0.5 rounded-full bg-red-100 text-red-700 border border-red-200 font-medium">
                    R{r}
                    <button onClick={() => toggleRegla(r)}><X className="w-2.5 h-2.5" /></button>
                  </span>
                ))}
              </div>
            )}

            {/* Contador + limpiar */}
            <div className="ml-auto flex items-center gap-2">
              <span className="text-xs text-text-muted tabular-nums">
                {filtered.length} de {items.length}
              </span>
              {(search || filterFondo || filterReglas.length > 0) && (
                <button
                  onClick={() => { setSearch(''); setFilterFondo(''); setFilterReglas([]); setPage(1); }}
                  className="flex items-center gap-1 text-xs text-text-secondary hover:text-red-500 px-2 py-1 rounded-lg border border-surface-border hover:border-red-200 bg-surface-card transition-colors"
                >
                  <X className="w-3 h-3" /> Limpiar
                </button>
              )}
            </div>
          </div>

          {/* ── Tabla ──────────────────────────────────────────────────────── */}
          <div className="flex-1 overflow-auto">
            {filtered.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-full text-text-muted">
                <Search className="w-8 h-8 mb-2 opacity-30" />
                <p className="text-sm">Sin resultados para los filtros aplicados</p>
              </div>
            ) : (
              <table className="w-full text-xs border-collapse">
                <thead className="sticky top-0 z-10 bg-surface border-b border-surface-border">
                  <tr>
                    <Th col="loan_id">ID</Th>
                    <Th col="nombre">Nombre</Th>
                    <Th col="fondo">Fondo</Th>
                    <Th col="estatus">Estatus</Th>
                    <Th col="cantidad" className="text-right">Monto</Th>
                    <Th col="total_a_pagar" className="text-right">Total pagar</Th>
                    {REGLAS.map(r => (
                      <th key={r.id} title={r.desc}
                        className="px-2 py-2.5 text-center text-xs font-semibold text-text-secondary whitespace-nowrap">
                        R{r.id}
                      </th>
                    ))}
                    <th className="px-3 py-2.5 text-xs font-semibold text-text-secondary">Detalle</th>
                    <th className="px-3 py-2.5" />
                  </tr>
                </thead>
                <tbody>
                  {pageItems.map((item, idx) => {
                    const failSet = new Set(item.alerts.map(a => a.regla));
                    return (
                      <tr key={item.loan_id}
                        className={clsx(
                          'border-b border-surface-border hover:bg-amber-50/40 transition-colors',
                          idx % 2 === 0 ? 'bg-white' : 'bg-surface-card'
                        )}
                      >
                        <td className="px-3 py-2.5 font-mono text-text-secondary">#{item.loan_id}</td>
                        <td className="px-3 py-2.5 font-medium text-text-primary max-w-[160px] truncate">{item.nombre}</td>
                        <td className="px-3 py-2.5 text-text-secondary">{item.fondo || '—'}</td>
                        <td className="px-3 py-2.5">
                          {item.estatus
                            ? <span className="px-1.5 py-0.5 rounded-full bg-surface border border-surface-border text-text-muted">{item.estatus}</span>
                            : '—'}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-text-secondary">{formatCurrency(item.cantidad)}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-text-secondary">{formatCurrency(item.total_a_pagar)}</td>

                        {/* Celdas R1–R5 */}
                        {REGLAS.map(r => (
                          <td key={r.id} className="px-2 py-2.5 text-center">
                            {failSet.has(r.id)
                              ? <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-red-100 text-red-600 font-bold text-xs">✗</span>
                              : <span className="inline-flex items-center justify-center w-5 h-5 text-text-muted opacity-30 text-xs">—</span>}
                          </td>
                        ))}

                        {/* Detalle de alertas */}
                        <td className="px-3 py-2.5 text-text-muted max-w-[260px]">
                          <ul className="space-y-0.5">
                            {item.alerts.map(a => (
                              <li key={a.regla} className="flex items-start gap-1">
                                <span className="font-bold text-red-500 flex-shrink-0">R{a.regla}:</span>
                                <span className="text-text-secondary">{a.msg}</span>
                              </li>
                            ))}
                          </ul>
                        </td>

                        {/* Acción: ir al préstamo */}
                        <td className="px-3 py-2.5">
                          <button
                            onClick={() => navigate(`/historial-prestamos?loanId=${item.loan_id}&nombre=${encodeURIComponent(item.nombre)}`)}
                            title="Ver en historial"
                            className="flex items-center gap-1 text-xs text-lime-600 hover:text-lime-800 hover:underline font-medium whitespace-nowrap"
                          >
                            Ver <ExternalLink className="w-3 h-3" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>

          {/* ── Paginación ─────────────────────────────────────────────────── */}
          {totalPages > 1 && (
            <div className="flex-shrink-0 border-t border-surface-border px-6 py-2.5 bg-surface-card flex items-center justify-between">
              <p className="text-xs text-text-muted">
                Página {page} de {totalPages} · {filtered.length} registros
              </p>
              <div className="flex items-center gap-1">
                <button onClick={() => setPage(p => Math.max(1, p - 1))} disabled={page === 1}
                  className="p-1.5 rounded-lg border border-surface-border bg-white text-text-secondary hover:bg-surface-hover disabled:opacity-40 transition-colors">
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                {Array.from({ length: Math.min(7, totalPages) }, (_, i) => {
                  let p;
                  if (totalPages <= 7) p = i + 1;
                  else if (page <= 4) p = i + 1;
                  else if (page >= totalPages - 3) p = totalPages - 6 + i;
                  else p = page - 3 + i;
                  return (
                    <button key={p} onClick={() => setPage(p)}
                      className={clsx(
                        'w-7 h-7 rounded-lg text-xs font-medium transition-colors',
                        page === p
                          ? 'bg-lime-500 text-white border border-lime-500'
                          : 'border border-surface-border bg-white text-text-secondary hover:bg-surface-hover'
                      )}
                    >
                      {p}
                    </button>
                  );
                })}
                <button onClick={() => setPage(p => Math.min(totalPages, p + 1))} disabled={page === totalPages}
                  className="p-1.5 rounded-lg border border-surface-border bg-white text-text-secondary hover:bg-surface-hover disabled:opacity-40 transition-colors">
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
