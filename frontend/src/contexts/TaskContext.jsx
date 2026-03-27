import React, { createContext, useContext, useEffect, useState } from 'react';

const API = import.meta.env.VITE_API_URL || 'http://localhost:4000';

async function callApi(path, opts = {}) {
  const res = await fetch(API + path, {
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    ...opts,
  }).catch(() => null);
  if (!res) throw new Error('network');
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw data;
  return data;
}

const TaskContext = createContext(null);
export const useTasks = () => useContext(TaskContext);

export const TaskProvider = ({ children, user }) => {
  const [assigned, setAssigned] = useState([]);
  const [created, setCreated] = useState([]);
  const [loading, setLoading] = useState(false);

  const isManager = Boolean(user && (user.role === 'manager' || user.isManager));

  const load = async () => {
    if (!user) {
      setAssigned([]);
      setCreated([]);
      return;
    }
    setLoading(true);
    try {
      const as = await callApi('/api/tasks/assigned').catch(() => ({ tasks: [] }));
      setAssigned(as.tasks || []);
      if (isManager) {
        const cr = await callApi('/api/tasks/created').catch(() => ({ tasks: [] }));
        setCreated(cr.tasks || []);
      } else {
        setCreated([]);
      }
    } catch {
      setAssigned([]);
      setCreated([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  const createTask = async (payload) => {
    const temp = { id: `tmp-${Date.now()}`, ...payload };
    if (payload.assignee === user?.email) setAssigned(prev => [temp, ...prev]);
    if (isManager) setCreated(prev => [temp, ...prev]);
    try {
      const res = await callApi('/api/tasks', { method: 'POST', body: JSON.stringify(payload) });
      const task = res.task;
      setAssigned(prev => prev.map(t => (t.id === temp.id ? task : t)));
      setCreated(prev => prev.map(t => (t.id === temp.id ? task : t)));
      return task;
    } catch (err) {
      setAssigned(prev => prev.filter(t => t.id !== temp.id));
      setCreated(prev => prev.filter(t => t.id !== temp.id));
      throw err;
    }
  };

  const updateTask = async (id, changes) => {
    setAssigned(prev => prev.map(t => (t.id === id ? { ...t, ...changes } : t)));
    setCreated(prev => prev.map(t => (t.id === id ? { ...t, ...changes } : t)));
    try {
      const res = await callApi(`/api/tasks/${id}`, { method: 'PUT', body: JSON.stringify(changes) });
      return res.task;
    } catch (e) {
      await load();
      throw e;
    }
  };

  const deleteTask = async (id) => {
    const oldAssigned = assigned;
    const oldCreated = created;
    setAssigned(prev => prev.filter(t => t.id !== id));
    setCreated(prev => prev.filter(t => t.id !== id));
    try {
      await callApi(`/api/tasks/${id}`, { method: 'DELETE' });
    } catch (e) {
      setAssigned(oldAssigned);
      setCreated(oldCreated);
      throw e;
    }
  };

  const toggleComplete = async (id) => {
    const t = assigned.find(x => x.id === id) || created.find(x => x.id === id);
    if (!t) return;
    return updateTask(id, { completed: !t.completed });
  };

  return (
    <TaskContext.Provider
      value={{
        assigned,
        created,
        loading,
        load,
        createTask,
        updateTask,
        deleteTask,
        toggleComplete,
        isManager
      }}
    >
      {children}
    </TaskContext.Provider>
  );
};

