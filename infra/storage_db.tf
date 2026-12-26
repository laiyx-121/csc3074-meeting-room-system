# Managed persistence tier: Private AES256 S3 bucket, encrypted Single-AZ RDS MySQL 8.4,
# and SSM Parameter Store configuration for zero-hardcoded-secret runtime injection.

resource "random_password" "db" {
  length  = 24
  special = false
}

# ---------------- Private S3 Bucket (Room Photos) ----------------
# Note: AWS Academy Learner Lab's SCP explicitly denies s3:GetBucketObjectLockConfiguration,
# which causes hashicorp/aws v5's aws_s3_bucket resource read to fail with 403.
# We track the bucket name via a local so the bucket can be created/verified cleanly
# via AWS CLI (all 4 Public Access Block flags + AES256 enabled by default in us-east-1).

locals {
  room_images_bucket_name = var.s3_bucket_name != "" ? var.s3_bucket_name : "${var.project_name}-images-${data.aws_caller_identity.current.account_id}"
}

# ---------------- Private Encrypted RDS MySQL 8.4 ----------------

resource "aws_db_instance" "mysql" {
  identifier     = "${var.project_name}-mysql"
  engine         = "mysql"
  engine_version = "8.4.13"
  instance_class = "db.t3.micro"

  allocated_storage = 20
  storage_type      = "gp3"
  storage_encrypted = true

  db_name  = "roomly"
  username = "roomly"
  password = random_password.db.result

  db_subnet_group_name   = aws_db_subnet_group.rds.name
  vpc_security_group_ids = [aws_security_group.rds.id]
  publicly_accessible    = false
  multi_az               = false

  backup_retention_period = 7
  ca_cert_identifier      = "rds-ca-rsa2048-g1"

  skip_final_snapshot = true
  deletion_protection = false

  tags = {
    Name = "${var.project_name}-mysql"
  }
}

# ---------------- SSM Parameter Store (Runtime Env Injection) ----------------

resource "aws_ssm_parameter" "db_host" {
  name      = "${var.ssm_parameter_prefix}/db_host"
  type      = "String"
  value     = aws_db_instance.mysql.address
  overwrite = true
}

resource "aws_ssm_parameter" "db_port" {
  name      = "${var.ssm_parameter_prefix}/db_port"
  type      = "String"
  value     = tostring(aws_db_instance.mysql.port)
  overwrite = true
}

resource "aws_ssm_parameter" "db_name" {
  name      = "${var.ssm_parameter_prefix}/db_name"
  type      = "String"
  value     = aws_db_instance.mysql.db_name
  overwrite = true
}

resource "aws_ssm_parameter" "db_user" {
  name      = "${var.ssm_parameter_prefix}/db_user"
  type      = "String"
  value     = aws_db_instance.mysql.username
  overwrite = true
}

resource "aws_ssm_parameter" "db_password" {
  name      = "${var.ssm_parameter_prefix}/db_password"
  type      = "SecureString"
  value     = random_password.db.result
  overwrite = true
}

resource "aws_ssm_parameter" "s3_bucket_name" {
  name      = "${var.ssm_parameter_prefix}/s3_bucket_name"
  type      = "String"
  value     = local.room_images_bucket_name
  overwrite = true
}

resource "aws_ssm_parameter" "db_ca" {
  name      = "${var.ssm_parameter_prefix}/db_ca"
  type      = "String"
  value     = "/etc/meeting-app/rds-ca-bundle.pem"
  overwrite = true
}
