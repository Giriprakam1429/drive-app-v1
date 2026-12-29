// Values come from the environment (docker compose reads them from .env).
const e = process.env;

const otpEnabled = e.OTP_ENABLED === 'true';
const required = ['JWT_SECRET', 'DB_HOST', 'DB_USER', 'DB_NAME', 'S3_URL'];
if (otpEnabled) required.push('SMTP_HOST', 'MAIL_FROM');
for (const key of required) {
  if (!e[key]) throw new Error(`Missing ${key} in .env`);
}
if (e.JWT_SECRET.length < 32) throw new Error('JWT_SECRET must be at least 32 characters');

const s3 = new URL(e.S3_URL);
if (s3.protocol !== 's3:') throw new Error('S3_URL must look like s3://bucket-name/folder');
const prefix = s3.pathname.replace(/^\/+|\/+$/g, '');

module.exports = {
  otpEnabled,
  port: Number(e.PORT || 3000),
  jwtSecret: e.JWT_SECRET,
  cookieSecure: e.COOKIE_SECURE === 'true',
  trustProxy: Number(e.TRUST_PROXY || 0),
  db: {
    host: e.DB_HOST, port: Number(e.DB_PORT || 3306), user: e.DB_USER,
    password: e.DB_PASSWORD, database: e.DB_NAME, ssl: e.DB_SSL !== 'false',
  },
  bucket: s3.hostname,
  prefix: prefix ? prefix + '/' : '',
  region: e.AWS_REGION || 'ap-south-1',
  s3Endpoint: e.S3_ENDPOINT || undefined,
  maxBytes: Number(e.MAX_FILE_MB || 100) * 1024 * 1024,
  smtp: {
    host: e.SMTP_HOST, port: Number(e.SMTP_PORT || 587),
    secure: Number(e.SMTP_PORT) === 465,
    auth: e.SMTP_USER ? { user: e.SMTP_USER, pass: e.SMTP_PASSWORD } : undefined,
  },
  mailFrom: e.MAIL_FROM,
};
