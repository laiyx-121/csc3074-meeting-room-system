# Roomly · Meeting Room Reservation System

**Part B — Application development** · React, Node.js, Express and MySQL. Employees can find rooms, make reservations and cancel their own upcoming bookings. Administrators can manage rooms and upload photos.

[Local setup](#local-setup) · [Demo accounts](#demo-accounts) · [EC2 deployment for A and C](docs/EC2.md) · [API](docs/API.md) · [Credits and AI disclosure](docs/CREDITS.md)

## Local setup

Use Git, Node.js 24 with npm, and a running MySQL 8.4 server. Local mode stores photos in `.local/app` and requires no AWS account.

### 1. Get the code

```sh
git clone --branch feature/part-b-roomly --single-branch https://github.com/laiyx-121/csc3074-meeting-room-system.git
cd csc3074-meeting-room-system/app
npm ci
```

If you downloaded the ZIP, extract it, open a terminal in `app/` and run `npm ci`. If you already have the repository, save your current work before switching branches. Run `git fetch origin` followed by `git switch feature/part-b-roomly` from the repository root.

### 2. Prepare an empty local database

In MySQL Workbench or the MySQL command line, connect as a local database administrator. Replace the password placeholder before running these statements. If a suitable database and user already exist, skip this step and use their settings in step 3.

```sql
CREATE DATABASE roomly CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
CREATE USER 'roomly'@'localhost' IDENTIFIED BY 'REPLACE_WITH_YOUR_LOCAL_PASSWORD';
GRANT CREATE, REFERENCES, INDEX, SELECT, INSERT, UPDATE, DELETE
ON roomly.* TO 'roomly'@'localhost';
```

### 3. Configure the application

Copy `.env.example` to `.env` inside `app/`. Use the command for your shell.

| Shell | Command |
| --- | --- |
| Windows PowerShell | `Copy-Item .env.example .env` |
| macOS, Linux or Git Bash | `cp .env.example .env` |

Set `DB_PASSWORD` to the password from step 2. Check `DB_HOST=127.0.0.1`, `DB_PORT=3306`, `DB_NAME=roomly` and `DB_USER=roomly`. Keep `DEMO=true` and `STORAGE=local` for this local database only. Keep .env private. Use a separate database for AWS.

### 4. Start and check

```sh
npm run local
```

This builds the frontend, creates the tables and demo records, and starts Express. Open **[http://127.0.0.1:3074](http://127.0.0.1:3074)**. The [health endpoint](http://127.0.0.1:3074/health) should show `{"status":"ok"}`.

Press Ctrl+C to stop. For later starts use `npm start`. After frontend edits, run `npm run build` before restarting. Use `npm ci` again after a lockfile change.

## Demo accounts

The local sign-in screen has **Employee** and **Admin** shortcuts. All three local accounts use the demo password `Roomly-demo-24`.

| Role | Email |
| --- | --- |
| Employee · Alex | alex@roomly.test |
| Employee · Mei | mei@roomly.test |
| Administrator · Jordan | admin@roomly.test |

1. Sign in as Alex, select a future slot and book Willow.
2. Use a private browser window to sign in as Mei. Check that the same slot is blocked. Adjacent times are allowed.
3. Cancel in Alex's **My bookings**. Refresh Mei's page and verify the time is available again.
4. Sign in as Admin. In **Manage rooms**, add a room, upload a JPEG, PNG or WebP photo up to 5 MiB and confirm it appears in the employee view.

## Checks and troubleshooting

| Symptom | Check |
| --- | --- |
| Access denied or connection refused | Check MySQL is running, the local user has access and .env points to the right port. |
| The homepage returns 404 | Run `npm run build` in app/ and start the server from the same directory. |
| Port already in use | Stop the other local process or change PORT in .env. APP_PORT takes priority if set. |
| No sample photos or rooms | Check DEMO=true and the local data directory. On a fresh local demo database run `npm run db:init`. |

For automated tests, create a separate MySQL database named `roomly_test` with the same table privileges. Copy the local configuration to `.env.test`, change NODE_ENV to test, DB_NAME to roomly_test and LOCAL_DIR to .local/test. Use the test database user and password. Keep DEMO=true and STORAGE=local. Use a fresh test database for reproducible results. The suite creates test records.

```sh
npm test
npm run test:ui
```

The API suite starts two independent Node processes and checks concurrent bookings against the same MySQL database. The UI suite expects a built frontend and uses Edge on Windows. On other systems install the Playwright browser with `npx playwright install chromium` first.

## Team deployment

A's launcher calls [start.sh](start.sh) in production behind Nginx. The local npm command and the EC2 startup script use different settings. Read [the deployment steps](docs/EC2.md) before merging. Node.js and npm must be available on each instance. The EC2 script expects the SSM database and S3 settings. It does not create the database or local demo accounts.

Local tests do not cover the live AWS deployment. Use the team's ALB, S3, RDS and CloudWatch checks after deployment.
