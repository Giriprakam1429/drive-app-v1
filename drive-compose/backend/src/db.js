const mysql = require('mysql2/promise');
const awsSsl = require('aws-ssl-profiles');
const { db } = require('./config');

const pool = mysql.createPool({ ...db, ssl: db.ssl ? awsSsl : undefined, connectionLimit: 10 });

// Tables are created on first start. The database itself must already exist.
async function init() {
  await pool.query(`CREATE TABLE IF NOT EXISTS users (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    email VARCHAR(254) NOT NULL UNIQUE,
    password_hash VARCHAR(100) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)`);
  await pool.query(`CREATE TABLE IF NOT EXISTS files (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    user_id BIGINT NOT NULL,
    name VARCHAR(255) NOT NULL,
    s3_key VARCHAR(512) NOT NULL,
    size BIGINT NOT NULL,
    created_at BIGINT NOT NULL,
    INDEX (user_id),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE)`);
  // One active OTP per user.
  await pool.query(`CREATE TABLE IF NOT EXISTS otps (
    user_id BIGINT PRIMARY KEY,
    file_id BIGINT NOT NULL,
    otp_hash CHAR(64) NOT NULL,
    expires_at BIGINT NOT NULL,
    sent_at BIGINT NOT NULL,
    attempts INT NOT NULL DEFAULT 0,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE)`);
}

module.exports = { pool, init };
