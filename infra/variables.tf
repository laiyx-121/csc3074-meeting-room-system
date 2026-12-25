variable "aws_region" {
  description = "AWS region for deployment. Design initially proposed ap-southeast-1; AWS Academy Learner Lab allows us-east-1."
  type        = string
  default     = "us-east-1"
}

variable "project_name" {
  description = "Prefix used to name all project resources."
  type        = string
  default     = "csc3074-meeting-room"
}

variable "vpc_cidr" {
  description = "CIDR block for the application VPC."
  type        = string
  default     = "10.0.0.0/16"
}

variable "azs" {
  description = "Two Availability Zones for high availability across subnets."
  type        = list(string)
  default     = ["us-east-1a", "us-east-1b"]
  validation {
    condition     = length(var.azs) == 2
    error_message = "Exactly two Availability Zones must be provided to match the design."
  }
}

variable "public_subnet_cidrs" {
  description = "CIDR blocks for public subnets (ALB and EC2 ASG)."
  type        = list(string)
  default     = ["10.0.1.0/24", "10.0.2.0/24"]
  validation {
    condition     = length(var.public_subnet_cidrs) == 2
    error_message = "Exactly two public subnet CIDRs must be provided."
  }
}

variable "private_db_subnet_cidrs" {
  description = "CIDR blocks for private database subnets (RDS MySQL subnet group)."
  type        = list(string)
  default     = ["10.0.11.0/24", "10.0.12.0/24"]
  validation {
    condition     = length(var.private_db_subnet_cidrs) == 2
    error_message = "Exactly two private DB subnet CIDRs must be provided."
  }
}

variable "instance_type" {
  description = "EC2 instance type for the application tier."
  type        = string
  default     = "t3.micro"
}

variable "ebs_volume_size_gb" {
  description = "Encrypted gp3 root EBS volume size in GiB per EC2 instance."
  type        = number
  default     = 8
}

variable "app_tls_port" {
  description = "Private HTTPS TLS port on EC2 (Nginx) receiving traffic from the ALB."
  type        = number
  default     = 8443
}

variable "app_internal_port" {
  description = "Localhost HTTP port where the application process listens behind Nginx."
  type        = number
  default     = 8000
}

variable "asg_min_size" {
  description = "Minimum number of EC2 instances in the Auto Scaling Group."
  type        = number
  default     = 2
}

variable "asg_desired_capacity" {
  description = "Desired number of EC2 instances in the Auto Scaling Group."
  type        = number
  default     = 2
}

variable "asg_max_size" {
  description = "Maximum number of EC2 instances in the Auto Scaling Group."
  type        = number
  default     = 3
}

variable "cpu_target_value" {
  description = "Target average CPU utilization (%) for Target Tracking auto-scaling."
  type        = number
  default     = 60.0
}

variable "acm_certificate_arn" {
  description = "Optional existing ACM certificate ARN for a custom domain. If empty, Terraform generates and imports a zero-cost self-signed certificate."
  type        = string
  default     = ""
}

variable "existing_iam_instance_profile_name" {
  description = "Optional existing IAM Instance Profile name created by Operations (Role 3). If empty, Terraform creates a least-privilege profile."
  type        = string
  default     = ""
}

variable "s3_bucket_name" {
  description = "Optional private S3 bucket name for room images. When set (and using the Terraform-managed IAM role), attaches scoped S3 read/write permissions."
  type        = string
  default     = ""
}

variable "ssm_parameter_prefix" {
  description = "AWS SSM Parameter Store path prefix for application secrets and config."
  type        = string
  default     = "/csc3074/meeting-room"
}

variable "app_git_repo_url" {
  description = "Optional HTTPS Git repository URL to clone onto EC2 instances during bootstrap."
  type        = string
  default     = ""
}

variable "app_git_branch" {
  description = "Git branch to deploy onto EC2 instances."
  type        = string
  default     = "main"
}

variable "enable_detailed_monitoring" {
  description = "Enable 1-minute EC2 detailed CloudWatch monitoring (false keeps cost at $0.00; set true during load tests if finer granularity is desired)."
  type        = bool
  default     = false
}
