import React, { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { apiFetch } from '../App';

export default function Login({ onAuth }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');
  const navigate = useNavigate();

  const submit = async (e) => {
    e.preventDefault();
    setErr('');
    try {
      const data = await apiFetch('/api/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      onAuth(data.user);
      navigate('/');
    } catch (e) {
      setErr(e.error || 'Login failed');
    }
  };

  return (
    <div className="card auth-card">
      <h2>Log in</h2>
      <form onSubmit={submit}>
        <label>Email
          <input value={email} onChange={e=>setEmail(e.target.value)} type="email" required />
        </label>
        <label>Password
          <input value={password} onChange={e=>setPassword(e.target.value)} type="password" required />
        </label>
        {err && <div className="error">{err}</div>}
        <div className="actions">
          <button className="btn primary">Log in</button>
          <Link to="/signup" className="link">Create account</Link>
        </div>
      </form>
    </div>
  );
}
