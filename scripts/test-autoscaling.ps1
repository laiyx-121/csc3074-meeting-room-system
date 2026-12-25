<#
.SYNOPSIS
    Generates controlled CPU load via AWS SSM Run Command (stress-ng) on all
    EC2 instances in the ASG and logs CloudWatch CPUUtilization + scaling events.
.EXAMPLE
    .\scripts\test-autoscaling.ps1 -DurationSeconds 360
#>
[CmdletBinding()]
param(
    [string]$Region = "us-east-1",
    [string]$AsgName = "csc3074-meeting-room-asg",
    [string]$AppTagValue = "csc3074-meeting-room",
    [int]$CpuLoadPercent = 85,
    [int]$DurationSeconds = 360,
    [int]$MonitorSeconds = 600
)

$ErrorActionPreference = "Stop"

if (-not (Get-Command aws -ErrorAction SilentlyContinue)) {
    throw "AWS CLI ('aws') is not installed or not on PATH."
}

$RepoRoot = Split-Path -Parent $PSScriptRoot
$LogDir = Join-Path $RepoRoot "logs"
New-Item -ItemType Directory -Force -Path $LogDir | Out-Null
$LogFile = Join-Path $LogDir "autoscaling-evidence.log"

function Write-Evidence {
    param([string]$Message)
    $Stamp = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
    $Line = "[$Stamp] $Message"
    Write-Host $Line
    Add-Content -Path $LogFile -Value $Line
}

Write-Evidence "=== STARTING AUTO-SCALING CPU LOAD TEST (Target=60% avg CPU) ==="
Write-Evidence "Parameters: CpuLoad=${CpuLoadPercent}%, StressDuration=${DurationSeconds}s, MonitorWindow=${MonitorSeconds}s"

$AsgInitJson = aws autoscaling describe-auto-scaling-groups `
    --region $Region `
    --auto-scaling-group-names $AsgName `
    --output json | ConvertFrom-Json

$ActiveInstanceIds = @($AsgInitJson.AutoScalingGroups[0].Instances | Where-Object { $_.LifecycleState -eq "InService" } | ForEach-Object { $_.InstanceId })
if ($ActiveInstanceIds.Count -eq 0) {
    throw "No InService instances found in ASG '$AsgName'."
}

Write-Evidence "Target InService instances: $($ActiveInstanceIds -join ', ')"
Write-Evidence "Waiting for all InService instances to report Online in SSM..."

$SsmReady = $false
$SsmDeadline = (Get-Date).AddSeconds(120)
while ((Get-Date) -lt $SsmDeadline) {
    $SsmJson = aws ssm describe-instance-information `
        --region $Region `
        --output json | ConvertFrom-Json

    $OnlineIds = @($SsmJson.InstanceInformationList | Where-Object { $_.PingStatus -eq "Online" } | ForEach-Object { $_.InstanceId })
    $MissingIds = @($ActiveInstanceIds | Where-Object { $OnlineIds -notcontains $_ })

    if ($MissingIds.Count -eq 0) {
        $SsmReady = $true
        Write-Evidence "All InService instances are Online in SSM."
        break
    }

    Write-Evidence "Still waiting for SSM Online on: $($MissingIds -join ', ')"
    Start-Sleep -Seconds 10
}

if (-not $SsmReady) {
    throw "Timed out waiting for all InService instances to register Online with SSM."
}

$StressCmd = "nohup stress-ng --cpu 2 --cpu-load $CpuLoadPercent --timeout ${DurationSeconds}s >/var/log/stress-ng.log 2>&1 &"
$ParamJson = (@{ commands = @($StressCmd) } | ConvertTo-Json -Compress)
$ParamFile = Join-Path $LogDir "ssm-stress-params.json"
[System.IO.File]::WriteAllText($ParamFile, $ParamJson, (New-Object System.Text.UTF8Encoding($false)))
$ParamUri = "file://$($ParamFile -replace '\\', '/')"

$CommandId = aws ssm send-command `
    --region $Region `
    --document-name "AWS-RunShellScript" `
    --comment "CSC3074 Auto-Scaling CPU load test" `
    --instance-ids $ActiveInstanceIds `
    --parameters $ParamUri `
    --query "Command.CommandId" `
    --output text

if ($LASTEXITCODE -ne 0 -or [string]::IsNullOrWhiteSpace($CommandId)) {
    throw "Failed to dispatch stress-ng via aws ssm send-command (CommandId was empty)."
}

Write-Evidence "Dispatched stress-ng via SSM Command ID: $CommandId"

Start-Sleep -Seconds 5
$InvStatuses = aws ssm list-command-invocations `
    --region $Region `
    --command-id $CommandId `
    --query "CommandInvocations[*].[InstanceId,Status]" `
    --output text
Write-Evidence "SSM Command Invocation Status:`n$InvStatuses"

$Deadline = (Get-Date).AddSeconds($MonitorSeconds)
$ScaledOut = $false

while ((Get-Date) -lt $Deadline) {
    $EndUtc = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
    $StartUtc = (Get-Date).ToUniversalTime().AddMinutes(-10).ToString("yyyy-MM-ddTHH:mm:ssZ")

    $AsgJson = aws autoscaling describe-auto-scaling-groups `
        --region $Region `
        --auto-scaling-group-names $AsgName `
        --output json | ConvertFrom-Json

    $Desired = $AsgJson.AutoScalingGroups[0].DesiredCapacity
    $InService = @($AsgJson.AutoScalingGroups[0].Instances | Where-Object { $_.LifecycleState -eq "InService" }).Count
    $Total = @($AsgJson.AutoScalingGroups[0].Instances).Count

    $CwCpu = aws cloudwatch get-metric-statistics `
        --region $Region `
        --namespace "AWS/EC2" `
        --metric-name "CPUUtilization" `
        --dimensions "Name=AutoScalingGroupName,Value=$AsgName" `
        --start-time $StartUtc `
        --end-time $EndUtc `
        --period 60 `
        --statistics Average `
        --query "sort_by(Datapoints, &Timestamp)[-1].Average" `
        --output text

    $CpuText = if ($CwCpu -and $CwCpu -ne "None") { "$([math]::Round([double]$CwCpu, 2))%" } else { "pending" }
    Write-Evidence "AvgCPU=$CpuText | Desired=$Desired | InService=$InService | Total=$Total"

    if ($Desired -ge 3 -or $Total -ge 3) {
        $ScaledOut = $true
    }

    Start-Sleep -Seconds 20
}

$Activities = aws autoscaling describe-scaling-activities `
    --region $Region `
    --auto-scaling-group-name $AsgName `
    --max-items 10 `
    --query "Activities[*].[StartTime,StatusCode,Cause]" `
    --output text
Write-Evidence "Recent ASG Scaling Activities:`n$Activities"

if ($ScaledOut) {
    Write-Evidence "SUCCESS: Auto Scaling Group scaled out to >= 3 instances during load test!"
} else {
    Write-Evidence "INFO: ASG did not reach 3 instances within ${MonitorSeconds}s. Note: basic monitoring uses 5-min intervals; re-run or temporarily enable detailed monitoring."
}

Write-Evidence "Evidence saved to: $LogFile"
