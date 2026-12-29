# My Drive (Docker Compose)

    frontend/   Nginx + HTML/CSS/JS, serves the UI and forwards /api to the backend
    backend/    Node.js API (Aurora MySQL, S3, OTP mail)
    .env        all settings

## 1. AWS setup
- **Aurora MySQL**: allow port 3306 from the EC2 security group, then run `CREATE DATABASE drive;`.
  Tables are created by the backend.
- **S3**: private bucket (Block all public access ON).
- **IAM role** on EC2 (change the bucket name):

      {"Version":"2012-10-17","Statement":[{"Effect":"Allow",
        "Action":["s3:PutObject","s3:GetObject","s3:DeleteObject","s3:AbortMultipartUpload"],
        "Resource":"arn:aws:s3:::my-drive-bucket/uploads/*"}]}

- **Required for IAM role inside Docker**: set the instance metadata hop limit to 2,
  otherwise the container cannot get S3 credentials.

      aws ec2 modify-instance-metadata-options --instance-id i-xxxx \
        --http-put-response-hop-limit 2 --http-tokens required

- **Mail** (only when `OTP_ENABLED=true`): Amazon SES SMTP (verify sender; in sandbox also each recipient) or a Gmail app password.

## 2. Run
Install Docker and the Compose plugin, then in this folder:

    nano .env                        # DB_HOST, DB_PASSWORD, S3_URL, JWT_SECRET
    docker compose up -d --build
    docker compose ps
    docker compose logs -f backend

Open http://<server-ip>. Open port 80 in the security group.

## 3. Changing the Aurora endpoint or S3 URL
Edit `.env`, then `docker compose up -d` (no rebuild needed; `restart` does not reload .env).

## Mail OTP (off by default)
Downloads ask for mail id and password. To add the OTP later, set `OTP_ENABLED=true` and the
`SMTP_*` / `MAIL_FROM` values in `.env`, then `docker compose up -d`.

## 4. HTTPS
Put an ALB with an ACM certificate (or another HTTPS proxy) in front, then set `COOKIE_SECURE=true`.
Behind a second proxy, set `TRUST_PROXY: 2` in docker-compose.yml.

Password rules live in two files, keep them the same:
`frontend/public/rules.js` (tick boxes) and `backend/src/rules.js` (server check).
