const express = require('express');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const { pipeline } = require('stream/promises');
const multer = require('multer');
const jwt = require('jsonwebtoken');
const nodemailer = require('nodemailer');
const { S3Client, GetObjectCommand, DeleteObjectCommand } = require('@aws-sdk/client-s3');
const { Upload } = require('@aws-sdk/lib-storage');
const config = require('./config');
const { pool } = require('./db');
const { requireLogin, checkPassword, credentials, limiter } = require('./auth');

const s3 = new S3Client({
  region: config.region,
  ...(config.s3Endpoint && { endpoint: config.s3Endpoint, forcePathStyle: true }),
});
const mailer = nodemailer.createTransport(config.smtp);
const upload = multer({
  dest: os.tmpdir(),
  limits: { fileSize: config.maxBytes, files: 1 },
  defParamCharset: 'utf8',
});

const router = express.Router();
router.use(requireLogin);

const hashOtp = (userId, otp) =>
  crypto.createHmac('sha256', config.jwtSecret).update(`${userId}:${otp}`).digest('hex');

async function ownFile(req) {
  const [[file]] = await pool.execute('SELECT * FROM files WHERE id = ? AND user_id = ?',
    [String(req.params.id), req.user.id]);
  return file;
}

router.get('/', async (req, res) => {
  const [rows] = await pool.execute(
    'SELECT id, name, size, created_at FROM files WHERE user_id = ? ORDER BY id DESC', [req.user.id]);
  res.json(rows);
});

router.post('/', upload.single('file'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Choose a file' });
  const name = req.file.originalname.slice(-255);
  // The S3 key is random, so user-supplied names never become paths.
  const key = `${config.prefix}${req.user.id}/${crypto.randomUUID()}`;
  try {
    await new Upload({
      client: s3,
      params: { Bucket: config.bucket, Key: key, Body: fs.createReadStream(req.file.path) },
    }).done();
    try {
      await pool.execute('INSERT INTO files (user_id, name, s3_key, size, created_at) VALUES (?, ?, ?, ?, ?)',
        [req.user.id, name, key, req.file.size, Date.now()]);
    } catch (err) {
      await s3.send(new DeleteObjectCommand({ Bucket: config.bucket, Key: key }));
      throw err;
    }
    res.status(201).json({ name });
  } finally {
    fs.rm(req.file.path, { force: true }, () => {});
  }
});

router.delete('/:id', async (req, res) => {
  const file = await ownFile(req);
  if (!file) return res.status(404).json({ error: 'File not found' });
  await s3.send(new DeleteObjectCommand({ Bucket: config.bucket, Key: file.s3_key }));
  await pool.execute('DELETE FROM files WHERE id = ?', [file.id]);
  res.json({ ok: true });
});

// A signed link that works for 60 seconds.
function downloadLink(userId, fileId) {
  const ticket = jwt.sign({ uid: userId, fid: fileId, use: 'download' }, config.jwtSecret, { expiresIn: '60s' });
  return `/api/files/${fileId}/download?ticket=${ticket}`;
}

// Download step 1: mail id + password. With OTP_ENABLED=true an OTP is mailed, otherwise the link is returned.
router.post('/:id/otp', limiter, async (req, res) => {
  const { email, password } = credentials(req.body);
  const user = email === req.user.email && await checkPassword(email, password);
  if (!user) return res.status(403).json({ error: 'Wrong mail id or password' });
  const file = await ownFile(req);
  if (!file) return res.status(404).json({ error: 'File not found' });
  if (!config.otpEnabled) return res.json({ url: downloadLink(user.id, String(file.id)) });

  const now = Date.now();
  const [[previous]] = await pool.execute('SELECT sent_at FROM otps WHERE user_id = ?', [user.id]);
  if (previous && now - previous.sent_at < 30000) {
    return res.status(429).json({ error: 'Wait 30 seconds before asking for another OTP' });
  }
  const otp = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  await pool.execute(
    'REPLACE INTO otps (user_id, file_id, otp_hash, expires_at, sent_at, attempts) VALUES (?, ?, ?, ?, ?, 0)',
    [user.id, file.id, hashOtp(user.id, otp), now + 5 * 60000, now]);
  try {
    await mailer.sendMail({
      from: config.mailFrom, to: user.email, subject: 'Your download OTP',
      text: `Your OTP is ${otp}. It is valid for 5 minutes.\nFile: ${file.name}`,
    });
  } catch (err) {
    console.error('Mail error:', err.message);
    await pool.execute('DELETE FROM otps WHERE user_id = ?', [user.id]);
    return res.status(502).json({ error: 'Could not send the OTP mail. Check SMTP settings.' });
  }
  res.json({ ok: true });
});

// Download step 2 (OTP only): check OTP (5 tries, single use) and hand out the link.
router.post('/:id/verify', limiter, async (req, res) => {
  const id = String(req.params.id);
  const [counted] = await pool.execute(
    'UPDATE otps SET attempts = attempts + 1 WHERE user_id = ? AND file_id = ? AND attempts < 5 AND expires_at > ?',
    [req.user.id, id, Date.now()]);
  if (!counted.affectedRows) return res.status(400).json({ error: 'OTP expired. Ask for a new one.' });
  const [used] = await pool.execute('DELETE FROM otps WHERE user_id = ? AND file_id = ? AND otp_hash = ?',
    [req.user.id, id, hashOtp(req.user.id, String(req.body?.otp || '').trim())]);
  if (!used.affectedRows) return res.status(400).json({ error: 'Wrong OTP' });
  res.json({ url: downloadLink(req.user.id, id) });
});

router.get('/:id/download', async (req, res) => {
  try {
    const t = jwt.verify(String(req.query.ticket), config.jwtSecret);
    if (t.use !== 'download' || t.uid !== req.user.id || t.fid !== String(req.params.id)) throw new Error();
  } catch {
    return res.status(403).json({ error: 'Verify your password to download' });
  }
  const file = await ownFile(req);
  if (!file) return res.status(404).json({ error: 'File not found' });
  const object = await s3.send(new GetObjectCommand({ Bucket: config.bucket, Key: file.s3_key }));
  res.attachment(file.name);
  res.set({ 'Content-Type': 'application/octet-stream', 'Content-Length': object.ContentLength });
  await pipeline(object.Body, res);
});

module.exports = router;
