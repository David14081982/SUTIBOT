// src/pages/Agents.jsx
import React, { useState, useEffect } from 'react';
import API from '../lib/api';
import { UserPlus, Trash2, Edit2, Shield, User, CheckCircle, XCircle, Plus, Tag, ChevronDown } from 'lucide-react';
import clsx from 'clsx';

function Modal({ title, onClose, children }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
      <div className="bg-surface-card border border-surface-border rounded-2xl shadow-card w-full max-w-md shadow-2xl animate-fade-in">
        <div className="flex items-center justify-between p-5 border-b border-surface-border">
          <h3 className="font-semibold text-text-primary">{title}</h3>
          <button onClick={onClose} className="text-text-muted hover:text-text-primary"><XCircle className="w-5 h-5" /></button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}

// ─── Formulario de Departamento ───────────────────────────────────────────────
function DeptForm({ initial, onSave, onClose }) {
  const [form, setForm] = useState({ name: initial?.name || '', description: initial?.description || '', color: initial?.color || '#3b82f6' });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const COLORS = ['#22c55e','#3b82f6','#f59e0b','#a855f7','#ef4444','#06b6d4','#f97316','#ec4899'];

  async function handleSubmit(e) {
    e.preventDefault();
    if (!form.name.trim()) return setError('El nombre es requerido');
    setLoading(true);
    try {
      if (initial) await API.put(`/departments/${initial.id}`, form);
      else         await API.post('/departments', form);
      onSave();
    } catch(err) { setError(err.response?.data?.error || 'Error al guardar'); }
    finally { setLoading(false); }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div>
        <label className="block text-sm font-medium text-text-secondary mb-2">Nombre del área</label>
        <input type="text" value={form.name} onChange={e => setForm(f=>({...f,name:e.target.value}))}
          placeholder="Ej: Ventas, Soporte, Facturación..."
          className="w-full bg-surface border border-surface-border rounded-xl px-4 py-2.5 text-sm text-text-primary placeholder-text-muted focus:outline-none focus:border-lime-400 focus:ring-2 focus:ring-lime-100" />
      </div>
      <div>
        <label className="block text-sm font-medium text-text-secondary mb-2">Descripción (opcional)</label>
        <input type="text" value={form.description} onChange={e => setForm(f=>({...f,description:e.target.value}))}
          placeholder="Qué tipo de consultas atiende esta área"
          className="w-full bg-surface border border-surface-border rounded-xl px-4 py-2.5 text-sm text-text-primary placeholder-text-muted focus:outline-none focus:border-lime-400 focus:ring-2 focus:ring-lime-100" />
      </div>
      <div>
        <label className="block text-sm font-medium text-text-secondary mb-2">Color identificador</label>
        <div className="flex gap-2 flex-wrap">
          {COLORS.map(c => (
            <button key={c} type="button" onClick={() => setForm(f=>({...f,color:c}))}
              className={clsx('w-8 h-8 rounded-full border-2 transition-transform hover:scale-110',
                form.color === c ? 'border-white scale-110' : 'border-transparent')}
              style={{ background: c }} />
          ))}
        </div>
      </div>
      {error && <div className="bg-red-50 border border-red-200 rounded-xl p-3 text-sm text-red-600">{error}</div>}
      <div className="flex gap-3 pt-2">
        <button type="button" onClick={onClose} className="flex-1 py-2.5 bg-surface border border-surface-border rounded-xl text-sm text-text-secondary">Cancelar</button>
        <button type="submit" disabled={loading} className="flex-1 py-2.5 bg-lime-500 hover:bg-lime-600 disabled:opacity-50 text-white rounded-xl text-sm font-medium">
          {loading ? 'Guardando...' : (initial ? 'Guardar' : 'Crear área')}
        </button>
      </div>
    </form>
  );
}

// ─── Formulario de Agente ─────────────────────────────────────────────────────
function AgentForm({ initial, departments, onSave, onClose }) {
  const [form, setForm] = useState({
    name: initial?.name || '', email: initial?.email || '',
    password: '', role: initial?.role || 'agente',
    department_id: initial?.department_id || '',
    see_all_conversations: !!initial?.see_all_conversations,
  });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    if (!initial && !form.password) return setError('La contraseña es requerida');
    setLoading(true);
    try {
      const payload = { ...form, department_id: form.department_id || null };
      if (initial) await API.put(`/agents/${initial.id}`, payload);
      else         await API.post('/agents', payload);
      onSave();
    } catch(err) { setError(err.response?.data?.error || 'Error al guardar'); }
    finally { setLoading(false); }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div>
        <label className="block text-sm font-medium text-text-secondary mb-2">Nombre completo</label>
        <input type="text" value={form.name} onChange={e=>setForm(f=>({...f,name:e.target.value}))}
          placeholder="Juan Pérez"
          className="w-full bg-surface border border-surface-border rounded-xl px-4 py-2.5 text-sm text-text-primary placeholder-text-muted focus:outline-none focus:border-lime-400 focus:ring-2 focus:ring-lime-100" />
      </div>
      <div>
        <label className="block text-sm font-medium text-text-secondary mb-2">Correo electrónico</label>
        <input type="email" value={form.email} onChange={e=>setForm(f=>({...f,email:e.target.value}))}
          placeholder="agente@empresa.com"
          className="w-full bg-surface border border-surface-border rounded-xl px-4 py-2.5 text-sm text-text-primary placeholder-text-muted focus:outline-none focus:border-lime-400 focus:ring-2 focus:ring-lime-100" />
      </div>
      <div>
        <label className="block text-sm font-medium text-text-secondary mb-2">
          {initial ? 'Nueva contraseña (dejar vacío para no cambiar)' : 'Contraseña'}
        </label>
        <input type="password" value={form.password} onChange={e=>setForm(f=>({...f,password:e.target.value}))}
          placeholder="••••••••"
          className="w-full bg-surface border border-surface-border rounded-xl px-4 py-2.5 text-sm text-text-primary placeholder-text-muted focus:outline-none focus:border-lime-400 focus:ring-2 focus:ring-lime-100" />
      </div>

      {/* Área */}
      <div>
        <label className="block text-sm font-medium text-text-secondary mb-2">Área / Departamento</label>
        <select value={form.department_id} onChange={e=>setForm(f=>({...f,department_id:e.target.value}))}
          className="w-full bg-surface border border-surface-border rounded-xl px-4 py-2.5 text-sm text-text-primary focus:outline-none focus:border-lime-400 focus:ring-2 focus:ring-lime-100">
          <option value="">Sin área asignada (Admin)</option>
          {departments.map(d => (
            <option key={d.id} value={d.id}>{d.name}</option>
          ))}
        </select>
      </div>

      {/* Rol */}
      <div>
        <label className="block text-sm font-medium text-text-secondary mb-2">Rol</label>
        <div className="flex gap-3">
          {['agente','admin'].map(r => (
            <button key={r} type="button" onClick={()=>setForm(f=>({...f,role:r}))}
              className={clsx('flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-medium border transition-colors',
                form.role === r ? 'bg-lime-50 border-lime-300 text-lime-700' : 'bg-surface-input border-surface-border text-text-secondary hover:text-text-primary')}>
              {r === 'admin' ? <Shield className="w-4 h-4" /> : <User className="w-4 h-4" />}
              {r.charAt(0).toUpperCase()+r.slice(1)}
            </button>
          ))}
        </div>
      </div>

      {/* Ver todas las conversaciones */}
      {form.role === 'agente' && (
        <div className="flex items-center justify-between bg-surface border border-surface-border rounded-xl px-4 py-3">
          <div>
            <p className="text-sm font-medium text-text-primary">Ver todas las conversaciones</p>
            <p className="text-xs text-text-muted mt-0.5">Puede ver conversaciones de todas las áreas, no solo la suya</p>
          </div>
          <button
            type="button"
            onClick={() => setForm(f => ({ ...f, see_all_conversations: !f.see_all_conversations }))}
            className={clsx(
              'relative inline-flex h-6 w-11 items-center rounded-full transition-colors flex-shrink-0',
              form.see_all_conversations ? 'bg-lime-500' : 'bg-surface-border'
            )}>
            <span className={clsx(
              'inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform',
              form.see_all_conversations ? 'translate-x-6' : 'translate-x-1'
            )} />
          </button>
        </div>
      )}

      {error && <div className="bg-red-50 border border-red-200 rounded-xl p-3 text-sm text-red-600">{error}</div>}
      <div className="flex gap-3 pt-2">
        <button type="button" onClick={onClose} className="flex-1 py-2.5 bg-surface border border-surface-border rounded-xl text-sm text-text-secondary">Cancelar</button>
        <button type="submit" disabled={loading} className="flex-1 py-2.5 bg-lime-500 hover:bg-lime-600 disabled:opacity-50 text-white rounded-xl text-sm font-medium">
          {loading ? 'Guardando...' : (initial ? 'Guardar cambios' : 'Crear agente')}
        </button>
      </div>
    </form>
  );
}

// ─── Página Principal ─────────────────────────────────────────────────────────
export default function Agents() {
  const [agents, setAgents]           = useState([]);
  const [departments, setDepartments] = useState([]);
  const [tab, setTab]                 = useState('agents');
  const [showModal, setShowModal]     = useState(false);
  const [modalType, setModalType]     = useState('agent');
  const [editing, setEditing]         = useState(null);
  const [deleting, setDeleting]       = useState(null);

  async function load() {
    const [a, d] = await Promise.all([API.get('/agents'), API.get('/departments')]);
    setAgents(a.data);
    setDepartments(d.data);
  }

  useEffect(() => { load(); }, []);

  function openCreateAgent()  { setModalType('agent'); setEditing(null); setShowModal(true); }
  function openCreateDept()   { setModalType('dept');  setEditing(null); setShowModal(true); }
  function openEdit(item, type) { setModalType(type); setEditing(item); setShowModal(true); }

  async function handleDeleteAgent(id) { await API.delete(`/agents/${id}`);     setDeleting(null); load(); }
  async function handleDeleteDept(id)  { await API.delete(`/departments/${id}`); setDeleting(null); load(); }

  return (
    <div className="p-6 max-w-5xl mx-auto">
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-xl font-bold text-text-primary">Agentes y Áreas</h1>
          <p className="text-text-muted text-sm mt-0.5">{agents.length} agente{agents.length!==1?'s':''} · {departments.length} área{departments.length!==1?'s':''}</p>
        </div>
        <div className="flex gap-2">
          <button onClick={openCreateDept}
            className="flex items-center gap-2 px-4 py-2 bg-surface-card border border-surface-border hover:bg-surface-hover text-text-secondary text-sm rounded-xl transition-colors">
            <Tag className="w-4 h-4" /> Nueva área
          </button>
          <button onClick={openCreateAgent}
            className="flex items-center gap-2 px-4 py-2 bg-lime-500 hover:bg-lime-600 text-white text-sm font-medium rounded-xl transition-colors">
            <UserPlus className="w-4 h-4" /> Nuevo agente
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 mb-6 bg-surface-card border border-surface-border rounded-xl p-1">
        {[{key:'agents',label:'Agentes'},{key:'depts',label:'Áreas / Departamentos'}].map(t => (
          <button key={t.key} onClick={()=>setTab(t.key)}
            className={clsx('flex-1 py-2 rounded-lg text-sm font-medium transition-colors',
              tab===t.key ? 'bg-lime-50 text-lime-700 border border-lime-200' : 'text-text-secondary hover:text-text-primary')}>
            {t.label}
          </button>
        ))}
      </div>

      {/* TAB: AGENTES */}
      {tab === 'agents' && (
        <div className="bg-surface-card border border-surface-border rounded-2xl shadow-card overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-surface-border">
                <th className="text-left text-text-muted font-semibold px-5 py-3 text-xs uppercase tracking-wide">Agente</th>
                <th className="text-left text-text-muted font-semibold px-5 py-3 text-xs uppercase tracking-wide hidden md:table-cell">Área</th>
                <th className="text-center text-text-muted font-semibold px-5 py-3 text-xs uppercase tracking-wide">Rol</th>
                <th className="text-center text-text-muted font-semibold px-5 py-3 text-xs uppercase tracking-wide">Estado</th>
                <th className="text-right text-text-muted font-semibold px-5 py-3 text-xs uppercase tracking-wide">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {agents.map(agent => (
                <tr key={agent.id} className="border-b border-surface-border last:border-0 hover:bg-surface-hover transition-colors">
                  <td className="px-5 py-4">
                    <div className="flex items-center gap-3">
                      <div className="w-9 h-9 rounded-full flex items-center justify-center font-bold text-sm"
                        style={{ background: agent.department_color ? agent.department_color+'22' : '#a855f722', color: agent.department_color || '#a855f7' }}>
                        {agent.name[0]?.toUpperCase()}
                      </div>
                      <div>
                        <p className="font-medium text-text-primary">{agent.name}</p>
                        <p className="text-text-muted text-xs hidden md:block">{agent.email}</p>
                      </div>
                    </div>
                  </td>
                  <td className="px-5 py-4 hidden md:table-cell">
                    <div className="flex flex-col gap-1">
                      {agent.department_name ? (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium"
                          style={{ background: agent.department_color+'22', color: agent.department_color }}>
                          <span className="w-1.5 h-1.5 rounded-full" style={{ background: agent.department_color }} />
                          {agent.department_name}
                        </span>
                      ) : (
                        <span className="text-text-muted text-xs">Sin área</span>
                      )}
                      {agent.see_all_conversations ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs bg-blue-50 text-blue-600 border border-blue-200 w-fit">
                          👁 Ve todas
                        </span>
                      ) : null}
                    </div>
                  </td>
                  <td className="px-5 py-4 text-center">
                    <span className={clsx('inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium border',
                      agent.role==='admin' ? 'bg-yellow-50 border-yellow-200 text-yellow-700' : 'bg-purple-50 border-purple-200 text-purple-700')}>
                      {agent.role==='admin' ? <Shield className="w-3 h-3"/> : <User className="w-3 h-3"/>}
                      {agent.role}
                    </span>
                  </td>
                  <td className="px-5 py-4 text-center">
                    {agent.active ? <CheckCircle className="w-4 h-4 text-lime-700 mx-auto"/> : <XCircle className="w-4 h-4 text-red-600 mx-auto"/>}
                  </td>
                  <td className="px-5 py-4">
                    <div className="flex items-center justify-end gap-2">
                      <button onClick={()=>openEdit(agent,'agent')} className="p-2 rounded-lg hover:bg-surface-hover text-text-muted hover:text-blue-600 transition-colors"><Edit2 className="w-4 h-4"/></button>
                      <button onClick={()=>setDeleting({...agent,type:'agent'})} className="p-2 rounded-lg hover:bg-surface-hover text-text-muted hover:text-red-500 transition-colors"><Trash2 className="w-4 h-4"/></button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {agents.length===0 && (
            <div className="text-center py-12 text-text-muted">
              <User className="w-10 h-10 mx-auto mb-3 opacity-30"/>
              <p>Sin agentes registrados</p>
            </div>
          )}
        </div>
      )}

      {/* TAB: DEPARTAMENTOS */}
      {tab === 'depts' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {departments.map(dept => (
            <div key={dept.id} className="bg-surface-card border border-surface-border rounded-2xl shadow-card p-5">
              <div className="flex items-start justify-between mb-3">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl flex items-center justify-center"
                    style={{ background: dept.color+'22' }}>
                    <Tag className="w-5 h-5" style={{ color: dept.color }} />
                  </div>
                  <div>
                    <p className="font-semibold text-text-primary">{dept.name}</p>
                    <p className="text-text-muted text-xs">{dept.description || 'Sin descripción'}</p>
                  </div>
                </div>
                <div className="flex gap-1">
                  <button onClick={()=>openEdit(dept,'dept')} className="p-1.5 rounded-lg hover:bg-surface-hover text-text-muted hover:text-blue-600 transition-colors"><Edit2 className="w-3.5 h-3.5"/></button>
                  <button onClick={()=>setDeleting({...dept,type:'dept'})} className="p-1.5 rounded-lg hover:bg-surface-hover text-text-muted hover:text-red-500 transition-colors"><Trash2 className="w-3.5 h-3.5"/></button>
                </div>
              </div>
              <div className="flex items-center gap-2 mt-3 pt-3 border-t border-surface-border">
                <span className="text-text-muted text-xs">{dept.agent_count || 0} agente{dept.agent_count!==1?'s':''} asignado{dept.agent_count!==1?'s':''}</span>
                <div className="flex -space-x-1 ml-auto">
                  {agents.filter(a=>a.department_id===dept.id).slice(0,4).map(a=>(
                    <div key={a.id} className="w-6 h-6 rounded-full border-2 border-surface-card flex items-center justify-center text-xs font-bold"
                      style={{ background: dept.color+'33', color: dept.color }}>
                      {a.name[0]}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ))}
          {departments.length===0 && (
            <div className="col-span-2 text-center py-12 text-text-muted">
              <Tag className="w-10 h-10 mx-auto mb-3 opacity-30"/>
              <p>Sin áreas registradas</p>
            </div>
          )}
        </div>
      )}

      {/* Modal crear/editar */}
      {showModal && (
        <Modal title={
          modalType==='dept'
            ? (editing ? 'Editar área' : 'Nueva área')
            : (editing ? 'Editar agente' : 'Nuevo agente')
        } onClose={()=>setShowModal(false)}>
          {modalType==='dept'
            ? <DeptForm initial={editing} onSave={()=>{setShowModal(false);load();}} onClose={()=>setShowModal(false)} />
            : <AgentForm initial={editing} departments={departments} onSave={()=>{setShowModal(false);load();}} onClose={()=>setShowModal(false)} />
          }
        </Modal>
      )}

      {/* Confirmar eliminar */}
      {deleting && (
        <Modal title="Confirmar eliminación" onClose={()=>setDeleting(null)}>
          <p className="text-text-secondary text-sm mb-5">
            ¿Deseas desactivar {deleting.type==='dept'?'el área':'al agente'} <span className="font-semibold text-text-primary">{deleting.name}</span>?
            {deleting.type==='dept' && ' Los agentes de esta área quedarán sin área asignada.'}
          </p>
          <div className="flex gap-3">
            <button onClick={()=>setDeleting(null)} className="flex-1 py-2.5 bg-surface border border-surface-border rounded-xl text-sm text-text-secondary">Cancelar</button>
            <button onClick={()=>deleting.type==='dept'?handleDeleteDept(deleting.id):handleDeleteAgent(deleting.id)}
              className="flex-1 py-2.5 bg-red-500 hover:bg-red-600 text-white rounded-xl text-sm font-medium">
              Eliminar
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
