"""AI-suggested test for review. Synthetic states based on scale #32–36, no live calls."""
import unittest
import test_observe


class ReadinessReview(unittest.TestCase):
    def test_registered_third_target_is_not_yet_ready(self):
        lab = test_observe.ObserverTests()
        lab.setUp()
        lab.group["DesiredCapacity"] = 3
        lab.add("third", "b")
        for state, reason in (("initial", "Elb.RegistrationInProgress"),
                              ("unhealthy", "Target.FailedHealthChecks")):
            with self.subTest(state=state):
                lab.rows[-1]["TargetHealth"] = {"State": state, "Reason": reason}
                row = lab.snapshot()
                self.assertEqual((row["desired"], row["asg_members"], row["registered"]), (3, 3, 3))
                self.assertEqual((len(row["by_zone"]), row["eligible"]), (2, 2))
                self.assertEqual(row["excluded"], {reason: 1})
                self.assertFalse(row["two_zone_capacity"])
        lab.rows[-1]["TargetHealth"] = {"State": "healthy"}
        row = lab.snapshot()
        self.assertEqual(row["eligible"], 3)
        self.assertTrue(row["two_zone_capacity"])
