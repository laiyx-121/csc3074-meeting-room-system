<#
.SYNOPSIS
    Budget protection helper for CSC3074 AWS resources (target: <$10-$20 total).
    Supports: status, up, pause-compute, resume-compute, down.
.EXAMPLE
    .\scripts\cost-control.ps1 -Action status
    .\scripts\cost-control.ps1 -Action pause-compute
    .\scripts\cost-control.ps1 -Action down
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [ValidateSet("status", "up", "pause-compute", "resume-compute", "down")]
    [string]$Action,

    [string]$Region = "us-east-1",
    [string]$AsgName = "csc3074-meeting-room-asg",
    [string]$AlbName = "csc3074-meeting-room-alb",
    [string]$DbIdentifier = "csc3074-meeting-room-mysql"
)

$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot
$InfraDir = Join-Path $RepoRoot "infra"

switch ($Action) {
    "status" {
        if (-not (Get-Command aws -ErrorAction SilentlyContinue)) {
            throw "AWS CLI ('aws') is not installed or not on PATH."
        }
        Write-Host "=== Running EC2 Instances ($Region) ==="
        aws ec2 describe-instances `
            --region $Region `
            --filters "Name=instance-state-name,Values=running,pending" `
            --query "Reservations[*].Instances[*].[InstanceId,InstanceType,Placement.AvailabilityZone,PublicIpAddress,Tags[?Key=='Name'].Value|[0]]" `
            --output table

        Write-Host "`n=== Auto Scaling Group ($AsgName) ==="
        aws autoscaling describe-auto-scaling-groups `
            --region $Region `
            --auto-scaling-group-names $AsgName `
            --query "AutoScalingGroups[*].[AutoScalingGroupName,MinSize,DesiredCapacity,MaxSize,length(Instances)]" `
            --output table

        Write-Host "`n=== Application Load Balancer ($AlbName) ==="
        aws elbv2 describe-load-balancers `
            --region $Region `
            --names $AlbName `
            --query "LoadBalancers[*].[LoadBalancerName,State.Code,DNSName]" `
            --output table 2>$null

        Write-Host "`n=== RDS MySQL ($DbIdentifier) ==="
        aws rds describe-db-instances `
            --region $Region `
            --db-instance-identifier $DbIdentifier `
            --query "DBInstances[*].[DBInstanceIdentifier,DBInstanceStatus,EngineVersion,StorageEncrypted]" `
            --output table 2>$null
    }

    "up" {
        if (-not (Get-Command terraform -ErrorAction SilentlyContinue)) {
            throw "Terraform ('terraform') is not installed or not on PATH."
        }
        terraform -chdir="$InfraDir" init
        terraform -chdir="$InfraDir" apply
    }

    "pause-compute" {
        if (-not (Get-Command aws -ErrorAction SilentlyContinue)) {
            throw "AWS CLI ('aws') is not installed or not on PATH."
        }
        Write-Host "Scaling ASG '$AsgName' down to min=0, desired=0 to pause EC2 + IPv4 charges..."
        aws autoscaling update-auto-scaling-group `
            --region $Region `
            --auto-scaling-group-name $AsgName `
            --min-size 0 `
            --desired-capacity 0
        Write-Host "Stopping RDS '$DbIdentifier' (if running)..."
        aws rds stop-db-instance --region $Region --db-instance-identifier $DbIdentifier 2>$null | Out-Null
        Write-Host "Done! Reminder: the ALB continues incurring hourly base cost until you run '-Action down'."
    }

    "resume-compute" {
        if (-not (Get-Command aws -ErrorAction SilentlyContinue)) {
            throw "AWS CLI ('aws') is not installed or not on PATH."
        }
        Write-Host "Starting RDS '$DbIdentifier' (if stopped)..."
        aws rds start-db-instance --region $Region --db-instance-identifier $DbIdentifier 2>$null | Out-Null
        Write-Host "Restoring ASG '$AsgName' to min=2, desired=2, max=3..."
        aws autoscaling update-auto-scaling-group `
            --region $Region `
            --auto-scaling-group-name $AsgName `
            --min-size 2 `
            --desired-capacity 2 `
            --max-size 3
        Write-Host "Done! Wait ~2-3 minutes for both instances to pass /health checks."
    }

    "down" {
        if (-not (Get-Command terraform -ErrorAction SilentlyContinue)) {
            throw "Terraform ('terraform') is not installed or not on PATH."
        }
        Write-Host "Destroying Terraform-managed compute, ALB, and VPC resources to stop hourly charges..."
        Write-Host "Note: If RDS/S3 were created outside this stack, check them separately in the AWS Console."
        terraform -chdir="$InfraDir" destroy
    }
}
