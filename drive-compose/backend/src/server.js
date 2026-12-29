const express = require('express');
const cookieParser = require('cookie-parser');
const config = require('./config');
const db = require('./db');
const auth = require('./auth');
const files = require('./files');

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', config.trustProxy);
app.use(express.json({ limit: '10kb' }));
app.use(cookieParser());
app.get('/health', (req, res) => res.send('ok'));
app.use('/api/auth', auth.router);
app.use('/api/files', files);
app.use((err, req, res, next) => {
  if (err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'File is too large' });
  console.error(err);
  if (res.headersSent) return res.destroy();
  res.status(err.status || 500).json({ error: 'Something went wrong' });
});

db.init()
  .then(() => app.listen(config.port, () => console.log(`Drive running on port ${config.port}`)))
  .catch((err) => { console.error('Database connection failed:', err.message); process.exit(1); });
