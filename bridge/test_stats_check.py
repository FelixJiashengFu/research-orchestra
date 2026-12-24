"""Sentences that authors write, checked against one recomputed round."""

from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parent))
import stats_check as sc

# Six simulated timings from worker/examples. One adverse case decides the test.
R1 = {
    "round": 1, "pairs": 6, "improvement": 3000, "df": 5, "t": 2.371708245, "p": 0.06383291034,
    "holmP": 0.06383291034, "ciLow": -251.5574166, "ciHigh": 6251.557417, "dz": 0.9682458366,
    "verdict": "uncertain", "reason": None,
    "wilcoxon": {"pairs": 6, "statistic": 19, "p": 0.09375, "exact": True}, "sign": {"pairs": 6, "p": 0.21875},
    "influence": {"caseId": "demo-3", "improvement": 4000, "p": 0.01348, "holmP": 0.01348, "ciLow": 1366.0, "ciHigh": 6634.0, "flips": 1},
}
R2 = dict(R1, round=2, improvement=5000, t=6.1, p=0.0017, holmP=0.0034, ciLow=2892.9, ciHigh=7107.1, dz=2.49,
          verdict="better", influence=None)
ROUNDS = {"R1": R1, "R2": R2}


def check(line, rounds=ROUNDS):
    return sc.check_line(line, rounds, "ms")


class StatisticsTests(unittest.TestCase):
    def test_correct_sentences_in_both_languages(self):
        for line in [
            "[R1] 平均改善 3000 ms，95% CI -251.6 至 6252 ms，t(5) = 2.372，p = 0.0638，dz = 0.968。",
            "[R1] Mean improvement 3000 ms, 95% CI -251.6 to 6252 ms, t(5) = 2.372, p = 0.0638, dz = 0.968.",
            "Times fell by 3,000 ms on average (t(5) = 2.37, p = .064, 95% CI [−252, 6252], d_z = 0.97) [R1].",
            "平均改善为 3,000 ms（95% 置信区间：−252～6,252 ms，P=0.06）[R1]。",
            "The candidate was 3000 ms faster, 95% CI [-6252, 252], t(5) = -2.37, p > .05 [R1].",
            "[R1] Wilcoxon 符号秩检验 p = 0.094，符号检验 p = 0.22。",
            "[R1] 去掉 demo-3 后 p = 0.013，95% CI 1366 至 6634 ms。",
            "[R1] 差异未达到统计显著水平（p = 0.064）。[R2] 的改善具有统计显著性，Holm 校正 p = 0.003。",
            "The first method was not statistically significant [R1], and the second was significant [R2].",
            "[R1] p = 6.4e-2, or p = 6.4 × 10^-2.",
            "Compare p = 0.064 and p = 0.0017 for [R1] and [R2].",
            "[R1] 共 6 对样本，按 t(5) = 2.4 查表。",
        ]:
            with self.subTest(line=line):
                self.assertEqual(check(line), [])

    def test_wrong_numbers_are_replaced_at_the_authors_precision(self):
        for line, fixed in [
            ("[R1] p = 0.04。", "[R1] p = 0.064。"),
            ("[R1] t(5) = 3.37, p < .05", "[R1] t(5) = 2.37, p = .064"),
            ("[R1] 平均改善 300 ms，95% CI 252 至 6252 ms", "[R1] 平均改善 3000 ms，95% CI -252 至 6252 ms"),
            ("(t(6) = 2.37, d_z = 0.79) [R1]", "(t(5) = 2.37, d_z = 0.97) [R1]"),
            ("95% CI [252, 6252] ms [R1]", "95% CI [-252, 6252] ms [R1]"),
            ("[R2] Holm-adjusted p = 0.0017", "[R2] Holm-adjusted p = 0.0034"),
            ("[R1] Wilcoxon p = 0.03", "[R1] Wilcoxon p = 0.094"),
        ]:
            with self.subTest(line=line):
                issue, = check(line)
                self.assertEqual((issue["code"], issue["severity"]), ("metric-statistic", "error"))
                self.assertEqual(issue["replacement"], fixed)
                self.assertEqual(check(fixed), [])

    def test_significance_needs_support(self):
        for line in ["[R1] 协作显著缩短了耗时。", "Collaboration significantly reduced task time [R1]."]:
            issue, = check(line)
            self.assertEqual((issue["code"], issue["severity"]), ("metric-significance", "warning"))
            self.assertIn("0.064", issue["messageEn"])
        for line in ["[R2] 显著缩短了耗时。", "协作显著缩短了耗时。", "[R1] 是否显著仍待验证。",
                     "It is unclear whether the change is significant [R1].", "[R1] 保留三位 significant digits。"]:
            with self.subTest(line=line):
                self.assertEqual(check(line), [])
        single = dict(R1, p=None, holmP=None, t=None, df=None, dz=None, ciLow=None, ciHigh=None,
                      verdict="unavailable", influence=None)
        issue, = check("[R1] 显著改善，p = 0.01。", {"R1": single})
        self.assertIn("数据不足", issue["message"])

    def test_other_methods_are_flagged_for_manual_review(self):
        for line in ["[R1] 单侧检验 p = 0.032。", "[R1] 90% CI 545 至 5455 ms。", "A permutation test gave p = 0.09 [R1]."]:
            issue, = check(line)
            self.assertEqual((issue["code"], issue["severity"]), ("metric-unverified", "warning"))

    def test_published_statistics_are_checked_for_consistency(self):
        for line in ["t(28) = 2.20, p = .036", "F(2, 57) = 4.10, p = .022", "χ²(1, N = 90) = 5.20, p = .023",
                     "r(28) = .43, p = .018", "t(28) = 1.70, p = .05, one-tailed", "t(28) = 2.2, p < .05",
                     "Then t(28) = 2.20 was reported."]:
            with self.subTest(line=line):
                self.assertEqual(check(line), [])
        issue, = check("Smith et al. reported t(28) = 1.20, p = .03.")
        self.assertEqual((issue["code"], issue["severity"]), ("metric-consistency", "warning"))
        self.assertIn("0.24", issue["messageEn"])
        self.assertIn("0.05 decision", issue["messageEn"])
        issue, = check("F(2, 57) = 4.10，p = .002")
        self.assertNotIn("0.05 decision", issue["messageEn"])

    def test_distributions(self):
        # SciPy 1.18: 2*t.sf(2.2, 28), f.sf(4.1, 2, 57), chi2.sf(5.2, 1), 2*t.sf(r*sqrt(df/(1-r^2)), df)
        for actual, expected in [
            (sc.p_value("t", 2.2, 28), T_REF), (sc.p_value("F", 4.1, 2, 57), F_REF),
            (sc.p_value("χ²", 5.2, 1), CHI_REF), (sc.p_value("r", 0.43, 28), R_REF),
        ]:
            self.assertAlmostEqual(actual, expected, places=12)
        self.assertIsNone(sc.p_value("r", 1.2, 10))
        self.assertIsNone(sc.p_value("F", 1.2, 10))

    def test_long_or_hostile_lines_stay_fast(self):
        for text in ["[R1] " + "95% CI (" * 1500, "[R1] " + "t(" * 5000, "p" * 20_000, "[R1] " + "1," * 9000,
                     "[R1] " + "平均改善 " * 3000, "χ²(" * 5000, "[R1] 95% CI 1 " + "a " * 9000]:
            check(text)


T_REF, F_REF, CHI_REF, R_REF = (0.03622548477883782, 0.021695861925566325, 0.02258688816417965, 0.017707168552697886)

if __name__ == "__main__":
    unittest.main()
