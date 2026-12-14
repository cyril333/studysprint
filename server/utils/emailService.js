// ============================================================
// StudySprint - External Email Delivery Service (Resilience)
// ============================================================
const env = require('../config/env');

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[character]);
}

function useDevelopmentFallback(resetUrl, reason, nodeEnv = env.NODE_ENV) {
  if (nodeEnv !== 'development') {
    return {
      sent: false,
      provider: 'unavailable',
      fallbackUsed: true,
      message: 'Email delivery is unavailable.'
    };
  }

  console.warn(`[Development Password Reset] ${reason}. Open this local reset link: ${resetUrl}`);
  return {
    sent: true,
    provider: 'development-console',
    fallbackUsed: true,
    message: 'Reset link written to the backend development console.'
  };
}

/**
 * Sends a password reset email via external HTTP Email API (e.g., Resend).
 * Enforces strict AbortController connect/read timeout, logs failures on
 * the backend, and uses a console-only fallback in local development.
 */
async function sendPasswordResetEmail({ to, fullName, token, resetUrl }, options = {}) {
  const apiKey = options.apiKey !== undefined ? options.apiKey : env.EMAIL_API_KEY;
  const apiUrl = options.apiUrl || env.EMAIL_API_URL;
  const timeoutMs = options.timeoutMs || env.EMAIL_TIMEOUT_MS;

  if (!apiKey) {
    return useDevelopmentFallback(resetUrl, 'Email service is not configured', options.nodeEnv);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(apiUrl, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        from: env.EMAIL_FROM,
        to: [to],
        subject: 'StudySprint Password Reset Request',
        html: `<p>Hello ${escapeHtml(fullName)},</p><p>Use this single-use token to reset your password (valid for 30 minutes): <strong>${escapeHtml(token)}</strong></p><p>Reset link: <a href="${escapeHtml(resetUrl)}">${escapeHtml(resetUrl)}</a></p>`
      })
    });

    if (!response.ok) {
      throw new Error(`Email API returned HTTP ${response.status}`);
    }

    return {
      sent: true,
      provider: 'external-email-api',
      fallbackUsed: false,
      message: 'Password reset instructions sent to your email.'
    };
  } catch (err) {
    const reason = err.name === 'AbortError'
      ? `Request timed out after ${timeoutMs}ms`
      : err.message;
    console.error('[Email API Error]', reason);

    return useDevelopmentFallback(resetUrl, `Email API failure: ${reason}`, options.nodeEnv);
  } finally {
    clearTimeout(timer);
  }
}

module.exports = { sendPasswordResetEmail };
