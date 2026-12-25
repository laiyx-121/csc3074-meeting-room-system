<#
.SYNOPSIS
    Mandatory CSC3074 Infrastructure Event Test: terminates one EC2 instance in
    the Auto Scaling Group and documents ALB target removal + ASG replacement.
.EXAMPLE
    .\scripts\test-failover.ps1
#>
[CmdletBinding()]
param(
    [string]$Region = "us-east-1",
    [string]$AsgName = "csc3074-meeting-room-asg",
    [string]$TargetGroupArn = "",
    [int]$TimeoutSeconds = 360
)

$ErrorActionPreference = "Stop"

if (-not (Get-Command aws -ErrorAction SilentlyContinue)) {
    throw "AWS CLI ('aws') is not installed or not on PATH."
}

$RepoRoot = Split-Path -Parent $PSScriptRoot
$LogDir = Join-Path $RepoRoot "logs"
New-Item -ItemType Directory -Force -Path $LogDir | Out-Null
$LogFile = Join-Path $LogDir "failover-evidence.log"

function Write-Evidence {
    param([string]$Message)
    $Stamp = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
    $Line = "[$Stamp] $Message"
    Write-Host $Line
    Add-Content -Path $LogFile -Value $Line
}

if ([string]::IsNullOrWhiteSpace($TargetGroupArn)) {
    if (Get-Command terraform -ErrorAction SilentlyContinue) {
        $TfOutput = terraform -chdir="$RepoRoot\infra" output -raw target_group_arn 2>$null
        if ($LASTEXITCODE -eq 0 -and -not [string]::IsNullOrWhiteSpace($TfOutput)) {
            $TargetGroupArn = $TfOutput.Trim()
        }
    }
    if ([string]::IsNullOrWhiteSpace($TargetGroupArn)) {
        $TargetGroupArn = aws autoscaling describe-auto-scaling-groups `
            --region $Region `
            --auto-scaling-group-names $AsgName `
            --query "AutoScalingGroups[0].TargetGroupARNs[0]" `
            --output text
    }
}

Write-Evidence "=== STARTING FAILOVER TEST (Region=$Region, ASG=$AsgName) ==="
Write-Evidence "Target Group ARN: $TargetGroupArn"

# Baseline ASG instances
$AsgJson = aws autoscaling describe-auto-scaling-groups `
    --region $Region `
    --auto-scaling-group-names $AsgName `
    --output json | ConvertFrom-Json

$Instances = $AsgJson.AutoScalingGroups[0].Instances | Where-Object { $_.LifecycleState -eq "InService" }
if (-not $Instances -or $Instances.Count -lt 2) {
    throw "Expected at least 2 InService instances before running failover test."
}

Write-Evidence "Baseline InService instances:"
foreach ($Inst in $Instances) {
    Write-Evidence "  - $($Inst.InstanceId) | AZ=$($Inst.AvailabilityZone) | Health=$($Inst.HealthStatus)"
}

# Baseline ALB Target Health
$BaselineHealth = aws elbv2 describe-target-health `
    --region $Region `
    --target-group-arn $TargetGroupArn `
    --query "TargetHealthDescriptions[*].[Target.Id,TargetHealth.State,TargetHealth.Reason]" `
    --output text
Write-Evidence "Baseline ALB Target Health:`n$BaselineHealth"

# Select one instance to terminate
$VictimId = $Instances[0].InstanceId
$VictimAz = $Instances[0].AvailabilityZone
$SurvivorIds = @($Instances | Where-Object { $_.InstanceId -ne $VictimId } | ForEach-Object { $_.InstanceId })
Write-Evidence "Terminating victim instance: $VictimId (AZ=$VictimAz)"

$TestStartUtc = (Get-Date).ToUniversalTime()
aws ec2 terminate-instances --region $Region --instance-ids $VictimId --output json | Out-Null

# Poll until replacement instance joins and reaches 'healthy' in ALB
$Recovered = $false
$Deadline = (Get-Date).AddSeconds($TimeoutSeconds)

while ((Get-Date) -lt $Deadline) {
    Start-Sleep -Seconds 10

    $ThJson = aws elbv2 describe-target-health `
        --region $Region `
        --target-group-arn $TargetGroupArn `
        --output json | ConvertFrom-Json

    $HealthyTargets = @($ThJson.TargetHealthDescriptions | Where-Object { $_.TargetHealth.State -eq "healthy" })
    $Summary = ($ThJson.TargetHealthDescriptions | ForEach-Object { "$($_.Target.Id):$($_.TargetHealth.State)" }) -join ", "
    Write-Evidence "ALB Targets: $Summary"

    $NewHealthy = $HealthyTargets | Where-Object { $_.Target.Id -ne $VictimId -and ($SurvivorIds -notcontains $_.Target.Id) }
    if ($NewHealthy -and $HealthyTargets.Count -ge 2) {
        $Recovered = $true
        $Elapsed = [math]::Round(((Get-Date).ToUniversalTime() - $TestStartUtc).TotalSeconds, 1)
        Write-Evidence "SUCCESS: Replacement instance $($NewHealthy[0].Target.Id) is HEALTHY in ALB after ${Elapsed}s!"
        break
    }
}

# Record recent ASG scaling activities for the report
$Activities = aws autoscaling describe-scaling-activities `
    --region $Region `
    --auto-scaling-group-name $AsgName `
    --max-items 6 `
    --query "Activities[*].[StartTime,StatusCode,Cause]" `
    --output text
Write-Evidence "Recent ASG Scaling Activities:`n$Activities"

if (-not $Recovered) {
    Write-Evidence "WARNING: Replacement instance did not reach healthy state within ${TimeoutSeconds}s. Check EC2/ALB console."
    exit 1
}

Write-Evidence "Evidence saved to: $LogFile"
