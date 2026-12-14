const express = require('express');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const testDbPath = path.join(os.tmpdir(), `studysprint-increment2-${process.pid}.db`);
process.env.STUDYSPRINT_DB_PATH = testDbPath;
process.env.JWT_SECRET = process.env.JWT_SECRET || 'studysprint-increment2-test-secret';
process.env.NODE_ENV = 'test';
process.env.EMAIL_API_KEY = 'test-email-key';
process.env.EMAIL_API_URL = 'http://127.0.0.1:5100/emails';
process.env.EMAIL_FROM = 'StudySprint Test <test@example.test>';

const db = require('./config/database');
const app = express();
app.use(express.json());
app.use('/api/auth', require('./routes/auth'));
app.use('/api/users', require('./routes/users'));

const BASE = 'http://127.0.0.1:5099/api';
let resetTokenFromEmail = null;
let passed = 0;
let failed = 0;

function assert(condition, label) {
  if (!condition) {
    failed++;
    throw new Error(`FAIL: ${label}`);
  }
  passed++;
  console.log(`PASS: ${label}`);
}

async function post(url, data, token) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(BASE + url, {
    method: 'POST',
    headers,
    body: JSON.stringify(data)
  });
  return { status: res.status, data: await res.json() };
}

async function put(url, data, token) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(BASE + url, {
    method: 'PUT',
    headers,
    body: JSON.stringify(data)
  });
  return { status: res.status, data: await res.json() };
}

async function get(url, token) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(BASE + url, { headers });
  return { status: res.status, data: await res.json() };
}

function removeTestDatabase() {
  for (const suffix of ['', '-shm', '-wal']) {
    const file = `${testDbPath}${suffix}`;
    if (fs.existsSync(file)) fs.unlinkSync(file);
  }
}

async function runTests() {
  const mockEmailServer = http.createServer((req, res) => {
    let body = '';
    req.setEncoding('utf8');
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      try {
        const email = JSON.parse(body);
        const resetLink = email.html.match(/href="([^"]+)"/);
        if (resetLink) {
          resetTokenFromEmail = new URL(resetLink[1]).searchParams.get('token');
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ id: 'mock-email-id' }));
      } catch {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ message: 'Invalid email payload.' }));
      }
    });
  });
  const testServer = http.createServer(app);

  try {
    await new Promise((resolve) => mockEmailServer.listen(5100, '127.0.0.1', resolve));
    await new Promise((resolve) => testServer.listen(5099, '127.0.0.1', resolve));

    console.log('--- Starting Increment 2 Verification Tests ---');

    const regRes = await post('/auth/register', {
      fullName: 'Test Student',
      email: 'teststudent@studysprint.com',
      username: 'teststudent',
      password: 'Password123!',
      confirmPassword: 'Password123!'
    });
    assert(regRes.status === 201, '1. Registration');

    const loginRes = await post('/auth/login', {
      login: 'teststudent@studysprint.com',
      password: 'Password123!'
    });
    assert(loginRes.status === 200, '2. Login');
    let token = loginRes.data.token;

    const profileRes = await get('/users/profile', token);
    assert(
      profileRes.status === 200 && profileRes.data.user.email === 'teststudent@studysprint.com',
      '3. View Profile'
    );

    const updateRes = await put('/users/profile', {
      fullName: 'Test Student Renamed',
      email: 'teststudent@studysprint.com',
      username: 'teststudent_renamed'
    }, token);
    assert(updateRes.status === 200 && updateRes.data.user.fullName === 'Test Student Renamed', '4. Update Profile');
    token = updateRes.data.token;

    const badPwRes = await put('/users/change-password', {
      currentPassword: 'WrongPassword!',
      newPassword: 'BrandNewPassword123!',
      confirmNewPassword: 'BrandNewPassword123!'
    }, token);
    assert(badPwRes.status === 401, '5. Reject Wrong Current Password');

    const changePwRes = await put('/users/change-password', {
      currentPassword: 'Password123!',
      newPassword: 'BrandNewPassword123!',
      confirmNewPassword: 'BrandNewPassword123!'
    }, token);
    assert(changePwRes.status === 200, '6. Change Password');

    const oldLoginRes = await post('/auth/login', {
      login: 'teststudent_renamed',
      password: 'Password123!'
    });
    assert(oldLoginRes.status === 401, '7. Old Password Rejected');

    const newLoginRes = await post('/auth/login', {
      login: 'teststudent_renamed',
      password: 'BrandNewPassword123!'
    });
    assert(newLoginRes.status === 200, '8. New Password Accepted');

    const forgotRes = await post('/auth/forgot-password', {
      login: 'teststudent@studysprint.com'
    });
    assert(
      forgotRes.status === 200 &&
      !forgotRes.data.token &&
      !forgotRes.data.resetUrl &&
      /^[a-f0-9]{64}$/i.test(resetTokenFromEmail || ''),
      '9. Reset Link Delivered by Email Without API Secret Exposure'
    );

    const verifyRes = await get('/auth/verify-reset-token/' + resetTokenFromEmail);
    assert(verifyRes.status === 200 && verifyRes.data.valid, '10. Token Verification');

    const resetRes = await post('/auth/reset-password', {
      token: resetTokenFromEmail,
      newPassword: 'ResetPasswordSuccess999!',
      confirmPassword: 'ResetPasswordSuccess999!'
    });
    assert(resetRes.status === 200, '11. Reset Password');

    const reuseRes = await post('/auth/reset-password', {
      token: resetTokenFromEmail,
      newPassword: 'AnotherPassword123!',
      confirmPassword: 'AnotherPassword123!'
    });
    assert(reuseRes.status === 400, '12. Reused Token Rejected');

    const finalLoginRes = await post('/auth/login', {
      login: 'teststudent_renamed',
      password: 'ResetPasswordSuccess999!'
    });
    assert(finalLoginRes.status === 200, '13. Login with Reset Password');

    console.log(`--- Increment 2: ${passed} passed, ${failed} failed ---`);
  } catch (error) {
    failed++;
    console.error(error.message || error);
    process.exitCode = 1;
  } finally {
    await Promise.all([
      new Promise((resolve) => testServer.close(resolve)),
      new Promise((resolve) => mockEmailServer.close(resolve))
    ]);
    db.close();
    removeTestDatabase();
  }
}

runTests().catch((error) => {
  console.error('Test execution failed:', error);
  process.exitCode = 1;
});
