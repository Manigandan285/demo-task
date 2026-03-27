const express = require('express');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
require('dotenv').config();

const app = express();
const PORT = parseInt(process.env.PORT || '4000', 10);
const JWT_SECRET = process.env.JWT_SECRET || 'devsecret';
const FRONTEND = process.env.FRONTEND_ORIGIN || 'http://localhost:5175';
const COOKIE_NAME = process.env.COOKIE_NAME || 'jid';
const MONGO_URI = process.env.MONGO_URI || 'mongodb://localhost:27017/authdemo';

app.use(express.json());
app.use(cookieParser());
app.use(cors({
  origin: (origin, callback) => {
    // allow requests without origin (curl/postman) and allow localhost origins (any port) for local dev
    if (!origin) return callback(null, true);
    try {
      const parsed = new URL(origin);
      // allow configured FRONTEND or any http(s)://localhost:<port>
      if (origin === FRONTEND || parsed.hostname === 'localhost') return callback(null, true);
    } catch (e) {
      // if origin isn't a valid URL, block it
    }
    return callback(new Error('Not allowed by CORS'), false);
  },
  credentials: true,
}));

// optionally load rate limiter (if installed); otherwise noop
let rateLimit = null;
try {
  // eslint-disable-next-line global-require
  rateLimit = require('express-rate-limit');
} catch (e) {
  rateLimit = null;
}

// apply rate limiting middleware if available
if (rateLimit) {
  const authLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 10,
    standardHeaders: true,
    legacyHeaders: false,
    message: { ok: false, error: 'Too many auth attempts, try later' }
  });
  const apiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 200,
    standardHeaders: true,
    legacyHeaders: false,
    message: { ok: false, error: 'Too many requests, slow down' }
  });
  app.use('/api', apiLimiter);
  // attach auth limiter to auth routes later manually by checking authLimiter
  app._authLimiter = authLimiter;
} else {
  // no-op handlers to simplify later checks
  app._authLimiter = null;
}

// try to load mongoose; if missing, fall back to in-memory
let useMongo = false;
let mongoose = null;
let User = null;
let Task = null;
let ActivityLog = null;

try {
  // eslint-disable-next-line global-require
  mongoose = require('mongoose');
} catch (e) {
  console.warn('mongoose not installed, falling back to in-memory backend. To use MongoDB run `npm --prefix backend install mongoose`.');
  useMongo = false;
}

// If mongoose is available, try to connect with retries.
// On persistent failure, we log and continue with in-memory mode.
if (mongoose) {
  const connectWithRetries = async (uri, attempts = 5, delayMs = 1000) => {
    for (let i = 1; i <= attempts; i++) {
      try {
        await mongoose.connect(uri, { useNewUrlParser: true, useUnifiedTopology: true });
        console.log('Connected to MongoDB at', uri);
        return true;
      } catch (err) {
        console.warn(`MongoDB connection attempt ${i} failed: ${err.message}`);
        if (i < attempts) {
          console.log(`Retrying in ${delayMs}ms...`);
          // eslint-disable-next-line no-await-in-loop
          await new Promise(r => setTimeout(r, delayMs));
        } else {
          console.error('All MongoDB connection attempts failed. Falling back to in-memory backend.');
          return false;
        }
      }
    }
    return false;
  };

  (async () => {
    const ok = await connectWithRetries(MONGO_URI, 5, 1500); // use the single MONGO_URI above
    if (ok) {
      useMongo = true;
      // define models
      const { Schema } = mongoose;

      const userSchema = new Schema({
        name: { type: String, required: true, trim: true },
        email: { type: String, required: true, lowercase: true, unique: true, index: true },
        passwordHash: { type: String, required: true },
        role: { type: String, enum: ['user', 'manager'], default: 'user' },
      }, { timestamps: true });

      const taskSchema = new Schema({
        title: { type: String, required: true },
        description: { type: String, default: '' },
        creatorId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
        assignee: { type: String, required: true },
        status: { type: String, enum: ['todo', 'in-progress', 'done'], default: 'todo' },
        completed: { type: Boolean, default: false }
      }, { timestamps: true });

      const activitySchema = new Schema({
        taskId: { type: Schema.Types.ObjectId, ref: 'Task', required: true },
        action: { type: String, required: true },
        userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
        detail: { type: Schema.Types.Mixed },
      }, { timestamps: true });

      User = mongoose.model('User', userSchema);
      Task = mongoose.model('Task', taskSchema);
      ActivityLog = mongoose.model('ActivityLog', activitySchema);
    } else {
      useMongo = false;
    }
  })();
} else {
  useMongo = false;
}

/* ---------- In-memory fallback stores & helpers ---------- */
const inMemory = {
  users: new Map(), // email -> { id, name, passwordHash, role }
  tasks: [], // array of task objects
  logs: [],  // array of activity objects
};

async function getUserByEmailMemory(email) {
  return inMemory.users.get(email.toLowerCase()) || null;
}

// -------------------- ADD: auth helpers --------------------
function signToken(payload) {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: '2h' });
}

function authMiddleware(req, res, next) {
  const token = req.cookies[COOKIE_NAME];
  if (!token) return res.status(401).json({ ok: false, error: 'Not authenticated' });
  try {
    const data = jwt.verify(token, JWT_SECRET);
    req.user = data;
    return next();
  } catch (e) {
    return res.status(401).json({ ok: false, error: 'Invalid token' });
  }
}

function requireRole(role) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ ok: false, error: 'Not authenticated' });
    if (req.user.role !== role) return res.status(403).json({ ok: false, error: 'Forbidden' });
    return next();
  };
}
// -------------------- END add --------------------

/* ---------- Routes: both persistent (mongo) and in-memory implementations ---------- */

/* AUTH: signup/login/logout/me */
const applyAuthRoutes = () => {
  // signup
  app.post('/api/signup', app._authLimiter || ((req, res, next) => next()), async (req, res) => {
    const { name, email, password, role } = req.body || {};
    if (!name || !email || !password) return res.status(400).json({ ok: false, error: 'Missing fields' });
    const normalizedRole = (role === 'manager') ? 'manager' : 'user';

    if (useMongo) {
      const existing = await User.findOne({ email: email.toLowerCase() }).exec();
      if (existing) return res.status(409).json({ ok: false, error: 'User exists' });
      const passwordHash = await bcrypt.hash(password, 10);
      const u = new User({ name, email: email.toLowerCase(), passwordHash, role: normalizedRole });
      await u.save();
      const token = signToken({ id: String(u._id), email: u.email, name: u.name, role: u.role });
      res.cookie(COOKIE_NAME, token, { httpOnly: true, sameSite: 'lax', secure: false, maxAge: 2 * 60 * 60 * 1000 });
      return res.json({ ok: true, user: { id: String(u._id), email: u.email, name: u.name, role: u.role } });
    }

    // in-memory
    if (inMemory.users.has(email.toLowerCase())) return res.status(409).json({ ok: false, error: 'User exists' });
    const passwordHash = await bcrypt.hash(password, 10);
    const id = String(Date.now()) + '-' + Math.random().toString(36).slice(2,8);
    inMemory.users.set(email.toLowerCase(), { id, name, passwordHash, role: normalizedRole });
    const token = signToken({ id, email: email.toLowerCase(), name, role: normalizedRole });
    res.cookie(COOKIE_NAME, token, { httpOnly: true, sameSite: 'lax', secure: false, maxAge: 2 * 60 * 60 * 1000 });
    return res.json({ ok: true, user: { id, email: email.toLowerCase(), name, role: normalizedRole } });
  });

  // login
  app.post('/api/login', app._authLimiter || ((req, res, next) => next()), async (req, res) => {
    const { email, password } = req.body || {};
    if (!email || !password) return res.status(400).json({ ok: false, error: 'Missing fields' });

    if (useMongo) {
      const u = await User.findOne({ email: email.toLowerCase() }).exec();
      if (!u) return res.status(401).json({ ok: false, error: 'Invalid credentials' });
      const match = await bcrypt.compare(password, u.passwordHash);
      if (!match) return res.status(401).json({ ok: false, error: 'Invalid credentials' });
      const token = signToken({ id: String(u._id), email: u.email, name: u.name, role: u.role });
      res.cookie(COOKIE_NAME, token, { httpOnly: true, sameSite: 'lax', secure: false, maxAge: 2 * 60 * 60 * 1000 });
      return res.json({ ok: true, user: { id: String(u._id), email: u.email, name: u.name, role: u.role } });
    }

    const um = await getUserByEmailMemory(email);
    if (!um) return res.status(401).json({ ok: false, error: 'Invalid credentials' });
    const match = await bcrypt.compare(password, um.passwordHash);
    if (!match) return res.status(401).json({ ok: false, error: 'Invalid credentials' });
    const token = signToken({ id: um.id, email: email.toLowerCase(), name: um.name, role: um.role });
    res.cookie(COOKIE_NAME, token, { httpOnly: true, sameSite: 'lax', secure: false, maxAge: 2 * 60 * 60 * 1000 });
    return res.json({ ok: true, user: { id: um.id, email: email.toLowerCase(), name: um.name, role: um.role } });
  });

  // logout
  app.post('/api/logout', (req, res) => {
    res.clearCookie(COOKIE_NAME, { httpOnly: true, sameSite: 'lax', secure: false });
    return res.json({ ok: true });
  });

  // me
  app.get('/api/me', authMiddleware, async (req, res) => {
    const { id, email, name, role } = req.user;
    return res.json({ ok: true, user: { id, email, name, role } });
  });
};

/* TASK endpoints */
const applyTaskRoutes = () => {
  // GET assigned tasks
  app.get('/api/tasks/assigned', authMiddleware, async (req, res) => {
    if (useMongo) {
      const items = await Task.find({ assignee: req.user.email }).sort({ createdAt: -1 }).exec();
      return res.json({ ok: true, tasks: items });
    }
    const assigned = inMemory.tasks.filter(t => t.assignee === req.user.email);
    return res.json({ ok: true, tasks: assigned });
  });

  // GET created tasks (manager only)
  app.get('/api/tasks/created', authMiddleware, (req, res) => {
    if (req.user.role !== 'manager') return res.status(403).json({ ok: false, error: 'Forbidden' });
    if (useMongo) {
      Task.find({ creatorId: req.user.id }).sort({ createdAt: -1 }).then(items => res.json({ ok: true, tasks: items })).catch(()=>res.json({ ok:true, tasks:[] }));
      return;
    }
    const created = inMemory.tasks.filter(t => t.creatorId === req.user.id);
    return res.json({ ok: true, tasks: created });
  });

  // POST create task
  app.post('/api/tasks', authMiddleware, async (req, res) => {
    const { title, description, assignee } = req.body || {};
    if (!title) return res.status(400).json({ ok: false, error: 'Missing title' });

    const assignTo = assignee ? assignee.toLowerCase() : req.user.email;
    if (assignee && assignTo !== req.user.email && req.user.role !== 'manager') {
      return res.status(403).json({ ok: false, error: 'Only managers can assign tasks to others' });
    }

    if (useMongo) {
      const assigneeUser = await User.findOne({ email: assignTo }).exec();
      if (!assigneeUser) return res.status(400).json({ ok: false, error: 'Assignee not found' });
      const task = new Task({
        title,
        description: description || '',
        creatorId: req.user.id,
        assignee: assignTo,
        status: 'todo',
        completed: false
      });
      await task.save();
      await ActivityLog.create({ taskId: task._id, action: 'created', userId: req.user.id, detail: { title: task.title, assignee: task.assignee } });
      return res.status(201).json({ ok: true, task });
    }

    // in-memory
    if (!inMemory.users.has(assignTo)) return res.status(400).json({ ok: false, error: 'Assignee not found' });
    const id = String(Date.now()) + '-' + Math.random().toString(36).slice(2,8);
    const now = new Date().toISOString();
    const task = { id, title, description: description||'', assignee: assignTo, creatorId: req.user.id, status: 'todo', completed: false, createdAt: now, updatedAt: now };
    inMemory.tasks.push(task);
    inMemory.logs.push({ id: String(Date.now()) + '-log', taskId: id, action: 'created', userId: req.user.id, detail: { title: task.title, assignee: task.assignee }, createdAt: now });
    return res.status(201).json({ ok: true, task });
  });

  // PUT update task
  app.put('/api/tasks/:id', authMiddleware, async (req, res) => {
    const { id } = req.params;
    if (useMongo) {
      const t = await Task.findById(id).exec();
      if (!t) return res.status(404).json({ ok: false, error: 'Task not found' });
      if (req.user.role === 'manager') {
        const { title, description, assignee, status, completed } = req.body || {};
        const changes = {};
        if (assignee !== undefined) {
          const assigneeUser = await User.findOne({ email: assignee.toLowerCase() }).exec();
          if (!assigneeUser) return res.status(400).json({ ok: false, error: 'Assignee not found' });
          t.assignee = assignee.toLowerCase();
          changes.assignee = t.assignee;
        }
        if (title !== undefined) { t.title = title; changes.title = title; }
        if (description !== undefined) { t.description = description; changes.description = description; }
        if (status !== undefined) { t.status = status; changes.status = status; }
        if (completed !== undefined) { t.completed = !!completed; changes.completed = !!completed; }
        await t.save();
        await ActivityLog.create({ taskId: t._id, action: 'updated', userId: req.user.id, detail: changes });
        return res.json({ ok: true, task: t });
      }
      if (req.user.email !== t.assignee) return res.status(403).json({ ok: false, error: 'Forbidden' });
      const { status, completed } = req.body || {};
      const changes = {};
      if (status !== undefined) { t.status = status; changes.status = status; }
      if (completed !== undefined) { t.completed = !!completed; changes.completed = !!completed; }
      await t.save();
      await ActivityLog.create({ taskId: t._id, action: 'updated', userId: req.user.id, detail: changes });
      return res.json({ ok: true, task: t });
    }

    // in-memory
    const idx = inMemory.tasks.findIndex(x => x.id === id);
    if (idx === -1) return res.status(404).json({ ok: false, error: 'Task not found' });
    const t = inMemory.tasks[idx];
    if (req.user.role === 'manager') {
      const { title, description, assignee, status, completed } = req.body || {};
      const changes = {};
      if (assignee !== undefined) {
        if (!inMemory.users.has(assignee.toLowerCase())) return res.status(400).json({ ok: false, error: 'Assignee not found' });
        t.assignee = assignee.toLowerCase();
        changes.assignee = t.assignee;
      }
      if (title !== undefined) { t.title = title; changes.title = title; }
      if (description !== undefined) { t.description = description; changes.description = description; }
      if (status !== undefined) { t.status = status; changes.status = status; }
      if (completed !== undefined) { t.completed = !!completed; changes.completed = !!completed; }
      t.updatedAt = new Date().toISOString();
      inMemory.logs.push({ id: String(Date.now()) + '-log', taskId: id, action: 'updated', userId: req.user.id, detail: changes, createdAt: new Date().toISOString() });
      return res.json({ ok: true, task: t });
    }
    if (req.user.email !== t.assignee) return res.status(403).json({ ok: false, error: 'Forbidden' });
    const { status, completed } = req.body || {};
    const changes = {};
    if (status !== undefined) { t.status = status; changes.status = status; }
    if (completed !== undefined) { t.completed = !!completed; changes.completed = !!completed; }
    t.updatedAt = new Date().toISOString();
    inMemory.logs.push({ id: String(Date.now()) + '-log', taskId: id, action: 'updated', userId: req.user.id, detail: changes, createdAt: new Date().toISOString() });
    return res.json({ ok: true, task: t });
  });

  // DELETE task (manager only)
  app.delete('/api/tasks/:id', authMiddleware, (req, res) => {
    if (req.user.role !== 'manager') return res.status(403).json({ ok: false, error: 'Forbidden' });
    const { id } = req.params;
    if (useMongo) {
      Task.findById(id).then(t => {
        if (!t) return res.status(404).json({ ok: false, error: 'Task not found' });
        Task.deleteOne({ _id: id }).then(() => {
          ActivityLog.create({ taskId: id, action: 'deleted', userId: req.user.id, detail: { title: t.title } });
          return res.json({ ok: true });
        }).catch(() => res.status(500).json({ ok: false, error: 'delete failed' }));
      }).catch(()=>res.status(500).json({ ok:false, error:'error' }));
      return;
    }
    const idx = inMemory.tasks.findIndex(x => x.id === id);
    if (idx === -1) return res.status(404).json({ ok: false, error: 'Task not found' });
    const [removed] = inMemory.tasks.splice(idx, 1);
    inMemory.logs.push({ id: String(Date.now()) + '-log', taskId: id, action: 'deleted', userId: req.user.id, detail: { title: removed.title }, createdAt: new Date().toISOString() });
    return res.json({ ok: true });
  });

  // GET logs for a task
  app.get('/api/tasks/:id/logs', authMiddleware, async (req, res) => {
    const { id } = req.params;
    if (useMongo) {
      const t = await Task.findById(id).exec();
      if (!t) return res.status(404).json({ ok: false, error: 'Task not found' });
      if (req.user.role === 'manager' && String(t.creatorId) === String(req.user.id)) {
        const logs = await ActivityLog.find({ taskId: id }).sort({ createdAt: -1 }).exec();
        return res.json({ ok: true, logs });
      }
      if (req.user.email === t.assignee) {
        const logs = await ActivityLog.find({ taskId: id }).sort({ createdAt: -1 }).exec();
        return res.json({ ok: true, logs });
      }
      return res.status(403).json({ ok: false, error: 'Forbidden' });
    }
    const t = inMemory.tasks.find(x => x.id === id);
    if (!t) return res.status(404).json({ ok: false, error: 'Task not found' });
    if (req.user.role === 'manager' && t.creatorId === req.user.id) {
      const logs = inMemory.logs.filter(l => l.taskId === id).sort((a,b)=> b.createdAt.localeCompare(a.createdAt));
      return res.json({ ok: true, logs });
    }
    if (req.user.email === t.assignee) {
      const logs = inMemory.logs.filter(l => l.taskId === id).sort((a,b)=> b.createdAt.localeCompare(a.createdAt));
      return res.json({ ok: true, logs });
    }
    return res.status(403).json({ ok: false, error: 'Forbidden' });
  });

  // debug: list users (manager-only)
  app.get('/api/debug/users', authMiddleware, (req, res) => {
    if (useMongo) {
      if (req.user.role !== 'manager') return res.status(403).json({ ok: false, error: 'Forbidden' });
      User.find().select('email name role').lean().exec().then(all => res.json({ ok:true, users: all })).catch(()=>res.json({ok:true, users:[]}));
      return;
    }
    if (req.user.role !== 'manager') return res.status(403).json({ ok: false, error: 'Forbidden' });
    const all = Array.from(inMemory.users.entries()).map(([email, u]) => ({ email, id: u.id, name: u.name, role: u.role }));
    return res.json({ ok: true, users: all });
  });
};

applyAuthRoutes();
applyTaskRoutes();

// --- new: seed demo data for in-memory mode ---
function seedInMemoryDemo() {
  if (useMongo) return;
  if (inMemory.users.size > 0) return; // don't reseed
  (async () => {
    const now = new Date().toISOString();
    const mgrPass = await bcrypt.hash('password', 10);
    const usrPass = await bcrypt.hash('password', 10);
    const mgrId = 'mgr-' + Date.now();
    const usrId = 'usr-' + (Date.now() + 1);

    inMemory.users.set('manager@example.com', {
      id: mgrId,
      name: 'Manager',
      passwordHash: mgrPass,
      role: 'manager',
    });
    inMemory.users.set('user@example.com', {
      id: usrId,
      name: 'User',
      passwordHash: usrPass,
      role: 'user',
    });

    const taskId = 'task-' + Date.now();
    inMemory.tasks.push({
      id: taskId,
      title: 'Demo: Prepare report',
      description: 'Sample task assigned to user@example.com',
      assignee: 'user@example.com',
      creatorId: mgrId,
      status: 'todo',
      completed: false,
      createdAt: now,
      updatedAt: now,
    });

    inMemory.logs.push({
      id: 'log-' + Date.now(),
      taskId,
      action: 'created',
      userId: mgrId,
      detail: { title: 'Demo: Prepare report', assignee: 'user@example.com' },
      createdAt: now,
    });

    console.log('Seeded in-memory demo accounts:');
    console.log('  manager@example.com  (password: password)  role: manager');
    console.log('  user@example.com     (password: password)  role: user');
    console.log('You can log in with these on the frontend.');
  })();
}
// --- end seed ---

/* resilient server start */
const START_RETRY_MAX = 8;
let serverInstance = null;
function startServer(port, attemptsLeft = START_RETRY_MAX) {
  serverInstance = app.listen(port, () => {
    const p = serverInstance.address().port;
    console.log(`Auth backend running on http://localhost:${p} (useMongo=${useMongo})`);
    if (!useMongo) {
      console.warn('MongoDB not in use. Running with in-memory storage.');
      console.warn('To enable MongoDB: install mongoose in backend and set MONGO_URI then restart:');
      console.warn('  cd backend && npm install mongoose');
      console.warn('  set MONGO_URI or edit backend/.env');
      // seed demo data so frontend has accounts/tasks to use
      seedInMemoryDemo();
    } else {
      console.log('Connected to MongoDB. Using persistent storage.');
    }
  });

  serverInstance.on('error', (err) => {
    if (err && err.code === 'EADDRINUSE' && attemptsLeft > 0) {
      console.warn(`Port ${port} in use, trying ${port + 1} (attempts left: ${attemptsLeft - 1})...`);
      setTimeout(() => {
        startServer(port + 1, attemptsLeft - 1);
      }, 200);
    } else {
      console.error('Failed to start server:', err);
      process.exit(1);
    }
  });
}

startServer(PORT);
