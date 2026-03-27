import React, { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { apiFetch } from '../App';

export default function Signup({ onAuth }) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState('user'); // keep role controlled
  const [err, setErr] = useState('');
  const navigate = useNavigate();

  const submit = async (e) => {
    e.preventDefault();
    setErr('');

    try {
      // include role in payload; backend will accept or reject based on its policies
      const data = await apiFetch('/api/signup', {
        method: 'POST',
        body: JSON.stringify({ name, email, password, role }),
      });
      // authenticate new user in frontend
      onAuth(data.user);
      navigate('/');
    } catch (e) {
      setErr(e.error || 'Signup failed');
    }
  };

  return (
    <div className="card auth-card">
      <h2>Create account</h2>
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

        {/* role radio group - selectable by all users */}
        <fieldset style={{ marginTop: 8, border: 'none', padding: 0 }}>
          <legend style={{ marginBottom: 6, color: 'var(--muted)', fontSize: 13 }}>Select role</legend>

          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, marginRight: 12 }}>
            <input
              type="radio"
              name="role"
              value="user"
              checked={role === 'user'}
              onChange={() => setRole('user')}
            />
            <span>Sign up as User</span>
          </label>

          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <input
              type="radio"
              name="role"
              value="manager"
              checked={role === 'manager'}
              onChange={() => setRole('manager')}
            />
            <span>Sign up as Manager</span>
          </label>
        </fieldset>

        {err && <div className="error" style={{ marginTop: 8 }}>{err}</div>}

        <div className="actions" style={{ marginTop: 12 }}>
          <button className="btn primary">Sign up</button>
          <Link to="/login" className="link">Already have an account?</Link>
        </div>
      </form>
    </div>
  );
}