// src/pages/Metrics.jsx
import React, { useState, useEffect } from 'react';
import API from '../lib/api';
import {
  AreaChart, Area, BarChart, Bar, XAxis, YAxis,
  Tooltip, ResponsiveContainer, CartesianGrid, Cell
} from 'recharts';
import { MessageSquare, Bot, UserCheck, Clock, TrendingUp, AlertTriangle, Users, RefreshCw, Download } from 'lucide-react';
import clsx from 'clsx';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';

function StatCard({ label, value, icon: Icon, color, sub, trend }) {
  const cfg = {
    lime:   { bg:'bg-lime-50',   border:'border-lime-200',   text:'text-lime-700',   icon:'bg-lime-100'   },
    blue:   { bg:'bg-blue-50',   border:'border-blue-200',   text:'text-blue-700',   icon:'bg-blue-100'   },
    yellow: { bg:'bg-yellow-50', border:'border-yellow-200', text:'text-yellow-700', icon:'bg-yellow-100' },
    red:    { bg:'bg-red-50',    border:'border-red-200',    text:'text-red-600',    icon:'bg-red-100'    },
    purple: { bg:'bg-purple-50', border:'border-purple-200', text:'text-purple-700', icon:'bg-purple-100' },
  }[color] || cfg?.lime;

  const c = {
    lime:   { bg:'bg-lime-50',   border:'border-lime-200',   text:'text-lime-700',   icon:'bg-lime-100'   },
    blue:   { bg:'bg-blue-50',   border:'border-blue-200',   text:'text-blue-700',   icon:'bg-blue-100'   },
    yellow: { bg:'bg-yellow-50', border:'border-yellow-200', text:'text-yellow-700', icon:'bg-yellow-100' },
    red:    { bg:'bg-red-50',    border:'border-red-200',    text:'text-red-600',    icon:'bg-red-100'    },
    purple: { bg:'bg-purple-50', border:'border-purple-200', text:'text-purple-700', icon:'bg-purple-100' },
  }[color];

  return (
    <div className={clsx('bg-surface-card rounded-2xl border p-5 shadow-card hover:shadow-card-md transition-shadow', c.border)}>
      <div className="flex items-start justify-between mb-4">
        <div className={clsx('w-10 h-10 rounded-xl flex items-center justify-center', c.icon)}>
          <Icon className={clsx('w-5 h-5', c.text)} />
        </div>
        {trend && <span className="text-xs text-lime-600 bg-lime-50 border border-lime-200 px-2 py-1 rounded-full font-medium">{trend}</span>}
      </div>
      <p className="text-3xl font-bold text-text-primary mb-1">{value ?? '—'}</p>
      <p className="text-text-secondary text-sm font-medium">{label}</p>
      {sub && <p className="text-text-muted text-xs mt-1">{sub}</p>}
    </div>
  );
}

const Tip = ({ active, payload, label }) => {
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-surface-card border border-surface-border rounded-xl p-3 text-xs shadow-card-lg">
      <p className="text-text-secondary mb-1.5 font-semibold">{label}</p>
      {payload.map(p => (
        <p key={p.name} className="mb-0.5" style={{ color: p.color }}>
          {p.name}: <span className="font-bold text-text-primary">{p.value}</span>
        </p>
      ))}
    </div>
  );
};

export default function Metrics() {
  const [metrics, setMetrics]       = useState(null);
  const [agentStats, setAgents]     = useState([]);
  const [loading, setLoading]       = useState(true);
  const [csvFrom, setCsvFrom]       = useState('');
  const [csvTo, setCsvTo]           = useState('');
  const [csvLoading, setCsvLoading] = useState(false);

  async function load() {
    setLoading(true);
    try {
      const [m, a] = await Promise.all([API.get('/metrics'), API.get('/agents/stats')]);
      setMetrics(m.data); setAgents(a.data);
    } finally { setLoading(false); }
  }

  async function downloadCSV() {
    setCsvLoading(true);
    try {
      const params = new URLSearchParams();
      if (csvFrom) params.append('from', csvFrom);
      if (csvTo)   params.append('to',   csvTo);
      const res = await API.get(`/metrics/export/csv?${params}`, { responseType: 'blob' });
      const url  = URL.createObjectURL(new Blob([res.data], { type: 'text/csv;charset=utf-8;' }));
      const link = document.createElement('a');
      const from = csvFrom || 'inicio';
      const to   = csvTo   || 'hoy';
      link.href = url;
      link.download = `historial_conversaciones_${from}_${to}.csv`;
      link.click();
      URL.revokeObjectURL(url);
    } finally { setCsvLoading(false); }
  }

  useEffect(() => { load(); }, []);

  if (loading) return (
    <div className="flex items-center justify-center h-full">
      <div className="w-8 h-8 border-2 border-lime-200 border-t-lime-500 rounded-full animate-spin" />
    </div>
  );

  const weekly = metrics?.weekly?.map(d => ({
    ...d,
    day: format(new Date(d.day + 'T12:00:00'), 'EEE d', { locale: es }),
  })) || [];

  const statusData = [
    { name: 'Bot',       value: metrics?.byStatus?.bot      || 0 },
    { name: 'Esperando', value: metrics?.byStatus?.waiting  || 0 },
    { name: 'Activas',   value: metrics?.byStatus?.active   || 0 },
    { name: 'Resueltas', value: metrics?.byStatus?.resolved || 0 },
  ];
  const BAR_COLORS = ['#3b82f6','#f59e0b','#84cc16','#94a3b8'];

  const avgSec = (metrics?.today?.avgResponseMs || 0) > 0
    ? `${((metrics.today.avgResponseMs)/1000).toFixed(1)}s` : '—';

  return (
    <div className="p-6 space-y-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-text-primary">Métricas</h1>
          <p className="text-text-muted text-sm">{format(new Date(), "EEEE d 'de' MMMM yyyy", { locale: es })}</p>
        </div>
        <button onClick={load}
          className="flex items-center gap-2 px-4 py-2 bg-surface-card border border-surface-border rounded-xl text-sm text-text-secondary hover:text-text-primary hover:bg-surface-hover transition-colors shadow-card">
          <RefreshCw className="w-4 h-4" /> Actualizar
        </button>
      </div>

      {/* Stat cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard label="Conversaciones hoy"     value={metrics?.today?.conversations}  icon={MessageSquare} color="lime"   />
        <StatCard label="Atendidas por bot"        value={metrics?.today?.botResolved}    icon={Bot}           color="blue"   sub="sin escalación" />
        <StatCard label="Escaladas a agente"      value={metrics?.today?.agentEscalated} icon={UserCheck}     color="yellow" />
        <StatCard label="Tiempo prom. respuesta"  value={avgSec}                         icon={Clock}         color="purple" sub="primera respuesta" />
      </div>

      {/* Alerta inconformes */}
      {metrics?.disconform > 0 && (
        <div className="bg-red-50 border border-red-200 rounded-2xl p-4 flex items-center gap-3 shadow-card">
          <div className="w-10 h-10 bg-red-100 rounded-xl flex items-center justify-center flex-shrink-0">
            <AlertTriangle className="w-5 h-5 text-red-600" />
          </div>
          <div>
            <p className="text-red-700 font-semibold text-sm">{metrics.disconform} cliente{metrics.disconform!==1?'s':''} inconforme{metrics.disconform!==1?'s':''}</p>
            <p className="text-text-secondary text-xs mt-0.5">Revisa la bandeja para dar atención prioritaria</p>
          </div>
        </div>
      )}

      {/* Gráficas */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Tendencia 7 días */}
        <div className="bg-surface-card border border-surface-border rounded-2xl p-5 shadow-card">
          <div className="flex items-center gap-2 mb-5">
            <TrendingUp className="w-4 h-4 text-lime-600" />
            <h3 className="font-semibold text-text-primary text-sm">Conversaciones (7 días)</h3>
          </div>
          <ResponsiveContainer width="100%" height={200}>
            <AreaChart data={weekly}>
              <defs>
                <linearGradient id="gTotal" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%"  stopColor="#84cc16" stopOpacity={0.2} />
                  <stop offset="95%" stopColor="#84cc16" stopOpacity={0} />
                </linearGradient>
                <linearGradient id="gEscal" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%"  stopColor="#f59e0b" stopOpacity={0.15} />
                  <stop offset="95%" stopColor="#f59e0b" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#f0f2f5" />
              <XAxis dataKey="day" tick={{ fill: '#94a3b8', fontSize: 11 }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fill: '#94a3b8', fontSize: 11 }} axisLine={false} tickLine={false} />
              <Tooltip content={<Tip />} />
              <Area type="monotone" dataKey="total"    name="Total"    stroke="#84cc16" fill="url(#gTotal)" strokeWidth={2.5} />
              <Area type="monotone" dataKey="escalated" name="Escaladas" stroke="#f59e0b" fill="url(#gEscal)" strokeWidth={2} />
            </AreaChart>
          </ResponsiveContainer>
        </div>

        {/* Estado actual */}
        <div className="bg-surface-card border border-surface-border rounded-2xl p-5 shadow-card">
          <div className="flex items-center justify-between mb-5">
            <div className="flex items-center gap-2">
              <MessageSquare className="w-4 h-4 text-blue-600" />
              <h3 className="font-semibold text-text-primary text-sm">Estado actual</h3>
            </div>
            <span className="text-xs text-text-muted bg-surface border border-surface-border px-2 py-0.5 rounded-full">Total histórico</span>
          </div>
          <ResponsiveContainer width="100%" height={200}>
            <BarChart data={statusData} barSize={40}>
              <CartesianGrid strokeDasharray="3 3" stroke="#f0f2f5" vertical={false} />
              <XAxis dataKey="name" tick={{ fill: '#94a3b8', fontSize: 11 }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fill: '#94a3b8', fontSize: 11 }} axisLine={false} tickLine={false} allowDecimals={false} />
              <Tooltip content={<Tip />} />
              <Bar dataKey="value" name="Conversaciones" radius={[6,6,0,0]}>
                {statusData.map((_, i) => <Cell key={i} fill={BAR_COLORS[i]} />)}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Exportar CSV */}
      <div className="bg-surface-card border border-surface-border rounded-2xl p-5 shadow-card">
        <div className="flex items-center gap-2 mb-4">
          <Download className="w-4 h-4 text-lime-600" />
          <h3 className="font-semibold text-text-primary text-sm">Exportar historial de conversaciones</h3>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex flex-col gap-1">
            <label className="text-xs text-text-muted font-medium">Desde</label>
            <input type="date" value={csvFrom} onChange={e => setCsvFrom(e.target.value)}
              className="px-3 py-2 text-sm border border-surface-border rounded-xl bg-surface text-text-primary focus:outline-none focus:border-lime-400" />
          </div>
          <div className="flex flex-col gap-1">
            <label className="text-xs text-text-muted font-medium">Hasta</label>
            <input type="date" value={csvTo} onChange={e => setCsvTo(e.target.value)}
              className="px-3 py-2 text-sm border border-surface-border rounded-xl bg-surface text-text-primary focus:outline-none focus:border-lime-400" />
          </div>
          <button onClick={downloadCSV} disabled={csvLoading}
            className="flex items-center gap-2 px-4 py-2 bg-lime-500 hover:bg-lime-600 disabled:opacity-50 text-white text-sm font-semibold rounded-xl transition-colors shadow-sm">
            {csvLoading
              ? <RefreshCw className="w-4 h-4 animate-spin" />
              : <Download className="w-4 h-4" />}
            {csvLoading ? 'Generando…' : 'Descargar CSV'}
          </button>
          <p className="text-xs text-text-muted self-center">Deja las fechas vacías para exportar todo el historial.</p>
        </div>
      </div>

      {/* Agentes */}
      {agentStats.length > 0 && (
        <div className="bg-surface-card border border-surface-border rounded-2xl p-5 shadow-card">
          <div className="flex items-center gap-2 mb-5">
            <Users className="w-4 h-4 text-purple-600" />
            <h3 className="font-semibold text-text-primary text-sm">Desempeño de agentes hoy</h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-surface-border">
                  {['Agente','Área','Activas','Resueltas hoy','Total'].map(h => (
                    <th key={h} className={clsx('text-text-muted font-semibold py-2 pb-3 text-xs', h==='Agente'?'text-left':'text-center')}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {agentStats.map(a => (
                  <tr key={a.id} className="border-b border-surface-border last:border-0 hover:bg-surface-hover">
                    <td className="py-3">
                      <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 rounded-full bg-lime-100 flex items-center justify-center">
                          <span className="text-lime-700 text-xs font-bold">{a.name[0]}</span>
                        </div>
                        <span className="font-semibold text-text-primary">{a.name}</span>
                      </div>
                    </td>
                    <td className="text-center">
                      {a.department_name
                        ? <span className="text-xs px-2 py-1 rounded-full font-medium" style={{ background:(a.department_color||'#84cc16')+'20', color:a.department_color||'#65a30d' }}>{a.department_name}</span>
                        : <span className="text-text-muted text-xs">—</span>}
                    </td>
                    <td className="text-center"><span className="text-lime-600 font-bold">{a.active_conversations}</span></td>
                    <td className="text-center"><span className="text-blue-600 font-bold">{a.resolved_today}</span></td>
                    <td className="text-center text-text-secondary">{a.total_assigned}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
