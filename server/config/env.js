// ============================================================
// StudySprint - Environment Configuration
// ============================================================
require('dotenv').config();

const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) {
  console.error('FATAL: JWT_SECRET environment variable is not set.');
  process.exit(1);
}

const allowedOrigins = [
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  process.env.CLIENT_URL
].filter(Boolean);

module.exports = {
  PORT: process.env.PORT || 5000,
  JWT_SECRET,
  JWT_EXPIRES_IN: process.env.JWT_EXPIRES_IN || '24h',
  CLIENT_URL: process.env.CLIENT_URL || 'http://localhost:5173',
  ALLOWED_ORIGINS: allowedOrigins,
  GEMINI_API_KEY: process.env.GEMINI_API_KEY || '',
  GEMINI_TIMEOUT_MS: Number(process.env.GEMINI_TIMEOUT_MS) || 12000,
  EMAIL_API_KEY: process.env.EMAIL_API_KEY || '',
  EMAIL_API_URL: process.env.EMAIL_API_URL || 'https://api.resend.com/emails',
  EMAIL_FROM: process.env.EMAIL_FROM || 'StudySprint <noreply@studysprint.local>',
  EMAIL_TIMEOUT_MS: Number(process.env.EMAIL_TIMEOUT_MS) || 8000,
  NODE_ENV: process.env.NODE_ENV || 'development'
};
