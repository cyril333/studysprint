// ============================================================
// StudySprint - Express Server Entry Point
// ============================================================
const express = require('express');
const cors = require('cors');
const rateLimit = require('express-rate-limit');
const path = require('path');
const fs = require('fs');
const env = require('./config/env');
const { apiNotFoundHandler, globalErrorHandler } = require('./middleware/errorHandler');

// Import routes
const authRoutes = require('./routes/auth');
const userRoutes = require('./routes/users');
const dashboardRoutes = require('./routes/dashboard');
const profileRoutes = require('./routes/profile');
const subjectRoutes = require('./routes/subjects');
const quizRoutes = require('./routes/quizzes');
const sessionRoutes = require('./routes/sessions');

const app = express();
const PORT = env.PORT;

// ── Middleware ───────────────────────────────────────────────
app.use(cors({
  origin: env.ALLOWED_ORIGINS,
  credentials: true
}));

app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true }));

// Rate limiting on auth endpoints (security requirement)
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,  // 15 minutes
  max: 50,                    // limit each IP to 50 requests per window
  message: { status: 429, error: 'Too Many Requests', message: 'Too many requests. Please try again later.' }
});

app.use('/api/auth', authLimiter);

// ── API Routes ──────────────────────────────────────────────
app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/profile', profileRoutes);
app.use('/api/subjects', subjectRoutes);
app.use('/api/quizzes', quizRoutes);
app.use('/api/sessions', sessionRoutes);

// ── Health Check ────────────────────────────────────────────
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', message: 'StudySprint API is running.' });
});

// ── Unknown API Route Handler (404 JSON) ────────────────────
app.use('/api/*', apiNotFoundHandler);

// ── Serve React Frontend (when built) ──────────────────────
const clientDist = path.join(__dirname, '..', 'client', 'dist');
if (fs.existsSync(clientDist)) {
  app.use(express.static(clientDist));
  app.get('*', (req, res) => {
    res.sendFile(path.join(clientDist, 'index.html'));
  });
}

// ── Global Error Handler (must be registered last) ──────────
app.use(globalErrorHandler);

// ── Start Server (127.0.0.1 loopback avoids university firewall prompts) ─
app.listen(PORT, '127.0.0.1', () => {
  console.log(`\n========================================`);
  console.log(`  StudySprint API Server`);
  console.log(`  Running on http://127.0.0.1:${PORT}`);
  console.log(`========================================\n`);
});
