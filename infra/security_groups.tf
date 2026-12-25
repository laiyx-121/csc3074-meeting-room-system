# Standalone Security Groups with no inline ingress/egress blocks to avoid
# cross-referencing dependency cycles in Terraform.

resource "aws_security_group" "alb" {
  name        = "${var.project_name}-alb-sg"
  description = "Internet-facing ALB security group allowing HTTP/HTTPS ingress and forwarding TLS to app instances."
  vpc_id      = aws_vpc.main.id

  tags = {
    Name = "${var.project_name}-alb-sg"
  }
}

resource "aws_security_group" "app" {
  name        = "${var.project_name}-app-sg"
  description = "EC2 application tier security group: accepts private TLS port only from ALB; zero public SSH."
  vpc_id      = aws_vpc.main.id

  tags = {
    Name = "${var.project_name}-app-sg"
  }
}

resource "aws_security_group" "rds" {
  name        = "${var.project_name}-rds-sg"
  description = "RDS MySQL security group: accepts port 3306 only from the EC2 application security group."
  vpc_id      = aws_vpc.main.id

  tags = {
    Name = "${var.project_name}-rds-sg"
  }
}

# ---------------- ALB SG Rules ----------------

resource "aws_vpc_security_group_ingress_rule" "alb_https_in" {
  security_group_id = aws_security_group.alb.id
  description       = "Allow HTTPS client traffic from the internet."
  cidr_ipv4         = "0.0.0.0/0"
  from_port         = 443
  to_port           = 443
  ip_protocol       = "tcp"
}

resource "aws_vpc_security_group_ingress_rule" "alb_http_in" {
  security_group_id = aws_security_group.alb.id
  description       = "Allow HTTP client traffic for 301 redirect to HTTPS."
  cidr_ipv4         = "0.0.0.0/0"
  from_port         = 80
  to_port           = 80
  ip_protocol       = "tcp"
}

resource "aws_vpc_security_group_egress_rule" "alb_to_app_tls" {
  security_group_id            = aws_security_group.alb.id
  description                  = "Forward HTTPS requests to EC2 application instances on private TLS port."
  referenced_security_group_id = aws_security_group.app.id
  from_port                    = var.app_tls_port
  to_port                      = var.app_tls_port
  ip_protocol                  = "tcp"
}

# ---------------- App (EC2) SG Rules ----------------

resource "aws_vpc_security_group_ingress_rule" "app_from_alb_tls" {
  security_group_id            = aws_security_group.app.id
  description                  = "Accept private TLS app port strictly from ALB security group (no public SSH 22)."
  referenced_security_group_id = aws_security_group.alb.id
  from_port                    = var.app_tls_port
  to_port                      = var.app_tls_port
  ip_protocol                  = "tcp"
}

resource "aws_vpc_security_group_egress_rule" "app_https_out" {
  security_group_id = aws_security_group.app.id
  description       = "Outbound HTTPS for SSM Session Manager, S3, CloudWatch, GitHub, and package repos."
  cidr_ipv4         = "0.0.0.0/0"
  from_port         = 443
  to_port           = 443
  ip_protocol       = "tcp"
}

resource "aws_vpc_security_group_egress_rule" "app_http_out" {
  security_group_id = aws_security_group.app.id
  description       = "Outbound HTTP for OS package mirrors."
  cidr_ipv4         = "0.0.0.0/0"
  from_port         = 80
  to_port           = 80
  ip_protocol       = "tcp"
}

resource "aws_vpc_security_group_egress_rule" "app_to_rds_mysql" {
  security_group_id            = aws_security_group.app.id
  description                  = "Allow MySQL connections strictly to RDS security group."
  referenced_security_group_id = aws_security_group.rds.id
  from_port                    = 3306
  to_port                      = 3306
  ip_protocol                  = "tcp"
}

# ---------------- RDS MySQL SG Rules ----------------

resource "aws_vpc_security_group_ingress_rule" "rds_from_app_mysql" {
  security_group_id            = aws_security_group.rds.id
  description                  = "Accept MySQL port 3306 strictly from EC2 application security group."
  referenced_security_group_id = aws_security_group.app.id
  from_port                    = 3306
  to_port                      = 3306
  ip_protocol                  = "tcp"
}
