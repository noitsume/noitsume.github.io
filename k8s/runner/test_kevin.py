"""Run from the repository root with python -B k8s/runner/test_kevin.py."""
import unittest
from unittest.mock import Mock, patch
import kevin


class Routing(unittest.TestCase):
    sha = "a" * 40
    mode = "deploy-v2-demo"

    def setUp(self):
        self.run_data = dict(event="workflow_dispatch", head_branch="main",
                             head_repository={"full_name": kevin.REPO}, head_sha=self.sha,
                             path=kevin.WORKFLOW, display_title="Kevin | " + self.mode,
                             status="queued", run_attempt=1)

    @patch("kevin.time.sleep")
    def test_waits_for_dispatch_metadata(self, sleep):
        gh = Mock()
        gh.api.side_effect = [None, {**self.run_data, "display_title": "ci.yml"}, self.run_data]
        kevin.await_metadata(gh, 21, self.sha, self.mode)
        self.assertEqual(sleep.call_count, 2)
        gh.api.side_effect = [{**self.run_data, "head_sha": "0" * 40}]
        with self.assertRaises(RuntimeError):
            kevin.await_metadata(gh, 21, self.sha, self.mode)

    @patch("kevin.time.sleep")
    def test_does_not_start_runner_when_pending(self, sleep):
        gh = Mock()
        job = {"name": "deploy-k8s (Kevin)", "labels": ["kenangin-kevin-21-1"], "status": "queued"}
        gh.api.side_effect = [self.run_data, {"jobs": [{**job, "status": "pending"}]},
                              self.run_data, {"jobs": [job]}]
        self.assertEqual(kevin.wait_for_job(gh, 21, self.sha, self.mode), (1, job))
        sleep.assert_called_once()

    def test_selects_kevin_in_both(self):
        gh = Mock()
        self.run_data["display_title"] = "Both | " + self.mode
        jobs = [{"name": "deploy-k8s (Howard)", "labels": ["kenangin-howard"]},
                {"name": "deploy-k8s (Kevin)", "labels": ["kenangin-kevin-21-1"], "status": "queued"}]
        gh.api.side_effect = [self.run_data, {"jobs": jobs}]
        self.assertEqual(kevin.read_job(gh, 21, self.sha, self.mode), (1, jobs[1]))

    def test_rejects_wrong_run(self):
        for key, value in [("event", "pull_request"), ("head_branch", "other"), ("head_sha", "b"*40),
                           ("head_repository", {"full_name": "example/fork"}), ("path", "other.yml"),
                           ("display_title", "Howard | " + self.mode), ("display_title", "Kevin | rollback"),
                           ("status", "completed"), ("run_attempt", 2)]:
            with self.subTest(key=key), self.assertRaises(RuntimeError):
                kevin.validate_run({**self.run_data, key: value}, self.sha, self.mode, 1)

    def test_rejects_generic_labels_and_other_runs(self):
        for labels in [["self-hosted", "windows"], ["kenangin-howard"], ["kenangin-kevin-22-1"]]:
            gh = Mock()
            job = {"name": "deploy-k8s (Kevin)", "labels": labels, "status": "queued"}
            gh.api.side_effect = [self.run_data, {"jobs": [job]}]
            with self.assertRaises(RuntimeError):
                kevin.read_job(gh, 21, self.sha, self.mode)

    def test_validates_request_before_kubectl(self):
        request = ["21", "1", self.sha, self.mode, ""]
        self.assertEqual(kevin.validate_request(request, 21, 1, self.sha, self.mode), "")
        for i in range(len(request)):
            changed = request.copy()
            changed[i] = "invalid"
            with self.assertRaises(RuntimeError):
                kevin.validate_request(changed, 21, 1, self.sha, self.mode)

    def test_publish_requires_digest(self):
        request = ["21", "1", self.sha, "deploy-latest", ""]
        with self.assertRaises(RuntimeError):
            kevin.validate_request(request, 21, 1, self.sha, "deploy-latest")
        request[-1] = "sha256:" + "3" * 64
        self.assertEqual(kevin.validate_request(request, 21, 1, self.sha, "deploy-latest"), request[-1])


if __name__ == "__main__":
    unittest.main()
