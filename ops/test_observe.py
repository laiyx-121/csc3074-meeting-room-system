"""No network or installed AWS CLI needed. All identities and snapshots are fixtures."""

import copy
import json
from pathlib import Path
import subprocess
import unittest
from unittest.mock import patch

import observe


class ObserverTests(unittest.TestCase):
    def setUp(self):
        self.target = "arn:aws:elasticloadbalancing:us-east-1:111111111111:targetgroup/csc3074-meeting-room-tg/1234567890abcdef"
        self.group = dict(
            AutoScalingGroupName=observe.GROUP,
            AutoScalingGroupARN="internal-fixture",
            TargetGroupARNs=[self.target],
            DesiredCapacity=2,
            Instances=[],
        )
        self.rows = []
        self.add("one", "a")
        self.add("two", "b")
        self.events = []
        self.calls = []

    def add(self, name, zone):
        self.group["Instances"].append(
            dict(
                InstanceId="private-" + name,
                AvailabilityZone="us-east-1" + zone,
                LifecycleState="InService",
                HealthStatus="Healthy",
            )
        )
        self.rows.append(
            dict(
                Target=dict(Id="private-" + name, Port=8443),
                TargetHealth=dict(State="healthy"),
            )
        )

    def query(self, *cmd):
        self.calls.append(cmd)
        if cmd == (
            "autoscaling",
            "describe-auto-scaling-groups",
            "--auto-scaling-group-names",
            observe.GROUP,
        ):
            return {"AutoScalingGroups": [copy.deepcopy(self.group)]}
        self.assertEqual(
            cmd, ("elbv2", "describe-target-health", "--target-group-arn", self.target)
        )
        return {"TargetHealthDescriptions": copy.deepcopy(self.rows)}

    def snapshot(self):
        return observe.snapshot(self.query)[2]

    def test_team_contract(self):
        base = Path(__file__).resolve().parents[1] / "infra"
        self.assertIn('"csc3074-meeting-room"', (base / "variables.tf").read_text())
        self.assertIn('"$' + '{var.project_name}-tg"', (base / "alb.tf").read_text())
        self.assertIn(
            '"$' + '{var.project_name}-asg"', (base / "compute_asg.tf").read_text()
        )

    def test_read_only_and_redacted(self):
        with patch("observe.subprocess.run") as run:
            run.side_effect = lambda args, **kw: subprocess.CompletedProcess(
                args, 0, json.dumps(self.query(*args[1:5]))
            )
            self.assertEqual(observe.observe(1, 15, emit=self.events.append), 0)
            self.assertEqual(run.call_count, 2)
            for call in run.call_args_list:
                self.assertEqual(
                    call.args[0][5:],
                    ["--region", "us-east-1", "--output", "json", "--no-cli-pager"],
                )
        out = json.dumps(self.events)
        for name in [
            "111111111111",
            "arn:",
            "private-",
            "internal-fixture",
            observe.GROUP,
        ]:
            self.assertNotIn(name, out)
        self.assertEqual(self.events[0]["by_zone"], {"us-east-1a": 1, "us-east-1b": 1})

    def test_same_zone_is_insufficient(self):
        self.group["Instances"][1]["AvailabilityZone"] = "us-east-1a"
        self.assertFalse(self.snapshot()["two_zone_capacity"])

    def test_stopped_lab(self):
        self.group.update(DesiredCapacity=0, Instances=[])
        self.rows.clear()
        self.assertEqual(observe.observe(1, 15, self.query, self.events.append), 1)
        self.assertNotIn("added_vs_first", self.events[0])

    def test_mismatch(self):
        self.rows[0]["Target"]["Port"] = 80
        self.group["Instances"][1]["LifecycleState"] = "Pending"
        row = self.snapshot()
        self.assertEqual(row["eligible"], 0)
        self.assertEqual(
            row["excluded"], {"unexpected-port": 1, "outside-healthy-asg": 1}
        )

    def test_malformed_and_unexpected(self):
        self.rows.append(self.rows[0])
        with self.assertRaises(ValueError):
            self.snapshot()
        self.group["TargetGroupARNs"] = ["--wrong"]
        with self.assertRaises(ValueError):
            self.snapshot()
        self.assertEqual(len(self.calls), 3)

    def test_replacement_sequence(self):
        def transition(seconds):
            self.assertEqual(seconds, 15)
            if len(self.events) == 1:
                self.rows[0]["TargetHealth"] = dict(
                    State="draining", Reason="Target.DeregistrationInProgress"
                )
            else:
                self.rows.pop(0)
                self.group["Instances"].pop(0)
                self.add("three", "a")

        self.assertEqual(
            observe.observe(3, 15, self.query, self.events.append, transition), 0
        )
        self.assertEqual([x["eligible"] for x in self.events], [2, 1, 2])
        self.assertEqual(
            self.events[1]["excluded"], {"Target.DeregistrationInProgress": 1}
        )
        self.assertEqual(self.events[2]["added_vs_first"], 1)
        self.assertEqual(self.events[2]["absent_vs_first"], 1)

    def test_scale_out_requires_all_three(self):
        self.group["DesiredCapacity"] = 3
        self.assertFalse(self.snapshot()["two_zone_capacity"])
        self.add("third", "b")
        self.assertTrue(self.snapshot()["two_zone_capacity"])

    def test_no_raw_error_or_reason(self):
        self.rows[0]["TargetHealth"] = dict(
            State="unhealthy", Reason="sensitive", Description="sensitive"
        )
        self.assertNotIn("sensitive", json.dumps(self.snapshot()))

        def broken(*cmd):
            raise subprocess.CalledProcessError(1, cmd, stderr="sensitive")

        self.assertEqual(observe.observe(1, 15, broken, self.events.append), 2)
        self.assertNotIn("sensitive", json.dumps(self.events))

    def test_missing_first_sample_is_not_a_baseline(self):
        def fail_once(*cmd):
            if not self.events:
                raise TimeoutError()
            return self.query(*cmd)

        self.assertEqual(
            observe.observe(2, 15, fail_once, self.events.append, lambda _: None), 2
        )
        self.assertNotIn("added_vs_first", self.events[-1])

    def test_changed_stack(self):
        self.assertEqual(
            observe.observe(
                2,
                15,
                self.query,
                self.events.append,
                lambda _: self.group.update(AutoScalingGroupARN="recreated"),
            ),
            2,
        )
        self.assertIn("stack-changed", self.events[-1]["error"])
