import React, { useState } from 'react';
import { apiFetch } from '../App';

export default function SignupManager({ currentUser }) {
  // currentUser is expected and should have role === 'manager'
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState('user'); // manager may create user or manager
  const [err, setErr] = useState('');
  const [success, setSuccess] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    setErr('');
    setSuccess('');
    if (!currentUser || currentUser.role !== 'manager') {
      setErr('Not authorized');
      return;
    }
    try {
      const data = await apiFetch('/api/signup', {
        method: 'POST',
        body: JSON.stringify({ name, email, password, role }),
      });
      setSuccess(`Created ${data.user.email} as ${data.user.role}`);
      setName(''); setEmail(''); setPassword(''); setRole('user');
    } catch (e) {
      setErr(e.error || 'Create failed');
    }
  };

  return (
    <div className="card auth-card">
      <h2>Create user (manager)</h2>
      <form onSubmit={submit}>
        <label>Name
          <input value={name} onChange={e => setName(e.target.value)} required />
        </label>
        <label>Email
          <input value={email} onChange={e => setEmail(e.target.value)} type="email" required />
        </label>
        <label>Password
          <input value={password} onChange={e => setPassword(e.target.value)} type="password" required />
        </label>
        <label>Role
          <select value={role} onChange={e => setRole(e.target.value)}>
            <option value="user">User</option>
            <option value="manager">Manager</option>
          </select>
        </label>

        {err && <div className="error">{err}</div>}
        {success && <div className="success" style={{ color: 'var(--accent)' }}>{success}</div>}

        <div className="actions">
          <button className="btn primary">Create user</button>
        </div>
      </form>
    </div>
  );
}
