// ============================================================
// StudySprint - Project Hardening Automated Backend Test Suite
// ============================================================
const http = require('http');
const express = require('express');
const fs = require('fs');
const os = require('os');
const path = require('path');

const testDbPath = path.join(os.tmpdir(), `studysprint-hardening-${process.pid}.db`);
process.env.STUDYSPRINT_DB_PATH = testDbPath;
process.env.JWT_SECRET = process.env.JWT_SECRET || 'studysprint-hardening-test-secret';
process.env.NODE_ENV = 'test';
process.env.EMAIL_API_KEY = 'hardening-test-key';
process.env.EMAIL_API_URL = 'http://127.0.0.1:5096/emails';

const env = require('./config/env');
const db = require('./config/database');
const { apiNotFoundHandler, globalErrorHandler } = require('./middleware/errorHandler');
const { generateQuizFromNote } = require('./utils/quizGenerator');
const { sendPasswordResetEmail } = require('./utils/emailService');

const app = express();
app.use(express.json());
app.use('/api/auth', require('./routes/auth'));
app.use('/api/users', require('./routes/users'));
app.use('/api/subjects', require('./routes/subjects'));
app.use('/api/quizzes', require('./routes/quizzes'));
app.use('/api/sessions', require('./routes/sessions'));
app.use('/api/*', apiNotFoundHandler);
app.use(globalErrorHandler);

const PORT = 5097;
const BASE = `http://127.0.0.1:${PORT}/api`;

async function request(method, path, body = null, token = null, rawBody = null) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: rawBody !== null ? rawBody : (body ? JSON.stringify(body) : undefined)
  });
  const data = await res.json();
  return { status: res.status, data };
}

let passed = 0;
let failed = 0;

function assert(condition, testName) {
  if (condition) {
    passed++;
    console.log(`PASS: ${testName}`);
  } else {
    failed++;
    console.error(`FAIL: ${testName}`);
    process.exitCode = 1;
  }
}

async function runHardeningTests() {
  const server = await new Promise((resolve) => {
    const s = app.listen(PORT, '127.0.0.1', () => resolve(s));
  });

  // Start a mock slow/failing external server to test timeout & failure resilience
  const mockExternalServer = await new Promise((resolve) => {
    const m = http.createServer((req, res) => {
      if (req.url === '/emails') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ id: 'hardening-mock-email' }));
        return;
      }
      if (req.url.includes('/slow-gemini')) {
        setTimeout(() => {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end('{}');
        }, 1500);
        return;
      }
      if (req.url.includes('/failing-email')) {
        res.writeHead(503, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ message: 'External Email Service Unavailable' }));
        return;
      }
      res.writeHead(404);
      res.end();
    });
    m.listen(5096, '127.0.0.1', () => resolve(m));
  });

  try {
    console.log('\n=== StudySprint Hardening Test Suite ===\n');

    const unique = Date.now();
    const userA = {
      fullName: 'Hardening User A',
      email: `harden_a_${unique}@cit.edu`,
      username: `harden_a_${unique}`,
      password: 'Password123!',
      confirmPassword: 'Password123!'
    };
    const userB = {
      fullName: 'Hardening User B',
      email: `harden_b_${unique}@cit.edu`,
      username: `harden_b_${unique}`,
      password: 'Password123!',
      confirmPassword: 'Password123!'
    };

    await request('POST', '/auth/register', userA);
    await request('POST', '/auth/register', userB);

    const loginA = await request('POST', '/auth/login', { login: userA.username, password: userA.password });
    const loginB = await request('POST', '/auth/login', { login: userB.username, password: userB.password });
    const tokenA = loginA.data.token;
    const tokenB = loginB.data.token;

    // Test 1: Valid request returns 201
    const subjRes = await request('POST', '/subjects', { name: 'Hardening Subject', code: 'IT342' }, tokenA);
    assert(subjRes.status === 201 && subjRes.data.subject.id, '1. createSubject_validRequest_returns201');
    const subjectId = subjRes.data.subject.id;

    // Test 2: Invalid request returns 400
    const topicRes = await request('POST', `/subjects/${subjectId}/topics`, { name: 'Validation Topic' }, tokenA);
    const topicId = topicRes.data.topic.id;
    const invalidNoteRes = await request('POST', `/subjects/topics/${topicId}/notes`, { title: 'Short', content: 'Too short' }, tokenA);
    assert(invalidNoteRes.status === 400 && invalidNoteRes.data.message, '2. createNote_tooShort_returns400');

    // Test 3: Unauthenticated request returns 401
    const unauthRes = await request('GET', '/subjects');
    assert(unauthRes.status === 401, '3. getSubjects_noToken_returns401');

    // Test 4: Access to another user's record blocked (404/403)
    const crossUserSession = await request('POST', '/sessions', {
      title: 'Unauthorized Link',
      subjectId,
      scheduledAt: '2026-12-12T10:00',
      durationMinutes: 45
    }, tokenB);
    assert(crossUserSession.status === 404 || crossUserSession.status === 403, '4. createSession_otherUserSubject_returns404or403');

    // Test 5: Role check enforced on backend (403)
    const studentModRes = await request('GET', '/users/moderation', null, tokenA);
    assert(studentModRes.status === 403, '5. getModeration_studentRole_returns403');

    // Test 6: Unknown API route returns 404 JSON without stack trace
    const notFoundRes = await request('GET', '/nonexistent-endpoint', null, tokenA);
    assert(
      notFoundRes.status === 404 && notFoundRes.data.status === 404 && !notFoundRes.data.stack,
      '6. unknownApiRoute_returns404JsonNoStack'
    );

    // Test 7: Malformed JSON triggers globalErrorHandler (400 JSON, no stack)
    const malformedRes = await request('POST', '/subjects', null, tokenA, '{bad-json');
    assert(
      malformedRes.status === 400 && malformedRes.data.error === 'Bad Request' && !malformedRes.data.stack,
      '7. malformedJson_globalErrorHandler_returns400'
    );

    // Test 8: List endpoint pagination metadata
    const paginatedRes = await request('GET', '/quizzes?page=1&limit=5', null, tokenA);
    assert(
      paginatedRes.status === 200 &&
      paginatedRes.data.pagination &&
      paginatedRes.data.pagination.page === 1 &&
      paginatedRes.data.pagination.limit === 5,
      '8. getQuizzes_paginationMetadata_returns200'
    );

    // Test 9: External System 1 (Gemini API) timeout handled gracefully with fallback
    const sampleNote = [
      'REST APIs use stateless HTTP requests between client and server.',
      'BCrypt hashes passwords with a salt to defend against rainbow table attacks.',
      'JWT tokens carry signed claims and expire after a configured duration.'
    ].join(' ');
    const geminiFallback = await generateQuizFromNote('Hardening Note', sampleNote, 10, {
      apiKey: 'test-key',
      apiUrl: 'http://127.0.0.1:5096/slow-gemini',
      timeoutMs: 150
    });
    assert(
      geminiFallback.fallbackUsed === true &&
      geminiFallback.provider === 'studysprint-nlp-engine' &&
      Array.isArray(geminiFallback.questions) &&
      geminiFallback.questions.length === 10,
      '9. geminiIntegration_externalTimeout_fallsBackGracefully'
    );

    // Test 10: External System 2 (Email API) 503 failure handled gracefully with fallback
    const emailFallback = await sendPasswordResetEmail(
      { to: userA.email, fullName: userA.fullName, token: 'abc123', resetUrl: '/reset-password?token=abc123' },
      {
        apiKey: 'test-email-key',
        apiUrl: 'http://127.0.0.1:5096/failing-email',
        timeoutMs: 1000,
        nodeEnv: 'production'
      }
    );
    assert(
      emailFallback.sent === false &&
      emailFallback.fallbackUsed === true &&
      emailFallback.provider === 'unavailable',
      '10. emailIntegration_externalFailure_fallsBackGracefully'
    );

    // Test 11: Production-style email failure does not expose a reset link or leave a usable token
    env.EMAIL_API_URL = 'http://127.0.0.1:5096/failing-email';
    const failedDeliveryRes = await request('POST', '/auth/forgot-password', { login: userA.email });
    const failedToken = db.prepare(
      'SELECT used FROM password_resets WHERE userId = (SELECT id FROM users WHERE email = ?) ORDER BY id DESC LIMIT 1'
    ).get(userA.email);
    assert(
      failedDeliveryRes.status === 200 &&
      !failedDeliveryRes.data.token &&
      !failedDeliveryRes.data.resetUrl &&
      failedToken.used === 1,
      '11. forgotPassword_emailFailureDoesNotExposeOrLeaveUsableToken'
    );

    // Test 12: Password reset responses do not expose account existence or reset secrets
    env.EMAIL_API_URL = 'http://127.0.0.1:5096/emails';
    const knownResetRes = await request('POST', '/auth/forgot-password', { login: userA.email });
    const unknownResetRes = await request('POST', '/auth/forgot-password', { login: 'missing_user@example.com' });
    assert(
      knownResetRes.status === 200 &&
      unknownResetRes.status === 200 &&
      knownResetRes.data.message === unknownResetRes.data.message &&
      !knownResetRes.data.token &&
      !knownResetRes.data.resetUrl &&
      !knownResetRes.data.email,
      '12. forgotPassword_accountEnumeration_preventedAndSecretNotReturned'
    );

    // Test 13: Reset token is single-use and replay is rejected
    const resetRecord = db.prepare(
      'SELECT token FROM password_resets WHERE userId = (SELECT id FROM users WHERE email = ?) AND used = 0 ORDER BY id DESC LIMIT 1'
    ).get(userA.email);
    const resetRes = await request('POST', '/auth/reset-password', {
      token: resetRecord.token,
      newPassword: 'ResetPassword123!',
      confirmPassword: 'ResetPassword123!'
    });
    const replayRes = await request('POST', '/auth/reset-password', {
      token: resetRecord.token,
      newPassword: 'AnotherPassword123!',
      confirmPassword: 'AnotherPassword123!'
    });
    assert(
      resetRes.status === 200 &&
      replayRes.status === 400 &&
      replayRes.data.message.includes('already been used'),
      '13. resetPassword_tokenReplayRejected'
    );

    // Test 14: Duplicate subjects are rejected
    const duplicateSubjectRes = await request('POST', '/subjects', {
      name: 'Hardening Subject',
      code: 'IT342'
    }, tokenA);
    assert(
      duplicateSubjectRes.status === 409,
      '14. duplicateSubject_returns409'
    );

    // Test 15: Overlapping study sessions are rejected
    const scheduledAt = '2027-01-15T10:00';
    const firstSessionRes = await request('POST', '/sessions', {
      title: 'Study Block',
      subjectId,
      scheduledAt,
      durationMinutes: 60
    }, tokenA);
    const overlapSessionRes = await request('POST', '/sessions', {
      title: 'Overlapping Study Block',
      subjectId,
      scheduledAt: '2027-01-15T10:30',
      durationMinutes: 60
    }, tokenA);
    assert(
      firstSessionRes.status === 201 &&
      overlapSessionRes.status === 409,
      '15. overlappingStudySessions_returns409'
    );

    // Test 16: Development fallback sends the link only to the backend console
    const originalWarn = console.warn;
    let loggedResetLink = '';
    console.warn = (...args) => { loggedResetLink = args.join(' '); };
    let developmentFallback;
    try {
      developmentFallback = await sendPasswordResetEmail(
        {
          to: userA.email,
          fullName: userA.fullName,
          token: 'development-only-token',
          resetUrl: 'http://localhost:5173/reset-password?token=development-only-token'
        },
        { apiKey: '', nodeEnv: 'development' }
      );
    } finally {
      console.warn = originalWarn;
    }
    assert(
      developmentFallback.sent === true &&
      developmentFallback.provider === 'development-console' &&
      !JSON.stringify(developmentFallback).includes('development-only-token') &&
      loggedResetLink.includes('development-only-token'),
      '16. emailUnavailable_developmentFallbackLogsLinkOnlyOnBackend'
    );

    console.log(`\nTests run: ${passed + failed}, Passed: ${passed}, Failures: ${failed}\n`);
  } finally {
    mockExternalServer.close();
    server.close();
    db.close();
    for (const suffix of ['', '-shm', '-wal']) {
      const file = `${testDbPath}${suffix}`;
      if (fs.existsSync(file)) fs.unlinkSync(file);
    }
  }
}

runHardeningTests().catch((err) => {
  console.error('Hardening test runner error:', err);
  process.exit(1);
});
