output "alb_dns_name" {
  description = "Public DNS name of the internet-facing Application Load Balancer."
  value       = aws_lb.app.dns_name
}

output "application_https_url" {
  description = "HTTPS endpoint URL for testing the deployed application."
  value       = "https://${aws_lb.app.dns_name}"
}

output "vpc_id" {
  description = "ID of the project VPC."
  value       = aws_vpc.main.id
}

output "public_subnet_ids" {
  description = "IDs of the two public subnets (ALB & EC2 ASG) across two AZs."
  value       = aws_subnet.public[*].id
}

output "private_db_subnet_ids" {
  description = "IDs of the two private database subnets across two AZs."
  value       = aws_subnet.private_db[*].id
}

output "rds_db_subnet_group_name" {
  description = "Name of the RDS DB subnet group (share with Role 3 / database setup)."
  value       = aws_db_subnet_group.rds.name
}

output "alb_security_group_id" {
  description = "Security group ID attached to the ALB."
  value       = aws_security_group.alb.id
}

output "app_security_group_id" {
  description = "Security group ID attached to EC2 application instances."
  value       = aws_security_group.app.id
}

output "rds_security_group_id" {
  description = "Security group ID to attach to the RDS MySQL instance (share with Role 3 / database setup)."
  value       = aws_security_group.rds.id
}

output "asg_name" {
  description = "Name of the Auto Scaling Group."
  value       = aws_autoscaling_group.app.name
}

output "target_group_arn" {
  description = "ARN of the ALB HTTPS target group."
  value       = aws_lb_target_group.app.arn
}

output "ec2_instance_profile_name" {
  description = "IAM Instance Profile name attached to EC2 instances."
  value       = local.effective_instance_profile_name
}

output "s3_room_images_bucket" {
  description = "Private AES256-encrypted S3 bucket storing room photos."
  value       = local.room_images_bucket_name
}

output "rds_mysql_endpoint" {
  description = "Private RDS MySQL 8.4 hostname (no port)."
  value       = aws_db_instance.mysql.address
}
