import React, { useState } from 'react';
import { useTasks } from '../contexts/TaskContext';

export default function Tasks() {
  const { assigned, created, loading, createTask, updateTask, deleteTask, toggleComplete, isManager } = useTasks();
  const [form, setForm] = useState({ title: '', description: '', assignee: '' });
  const [saving, setSaving] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [editValues, setEditValues] = useState({ title: '', description: '' });

  const submit = async (e) => {
    e.preventDefault();
    if (!form.title) return;
    setSaving(true);
    try {
      await createTask(form);
      setForm({ title: '', description: '', assignee: '' });
    } catch (err) {
      alert(err?.error || 'Failed to create task');
    } finally {
      setSaving(false);
    }
  };

  const startEdit = (t) => {
    setEditingId(t.id);
    setEditValues({ title: t.title || '', description: t.description || '' });
  };

  const saveEdit = async (id) => {
    try {
      await updateTask(id, editValues);
      setEditingId(null);
    } catch {
      alert('Save failed');
    }
  };

  return (
    <div className="card">
      <h2>Task Management</h2>

      <form onSubmit={submit} className="task-form">
        <label>Title
          <input value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} required />
        </label>
        <label>Description
          <input value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} />
        </label>
        <label>Assignee (email)
          <input value={form.assignee} onChange={e => setForm({ ...form, assignee: e.target.value })} />
        </label>
        <div className="actions">
          <button className="btn primary" disabled={saving}>{saving ? 'Creating...' : 'Create Task'}</button>
        </div>
      </form>

      <section style={{ marginTop: 16 }}>
        <h3>Tasks assigned to you</h3>
        {loading ? <p>Loading...</p> : assigned.length === 0 ? <p className="muted">No tasks assigned.</p> : (
          <ul className="task-list">
            {assigned.map(t => (
              <li key={t.id} className={t.completed ? 'task-completed' : ''}>
                {editingId === t.id ? (
                  <>
                    <input value={editValues.title} onChange={e => setEditValues({ ...editValues, title: e.target.value })} />
                    <input value={editValues.description} onChange={e => setEditValues({ ...editValues, description: e.target.value })} />
                    <div className="task-controls">
                      <button className="btn" type="button" onClick={() => saveEdit(t.id)}>Save</button>
                      <button className="btn" type="button" onClick={() => setEditingId(null)}>Cancel</button>
                    </div>
                  </>
                ) : (
                  <>
                    <div>
                      <strong>{t.title}</strong>
                      <div className="muted">{t.description}</div>
                    </div>
                    <div className="task-controls">
                      <button className="btn" type="button" onClick={() => toggleComplete(t.id)}>{t.completed ? 'Undo' : 'Complete'}</button>
                      <button className="btn" type="button" onClick={() => startEdit(t)}>Edit</button>
                      <button className="btn" type="button" onClick={() => { if (window.confirm('Delete task?')) deleteTask(t.id).catch(() => alert('Delete failed')) }}>Delete</button>
                    </div>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {isManager && (
        <section style={{ marginTop: 16 }}>
          <h3>Tasks created by you</h3>
          {loading ? <p>Loading...</p> : created.length === 0 ? <p className="muted">No created tasks.</p> : (
            <ul className="task-list">
              {created.map(t => (
                <li key={t.id} className={t.completed ? 'task-completed' : ''}>
                  <div>
                    <strong>{t.title}</strong>
                    <div className="muted">{t.assignee || 'unassigned'}</div>
                  </div>
                  <div className="task-controls">
                    <button className="btn" type="button" onClick={() => toggleComplete(t.id)}>{t.completed ? 'Undo' : 'Complete'}</button>
                    <button className="btn" type="button" onClick={() => startEdit(t)}>Edit</button>
                    <button className="btn" type="button" onClick={() => { if (window.confirm('Delete task?')) deleteTask(t.id).catch(() => alert('Delete failed')) }}>Delete</button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}

