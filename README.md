# CSC3074 Meeting Room Reservation System — Cloud Infrastructure (Part A)

Cloud-native, multi-AZ AWS architecture for the **CSC3074 Cloud Computing Final Group Project** deployed in **US East (N. Virginia), `us-east-1`** *(initial design proposed `ap-southeast-1`; verified empirically that AWS Academy Learner Lab restricts VPC/EC2 creation to `us-east-1` and provides `LabInstanceProfile`)*.

**Part A Owner:** Lai Ying Xuan (`23064728`) — *EC2, VPC, Load Balancer, Auto Scaling, Deployment, Git*  
**Teammates:** Zhang Bo Yuan (`24076572`), Chen Yi Fei (`24101545`)

## Repository Structure

```text
csc3074-meeting-room-system/
├── infra/                       # Terraform IaC (Bonus marks!)
│   ├── versions.tf              # Terraform >= 1.5, AWS ~> 5.0, TLS ~> 4.0
│   ├── variables.tf             # Configurable parameters (region, ASG, TLS, IAM, S3)
│   ├── terraform.tfvars.example # Template variables file
│   ├── vpc.tf                   # VPC, IGW, 2 public + 2 private DB subnets, S3 Gateway Endpoint, DB subnet group
│   ├── security_groups.tf       # Chained SGs (alb -> app:8443 -> rds:3306; zero SSH 22)
│   ├── alb.tf                   # Internet-facing ALB (HTTPS 443 + HTTP 80->443 redirect, ACM cert)
│   ├── compute_asg.tf           # AL2023 t3.micro Launch Template, IAM profile, ASG (2-3), 60% CPU policy
│   └── outputs.tf               # Exported IDs/URLs for teammates and scripts
├── deploy/
│   ├── user_data.sh.tftpl       # EC2 bootstrap (Nginx TLS :8443, SSM env loader, fallback app, systemd)
│   ├── nginx-app.conf.reference # Standalone reference Nginx TLS config (client_max_body_size 10M)
│   ├── meeting-app.service.reference # Reference systemd service unit
│   └── update-app.sh            # Zero-SSH rolling deployment script invoked via SSM
├── .github/workflows/
│   └── deploy.yml               # PR/push Terraform validation + optional SSM deploy on main
├── scripts/
│   ├── test-failover.ps1        # Mandatory EC2 termination failover test + evidence log
│   ├── test-autoscaling.ps1     # Controlled stress-ng CPU load test + CloudWatch/ASG log
│   └── cost-control.ps1         # status | up | pause-compute | resume-compute | down
├── app/README.md                # Integration contract for Application Developer
└── ops/README.md                # Integration contract for Security & Operations Engineer
```

## Quick Start (Terraform Deployment)

```powershell
cd infra
Copy-Item terraform.tfvars.example terraform.tfvars
# Edit terraform.tfvars if connecting a custom ACM cert, S3 bucket, or Git repo URL

terraform init
terraform plan
terraform apply
terraform output
```

> **Note on HTTPS warning:** When `acm_certificate_arn` is left empty, Terraform auto-generates a zero-cost self-signed certificate in ACM (`meeting-room.csc3074.internal`). Use `curl -k https://<alb_dns_name>/health` or accept the browser warning during testing. Replace with a validated ACM certificate ARN if you attach a custom domain.

## Evaluation Tests

```powershell
# 1. Failover / Infrastructure Event test
.\scripts\test-failover.ps1

# 2. Auto-Scaling CPU load test (triggers 60% target tracking policy)
.\scripts\test-autoscaling.ps1 -DurationSeconds 360
```

## Budget Protection

```powershell
.\scripts\cost-control.ps1 -Action status
.\scripts\cost-control.ps1 -Action pause-compute   # Sets ASG min=0, desired=0
.\scripts\cost-control.ps1 -Action resume-compute  # Restores ASG min=2, desired=2, max=3
.\scripts\cost-control.ps1 -Action down            # Destroys stack to stop ALB hourly cost
```
