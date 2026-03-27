import React, { useEffect, useState } from 'react';
import { Routes, Route, Link, useNavigate, Navigate } from 'react-router-dom';
import Login from './pages/Login';
import Signup from './pages/Signup';
import Dashboard from './pages/Dashboard';
import { TaskProvider } from './contexts/TaskContext';
import Tasks from './pages/Tasks';
import SignupManager from './pages/SignupManager';

const API = import.meta.env.VITE_API_URL || 'http://localhost:4000';
const USE_MOCK_TASKS = import.meta.env.VITE_MOCK_TASKS === '1';

export const apiFetch = async (path, opts = {}) => {
  const res = await fetch(API + path, {
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    ...opts,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw data;
  return data;
};

export default function App() {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();

  // Theme
  const [darkMode, setDarkMode] = useState(localStorage.getItem('theme') !== 'light');
  useEffect(() => {
    const theme = darkMode ? 'dark' : 'light';
    localStorage.setItem('theme', theme);
    document.documentElement.setAttribute('data-theme', theme);
  }, [darkMode]);

  const loadMe = async () => {
    setLoading(true);
    try {
      // race the apiFetch with a timeout so we never hang indefinitely
      const data = await Promise.race([
        apiFetch('/api/me'),
        new Promise((_, reject) => setTimeout(() => reject(new Error('me-request-timeout')), 5000))
      ]);
      setUser(data.user);
    } catch (err) {
      // network error, timeout or unauthenticated -> clear user and continue
      console.debug('loadMe error:', err && err.message ? err.message : err);
      setUser(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadMe();
  }, []);

  const logout = async () => {
    await apiFetch('/api/logout', { method: 'POST' }).catch(()=>{});
    setUser(null);
    navigate('/login');
  };

  const PublicRoute = ({ children }) => {
    if (loading) return null;
    if (user) return <Navigate to="/" replace />;
    return children;
  };

  const ProtectedRoute = ({ children }) => {
    if (loading) return null;
    if (!user) return <Navigate to="/login" replace />;
    return children;
  };

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand"><Link to="/">Auth Demo</Link></div>
        <nav>
          <button
            aria-label="Toggle theme"
            className="btn theme-toggle"
            onClick={() => setDarkMode(v => !v)}
            style={{ marginRight: 12 }}
          >
            {darkMode ? '🌙' : '☀️'}
          </button>

          {!loading && !user ? (
            <>
              <Link to="/signup">Sign up</Link>
              <Link to="/login" className="btn">Log in</Link>
            </>
          ) : (
            !loading && user && (
              <>
                {/* manager-only link to create users */}
                {user.role === 'manager' && <Link to="/signup-manager">Create user</Link>}
                <Link to="/tasks">Tasks</Link>
                <span className="welcome">Hi, {user.name}</span>
                <button className="btn" onClick={logout}>Logout</button>
              </>
            )
          )}
        </nav>
      </header>

      <main className="container">
        {loading ? (
          <div className="card auth-card"><h3>Loading...</h3></div>
        ) : (
          <TaskProvider user={user}>
            <Routes>
              <Route path="/" element={
                <div className="card">
                  <h2>Welcome{user ? `, ${user.name}` : ''}</h2>
                  {user ? (
                    <>
                      <p>You are signed in. Use the navigation links to access different sections.</p>
                    </>
                  ) : (
                    <p>You are not signed in. Use the top-right links to sign up or log in.</p>
                  )}
                </div>
              } />
              <Route path="/tasks" element={<ProtectedRoute><Tasks /></ProtectedRoute>} />
              <Route path="/login" element={<PublicRoute><Login onAuth={setUser} /></PublicRoute>} />
              <Route path="/signup" element={<PublicRoute><Signup onAuth={setUser} /></PublicRoute>} />
              <Route
                path="/signup-manager"
                element={
                  <ProtectedRoute>
                    {user && user.role === 'manager' ? (
                      <SignupManager currentUser={user} />
                    ) : (
                      <Navigate to="/" replace />
                    )}
                  </ProtectedRoute>
                }
              />
            </Routes>
          </TaskProvider>
        )}
      </main>

      <footer className="sitefoot">Demo — JWT httpOnly cookie session</footer>
    </div>
  );
}
