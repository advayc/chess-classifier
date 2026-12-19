"""Check the paired estimands, including perfect reads without a finite ratio."""
from pathlib import Path
import tempfile
import unittest

import numpy as np

from intervals import bootstrap, pairs, statistics


class PairedTests(unittest.TestCase):
    def test_adopts_the_median_of_paired_times_and_keeps_misses(self):
        # Each row records the failure indicators for the two scans, their
        # speed ratio and the failure indicators for the two known crops.
        data = np.array([[
            [1, 0, 1, 1, 0], [1, 0, 2, 1, 1], [1, 0, 6, 0, 1], [0, 1, 95, 0, 0],
        ]], dtype=np.float64)
        np.testing.assert_equal(statistics(data), [[3, 4, 1]])

    def test_group_sizes_stay_fixed_even_when_one_group_never_fails(self):
        first = np.tile([1, 0, 5, 1, 1], (12, 1))
        second = np.tile([0, 1, 1, 1, 1], (6, 1))
        report = bootstrap([first, second], draws=125)
        for key, value in [("errorReductionFactor", 2), ("medianSpeedup", 5), ("knownCropErrorReductionFactor", 1)]:
            self.assertEqual(report[key], {"point": value, "lower95": value, "upper95": value})

    def test_zero_failures_do_not_turn_into_a_finite_multiplier(self):
        group = np.tile([1, 0, 3, 0, 0], (4, 1))
        report = bootstrap([group], draws=16)
        for key in ["errorReductionFactor", "knownCropErrorReductionFactor"]:
            self.assertEqual(report[key], dict.fromkeys(["point", "lower95", "upper95"]))

    def test_exact_half_steps_round_like_the_paired_javascript_summary(self):
        group = np.tile([1, 1, 33 / 32, 1, 1], (33, 1))
        group[0, 1] = group[0, 4] = 0
        report = bootstrap([group], draws=16)
        for key in ["errorReductionFactor", "knownCropErrorReductionFactor", "medianSpeedup"]:
            self.assertEqual(report[key]["point"], 1.0313)

    def test_modified_archive_is_rejected_before_resampling(self):
        with tempfile.TemporaryDirectory() as path:
            directory = Path(path)
            (directory / "summary.json").write_text('{"rowsSha256":"other"}')
            (directory / "rows.jsonl.gz").write_bytes(b"changed")
            with self.assertRaisesRegex(ValueError, "hash"):
                pairs(directory)


if __name__ == "__main__":
    unittest.main()
