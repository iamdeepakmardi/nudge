import unittest
import main as ai_main


class AIServiceTests(unittest.TestCase):
    def test_compute_participants(self):
        segments = [
            {"speaker": "Alice", "startTimeMs": 0, "endTimeMs": 3000},
            {"speaker": "Bob", "startTimeMs": 3000, "endTimeMs": 4000},
        ]
        participants = ai_main.compute_participants(segments)
        self.assertEqual(participants[0]["name"], "Alice")
        self.assertEqual(participants[0]["talkPct"], 75)
        self.assertEqual(participants[1]["name"], "Bob")
        self.assertEqual(participants[1]["talkPct"], 25)

    def test_fallback_analyze(self):
        transcript = "Alice: Welcome everyone.\nBob: I will ship the SSO fix by Friday."
        result = ai_main.fallback_analyze(transcript)
        self.assertGreaterEqual(len(result.summary), 1)
        self.assertGreaterEqual(len(result.action_items), 1)
        self.assertEqual(result.action_items[0].owner, "Bob")


if __name__ == "__main__":
    unittest.main()
