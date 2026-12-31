# Roomly capacity checks

This read-only observer compares membership of the team Auto Scaling group with the load balancer's target health in us-east-1. Each row is a sample taken over two API calls. Its timestamps bound the observation. A later sample cannot establish when a change took effect.

## How to read a sample

An eligible target belongs to a healthy, in-service instance in this group. It must also pass the target group's check on port 8443. The combined flag requires at least two eligible zones and equality of desired capacity, member count, registrations and eligible count. Check `by_zone` and `excluded` before interpreting a false flag.

| Team exercise on 31 Dec | Desired | Members | Registered | Eligible | Eligible zones | Interpretation |
|---|---:|---:|---:|---:|---:|---|
| Replacement, sample 18 | 2 | 3 | 2 | 1 | 1 | Capacity below target during replacement |
| Scale-out, samples 32 to 35 | 3 | 3 | 3 | 2 | 2 | Both zones present, third target pending |
| Scale-out, sample 36 | 3 | 3 | 3 | 3 | 2 | First observation at the new target |

A successful HTTP request can come from a surviving server. Check the booking and issue a new request for the room photo separately. Review ASG activity before inferring why the group changed. Compare `added_vs_first` and `absent_vs_first` only when an initial healthy baseline exists. These are changes in the eligible set.

## Run the offline tests

From the repository root with Python 3.9 or later, run

    (cd ops && python3 -B -m unittest -v test_observe test_readiness_review)

The original 11 tests include a transition from two instances to three healthy instances. The additional test fixes the group, registration and desired counts at three and varies only the third target's health. It checks registering, unhealthy and healthy states. It uses synthetic identities and makes no cloud calls. An isolated comparison showed that omitting the eligible count check escaped the original suite and failed the two negative subcases in the additional test.

## Scope and attribution

Part C coordinated the order of the exercises and reviewed the observer. The infrastructure lead collected cloud samples and the application lead verified the data. OpenAI Codex assisted with code, tests, execution, analysis and documentation, including the additional regression test. This change includes no raw team logs, credentials, deployment changes or private student information.
