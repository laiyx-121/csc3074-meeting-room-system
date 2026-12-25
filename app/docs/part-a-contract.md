# Application Integration Contract (`app/`)

This directory is reserved for the **Meeting Room Reservation System** web application code.

When deployed onto the Part A EC2 Auto Scaling Group instances, the infrastructure automatically clones this repository into `/opt/meeting-app/repo`, loads secrets from AWS SSM Parameter Store into `/etc/meeting-app/app.env`, and starts Nginx TLS reverse proxy on port `8443` forwarding to your app on `127.0.0.1:8000`.

## Required Contract

1. **Entrypoint script:** Provide an executable script at `app/start.sh` that starts the web server listening on **`127.0.0.1:8000`** (or `$APP_PORT`).
   - As soon as `/opt/meeting-app/repo/app/start.sh` exists and is executable, `meeting-app.service` automatically switches from the built-in multi-AZ verification fallback server to your application.
2. **Health check endpoint:** Expose **`GET /health`** returning HTTP **`200`** (without requiring login). The ALB checks `/health` every 15 seconds over HTTPS (`8443`).
3. **Stateless sessions:** Store session state in signed tokens (e.g., JWT/signed cookies) or RDS MySQL — **never** only in local EC2 memory or disk — so requests can hit either Availability Zone seamlessly.
4. **Environment variables:** Read configuration injected by `/etc/meeting-app/app.env` (populated from SSM Parameter Store under `/csc3074/meeting-room/*`):
   - `AWS_REGION` (`ap-southeast-1`)
   - `APP_PORT` (`8000`)
   - `DB_HOST`, `DB_PORT` (`3306`), `DB_NAME`, `DB_USER`, `DB_PASSWORD`
   - `S3_BUCKET_NAME`
   - `JWT_SECRET` (or `SESSION_SECRET`)
5. **AWS SDK credentials:** Do **not** hardcode AWS access keys. Use the attached EC2 IAM Instance Profile automatically via the default AWS SDK credential chain.
6. **File uploads:** Nginx allows request bodies up to `10M` (`client_max_body_size 10M`) for admin room image uploads to S3.
7. **Database booking integrity:** Use a database transaction locking the room row before checking overlap and inserting a new booking so concurrent requests across different EC2 instances cannot double-book.
