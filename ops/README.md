# Security, Database & Operations Handoff (`ops/`)

Use these outputs from Part A (`terraform -chdir=infra output`) when configuring RDS MySQL, IAM policies, S3, SSM Parameter Store, and CloudWatch alarms.

## 1. Outputs Provided by Part A Infrastructure

| Terraform Output | How to Use It |
|---|---|
| `vpc_id` | VPC ID in `us-east-1` (Learner Lab allowed region) |
| `rds_db_subnet_group_name` | Select this **DB Subnet Group** when creating RDS MySQL (Single-AZ, `db.t3.micro`, non-public, encrypted) |
| `rds_security_group_id` | Attach this **Security Group** to RDS (allows inbound `3306/tcp` strictly from the EC2 app SG) |
| `ec2_instance_profile_name` | Uses `LabInstanceProfile` on AWS Academy Learner Lab (or Terraform-created least-privilege IAM Role on standard AWS accounts). |
| `asg_name` | Target this ASG (`csc3074-meeting-room-asg`) for CloudWatch alarms and dashboards |
| `target_group_arn` | Use for ALB `UnHealthyHostCount` / `HTTPCode_Target_5XX_Count` CloudWatch alarms |
| `application_https_url` | Public HTTPS endpoint (`https://<alb_dns_name>`) |

## 2. SSM Parameter Store Paths (Zero Hardcoded Secrets)

Store application configuration under **`/csc3074/meeting-room/`** as `SecureString` (for secrets) or `String`. The EC2 bootstrap script automatically pulls them into `/etc/meeting-app/app.env` (`chmod 600`) and uppercases the final path segment:

| SSM Parameter Name | Env Var Generated | Type |
|---|---|---|
| `/csc3074/meeting-room/db_host` | `DB_HOST` | `String` |
| `/csc3074/meeting-room/db_port` | `DB_PORT` | `String` (`3306`) |
| `/csc3074/meeting-room/db_name` | `DB_NAME` | `String` |
| `/csc3074/meeting-room/db_user` | `DB_USER` | `String` |
| `/csc3074/meeting-room/db_password` | `DB_PASSWORD` | `SecureString` |
| `/csc3074/meeting-room/s3_bucket_name` | `S3_BUCKET_NAME` | `String` |
| `/csc3074/meeting-room/jwt_secret` | `JWT_SECRET` | `SecureString` |

After adding or rotating any parameter, run `/opt/meeting-app/update-app.sh` via SSM Run Command (or restart the instances) to refresh `/etc/meeting-app/app.env`.

## 3. Recommended CloudWatch Alarms

- **High CPU Alarm:** `AWS/EC2` `CPUUtilization` for `AutoScalingGroupName = csc3074-meeting-room-asg` (Average > 60% for 2 consecutive periods)
- **Unhealthy Target Alarm:** `AWS/ApplicationELB` `UnHealthyHostCount` >= 1
- **Server Errors Alarm:** `AWS/ApplicationELB` `HTTPCode_Target_5XX_Count` > 5 in 5 minutes
