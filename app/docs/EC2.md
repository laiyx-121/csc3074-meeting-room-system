# Part B on Part A's EC2 instances

Use the team's existing service and Nginx configuration. The lab environment uses **us-east-1**. The original design and [initial integration contract](part-a-contract.md) mention Singapore. The running instance gets its region from AWS_REGION.

## Before selecting this branch for deployment

1. **A** — Provision Node.js 24 and npm in the AMI or bootstrap before starting meeting-app.service. The existing bootstrap package list does not install them. Verify `node --version` and `npm --version` on the systemd PATH. Provide outbound package registry access on cold starts, or pre-install dependencies and build on the target image. The application directory must be writable during preparation.
2. **A** — Configure the repository URL and branch for a test release. Use `feature/part-b-roomly` while testing this branch, or the merged branch after review. The checked-out file `/opt/meeting-app/repo/app/start.sh` must have execute permission. The deployment script fetches and resets its checkout. Keep configuration outside Git.
3. **C** — Provide private RDS MySQL and an S3 bucket in the configured region. Allow the instance role to get, put and delete images below `rooms/`. See [object policy example](s3-policy.example.json). The API requests S3-managed AES256 encryption. A bucket requiring a customer-managed key needs a matching code and policy change.
4. **A and C** — Populate the SSM parameters below, then refresh the existing environment file. Use separate, protected configuration to initialize the database once. Do this before routing user traffic.
5. **A** — Verify both targets and allow time for a cold build. The existing update script runs curl immediately after restart, so the first probe can fail while npm is still installing. Retry the health probe with a bounded wait and verify the response belongs to Roomly.

## Systemd environment

Part A generates `/etc/meeting-app/app.env` under the SSM prefix `/csc3074/meeting-room/`. Keep this file private. Do not print it or copy it into the project. The application's production path ignores local .env files.

| SSM suffix | Variable | Expected value |
| --- | --- | --- |
| db_host | DB_HOST | RDS DNS endpoint, without protocol or port |
| db_port | DB_PORT | 3306 |
| db_name | DB_NAME | Existing application database |
| db_user | DB_USER | Runtime database user |
| db_password | DB_PASSWORD | SecureString for that user |
| s3_bucket_name | S3_BUCKET_NAME | Private bucket name without s3:// |
| public_origin | PUBLIC_ORIGIN | Optional exact HTTPS browser origin, with no trailing slash |
| db_ca | DB_CA | Optional path to an RDS CA bundle on the instance |

The loader already sets AWS_REGION and APP_PORT. The default internal port is 8000. Nginx receives HTTPS on 8443 and proxies HTTP to 127.0.0.1 on the internal port. Keep Host and X-Forwarded-Proto intact and restrict the target port to the ALB security group. Browser requests use the same external HTTPS origin. No Node TLS key is needed behind Nginx.

Production RDS connections require encryption and host verification. The application uses the CA set bundled by aws-ssl-profiles or the file specified by DB_CA. Provide the actual database endpoint. Use the SDK's EC2 role credentials. Static AWS keys in the production environment are rejected. Sessions are opaque random cookies backed by MySQL, so JWT_SECRET and SESSION_SECRET are unused. Demo users are disabled in this mode.

## One-time database setup

Provision an empty database. The [SQL grant example](mysql-grants.example.sql) assumes the named database users already exist. The group can adapt the principals. Use a short-lived setup identity for schema creation. The service does not run DDL on every instance boot.

Run the following in the app directory from a trusted session with the production settings above already injected. The normal login shell does not automatically inherit systemd's EnvironmentFile.

```sh
cd /opt/meeting-app/repo/app
export NODE_ENV=production ROOMLY_NGINX=true DEMO=false STORAGE=s3
node scripts/prepare.mjs
node server/setup.js
```

Optionally run `node server/setup.js --rooms` once to populate six sample rooms and upload their illustrations. Without this step an administrator can create rooms manually.

Provision each application account with `node server/setup.js --user`. For this one process inject ACCOUNT_EMAIL, ACCOUNT_NAME, ACCOUNT_PASSWORD (12–128 characters) and ACCOUNT_ROLE (employee or admin). Use distinct credentials for two employees and an administrator. Do not reuse local demo passwords or put passwords in command history. Remove those variables and switch back to the restricted runtime DB user.

## Start and verify

Part A's launcher calls `app/start.sh`. It prepares dependencies and builds the UI on the first run or after relevant inputs change. It then starts one application process per instance. Health checks query the rooms table. A 503 response means the application could not query it.

```sh
sudo systemctl restart meeting-app.service
sudo systemctl status meeting-app.service --no-pager
sudo journalctl -u meeting-app.service -n 40 --no-pager
curl --fail --silent --show-error http://127.0.0.1:8000/health
```

An active Roomly target returns `{"status":"ok"}`. A response containing `infrastructure-verification-fallback` comes from Part A's placeholder. Verify the external HTTPS endpoint through the ALB and check two healthy targets before the demonstration.

Record real EC2 results separately from local tests. Check that signing in survives an instance change, overlapping requests accept one booking, an admin upload produces a private object and a matching database key, and an employee can retrieve the image through the app. Keep credentials out of screenshots and logs.
