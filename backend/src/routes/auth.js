const express = require('express');
const crypto = require('crypto');
const { User, EmailOtp, getNextId } = require('../models');
const { hashPassword, verifyPassword, signToken, authenticate } = require('../utils/auth');
const { sendOtpEmail } = require('../utils/mailer');
const asyncHandler = require('../utils/asyncHandler');

const router = express.Router();

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const OTP_TTL_MS = 10 * 60 * 1000; // 10 minutes
const MAX_OTP_ATTEMPTS = 5;

function generateOtp() {
  return String(crypto.randomInt(100000, 1000000));
}

async function createAndStoreOtp(email, purpose) {
  const otp = generateOtp();
  const now = Date.now();
  const createdAt = new Date(now).toISOString();
  const expiresAt = new Date(now + OTP_TTL_MS).toISOString();

  await EmailOtp.deleteMany({ email, purpose });
  const id = await getNextId('email_otps');
  await EmailOtp.create({
    id,
    email,
    purpose,
    otp_code: otp,
    expires_at: expiresAt,
    attempts: 0,
    created_at: createdAt,
  });

  return otp;
}

async function verifyStoredOtp(email, purpose, otpInput) {
  const cleanOtp = String(otpInput || '').trim();
  if (!/^\d{6}$/.test(cleanOtp)) {
    return { ok: false, status: 400, error: 'Please enter a valid 6-digit OTP' };
  }

  const row = await EmailOtp.findOne({ email, purpose }).sort({ id: -1 }).lean();
  if (!row) {
    return { ok: false, status: 400, error: 'No OTP found for this email. Please request a new OTP.' };
  }

  if (new Date(row.expires_at).getTime() < Date.now()) {
    await EmailOtp.deleteOne({ id: row.id });
    return { ok: false, status: 400, error: 'OTP has expired. Please request a new OTP.' };
  }

  if (row.attempts >= MAX_OTP_ATTEMPTS) {
    await EmailOtp.deleteOne({ id: row.id });
    return { ok: false, status: 429, error: 'Too many invalid OTP attempts. Please request a new OTP.' };
  }

  if (row.otp_code !== cleanOtp) {
    await EmailOtp.updateOne({ id: row.id }, { $inc: { attempts: 1 } });
    return { ok: false, status: 400, error: 'Invalid OTP. Please check and try again.' };
  }

  await EmailOtp.deleteMany({ email, purpose });
  return { ok: true };
}

function toPublicUser(u) {
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role,
    phone: u.phone,
    created_at: u.created_at,
  };
}

// 1. Send Registration OTP
router.post('/send-register-otp', asyncHandler(async (req, res) => {
  const { name = 'Student', email } = req.body || {};
  const cleanEmail = String(email || '').trim().toLowerCase();

  if (!EMAIL_RE.test(cleanEmail)) {
    return res.status(400).json({ error: 'Please enter a valid email address' });
  }

  const existing = await User.findOne({ email: cleanEmail }).select('id').lean();
  if (existing) {
    return res.status(409).json({ error: 'An account with this email already exists' });
  }

  const otp = await createAndStoreOtp(cleanEmail, 'register');
  const mailRes = await sendOtpEmail({
    to: cleanEmail,
    otp,
    purpose: 'register',
    name: String(name || 'Student').trim() || 'Student',
  });

  const payload = { message: 'OTP sent to your email address', mode: mailRes.mode };
  if (mailRes.devOtp) payload.devOtp = mailRes.devOtp;
  return res.json(payload);
}));

// 2. Verify OTP & Complete Registration
router.post('/register', asyncHandler(async (req, res) => {
  const { name, email, password, phone = '', otp } = req.body || {};
  const cleanName = String(name || '').trim();
  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanPassword = String(password || '');

  if (!cleanName || !EMAIL_RE.test(cleanEmail) || cleanPassword.length < 6) {
    return res.status(400).json({
      error: 'Name, valid email, and password (at least 6 characters) are required',
    });
  }

  const existing = await User.findOne({ email: cleanEmail }).select('id').lean();
  if (existing) {
    return res.status(409).json({ error: 'An account with this email already exists' });
  }

  const check = await verifyStoredOtp(cleanEmail, 'register', otp);
  if (!check.ok) {
    return res.status(check.status).json({ error: check.error });
  }

  const passwordHash = hashPassword(cleanPassword);
  const nowIso = new Date().toISOString();
  const userId = await getNextId('users');

  const created = await User.create({
    id: userId,
    name: cleanName,
    email: cleanEmail,
    password_hash: passwordHash,
    role: 'student',
    phone: String(phone || '').trim(),
    created_at: nowIso,
  });

  const user = toPublicUser(created);
  const token = signToken(user);
  return res.status(201).json({ token, user });
}));

// 3. Send Forgot Password OTP
router.post('/forgot-password/send-otp', asyncHandler(async (req, res) => {
  const { email } = req.body || {};
  const cleanEmail = String(email || '').trim().toLowerCase();

  if (!EMAIL_RE.test(cleanEmail)) {
    return res.status(400).json({ error: 'Please enter a valid email address' });
  }

  const userRow = await User.findOne({ email: cleanEmail }).select('id name email').lean();
  if (!userRow) {
    return res.status(404).json({ error: 'No account found with this email address' });
  }

  const otp = await createAndStoreOtp(cleanEmail, 'reset_password');
  const mailRes = await sendOtpEmail({
    to: cleanEmail,
    otp,
    purpose: 'reset_password',
    name: userRow.name,
  });

  const payload = { message: 'Password reset OTP sent to your email', mode: mailRes.mode };
  if (mailRes.devOtp) payload.devOtp = mailRes.devOtp;
  return res.json(payload);
}));

// 4. Verify OTP & Reset Password
router.post('/forgot-password/reset', asyncHandler(async (req, res) => {
  const { email, otp, newPassword } = req.body || {};
  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanPassword = String(newPassword || '');

  if (!EMAIL_RE.test(cleanEmail)) {
    return res.status(400).json({ error: 'Please enter a valid email address' });
  }
  if (cleanPassword.length < 6) {
    return res.status(400).json({ error: 'New password must be at least 6 characters' });
  }

  const userRow = await User.findOne({ email: cleanEmail }).select('id').lean();
  if (!userRow) {
    return res.status(404).json({ error: 'No account found with this email address' });
  }

  const check = await verifyStoredOtp(cleanEmail, 'reset_password', otp);
  if (!check.ok) {
    return res.status(check.status).json({ error: check.error });
  }

  const passwordHash = hashPassword(cleanPassword);
  await User.updateOne({ id: userRow.id }, { $set: { password_hash: passwordHash } });

  return res.json({ message: 'Password reset successfully. You can now sign in.' });
}));

router.post('/login', asyncHandler(async (req, res) => {
  const { email, password } = req.body || {};
  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanPassword = String(password || '');

  if (!cleanEmail || !cleanPassword) {
    return res.status(400).json({ error: 'Email and password are required' });
  }

  const userRow = await User.findOne({ email: cleanEmail }).lean();
  if (!userRow || !verifyPassword(cleanPassword, userRow.password_hash)) {
    return res.status(401).json({ error: 'Invalid email or password' });
  }

  const user = toPublicUser(userRow);
  const token = signToken(user);
  return res.json({ token, user });
}));

router.get('/me', authenticate, asyncHandler(async (req, res) => {
  const userRow = await User.findOne({ id: Number(req.user.id) }).lean();
  if (!userRow) {
    return res.status(404).json({ error: 'User not found' });
  }
  return res.json({ user: toPublicUser(userRow) });
}));

module.exports = router;
