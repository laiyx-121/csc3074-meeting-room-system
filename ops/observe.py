"""Read only the team's ASG and target health. No Terraform state or secrets required."""

import argparse
from collections import Counter
from datetime import datetime, timezone
import json
import re
import subprocess
import sys
import time

GROUP = "csc3074-meeting-room-asg"
REGION = "us-east-1"
REASONS = {
    "Elb.RegistrationInProgress",
    "Elb.InitialHealthChecking",
    "Elb.InternalError",
    "Target.ResponseCodeMismatch",
    "Target.Timeout",
    "Target.FailedHealthChecks",
    "Target.NotRegistered",
    "Target.NotInUse",
    "Target.InvalidState",
    "Target.IpUnusable",
    "Target.DeregistrationInProgress",
    "Target.HealthCheckDisabled",
}


def utc():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def read(service, action, option, value):
    result = subprocess.run(
        [
            "aws",
            service,
            action,
            option,
            value,
            "--region",
            REGION,
            "--output",
            "json",
            "--no-cli-pager",
        ],
        capture_output=True,
        timeout=30,
        check=True,
    )
    return json.loads(result.stdout)


def require(ok):
    if not ok:
        raise ValueError("Unexpected team resources or response")


def snapshot(query=read):
    start = utc()
    groups = query(
        "autoscaling",
        "describe-auto-scaling-groups",
        "--auto-scaling-group-names",
        GROUP,
    )["AutoScalingGroups"]
    require(len(groups) == 1)
    group = groups[0]
    require(group["AutoScalingGroupName"] == GROUP)
    (arn,) = group["TargetGroupARNs"]
    require(
        re.fullmatch(
            r"arn:aws:elasticloadbalancing:us-east-1:[0-9]{12}:targetgroup/csc3074-meeting-room-tg/[0-9a-f]{16}",
            arn,
        )
    )
    desired = group["DesiredCapacity"]
    require(type(desired) is int and desired >= 0)
    members = {}
    for member in group["Instances"]:
        key, zone = member["InstanceId"], member["AvailabilityZone"]
        require(key not in members and re.fullmatch(r"us-east-1[a-z]", zone))
        members[key] = (
            zone,
            member["LifecycleState"] == "InService"
            and member["HealthStatus"] == "Healthy",
        )
    rows = query("elbv2", "describe-target-health", "--target-group-arn", arn)[
        "TargetHealthDescriptions"
    ]
    accepted, reasons, seen = {}, Counter(), set()
    for row in rows:
        key = row["Target"]["Id"]
        require(key not in seen)
        seen.add(key)
        state = row["TargetHealth"]
        if state["State"] != "healthy":
            reason = state.get("Reason")
            reasons[reason if reason in REASONS else "other-unhealthy-state"] += 1
        elif row["Target"]["Port"] != 8443:
            reasons["unexpected-port"] += 1
        elif key not in members or not members[key][1]:
            reasons["outside-healthy-asg"] += 1
        else:
            accepted[key] = members[key][0]
    by_zone = dict(sorted(Counter(accepted.values()).items()))
    capacity = (
        desired >= 2
        and len(by_zone) >= 2
        and len(accepted) == desired == len(rows) == len(members)
    )
    public = dict(
        start_utc=start,
        end_utc=utc(),
        region=REGION,
        desired=desired,
        asg_members=len(members),
        registered=len(rows),
        eligible=len(accepted),
        by_zone=by_zone,
        excluded=dict(reasons),
        two_zone_capacity=capacity,
    )
    return (group["AutoScalingGroupARN"], arn), set(accepted), public


def observe(count, interval, query=read, emit=print, wait=time.sleep):
    baseline = None
    identity = None
    errors = 0
    ready = False
    for n in range(1, count + 1):
        if n > 1:
            wait(interval)
        try:
            stack, members, row = snapshot(query)
            if identity is None:
                identity = stack
            if identity != stack:
                emit(dict(sample=n, utc=utc(), error="stack-changed-start-new-record"))
                return 2
            ready = row["two_zone_capacity"]
            if n == 1 and ready:
                baseline = members
            if baseline is not None:
                row.update(
                    added_vs_first=len(members - baseline),
                    absent_vs_first=len(baseline - members),
                )
            emit(dict(sample=n, **row))
        except (OSError, ValueError, KeyError, TypeError, subprocess.SubprocessError):
            errors += 1
            emit(
                dict(
                    sample=n,
                    utc=utc(),
                    error="incomplete-check-lab-cli-permissions-or-stack",
                )
            )
    return 2 if errors else int(not ready)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--samples",
        type=int,
        default=1,
        help="1 to 60. The default is a single snapshot.",
    )
    parser.add_argument(
        "--interval", type=int, default=15, help="Seconds between samples, 10 to 60."
    )
    args = parser.parse_args()
    if not 1 <= args.samples <= 60 or not 10 <= args.interval <= 60:
        parser.error("Use 1 to 60 samples and a 10 to 60 second interval.")
    try:
        sys.exit(
            observe(
                args.samples,
                args.interval,
                emit=lambda row: print(json.dumps(row, sort_keys=True), flush=True),
            )
        )
    except KeyboardInterrupt:
        sys.exit(130)
