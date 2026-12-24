"""Recompute the statistics written in ordinary manuscript sentences.

A sentence that carries a round marker is compared with the inference already
derived from the raw observations. Sentences without one, usually quoted from
the literature, can only be checked for internal consistency. Reported numbers
are compared at the precision the author chose, never at machine precision.
"""

from __future__ import annotations

from dataclasses import dataclass
import math
import re

NUMBER = r"[+\-−–]?(?:\d+(?:\.\d+)?|\.\d+)(?:\s*[×x*]\s*10\s*\^?\s*[{(]?[+\-−–]?\d+[})]?|[eE][+\-−–]?\d+)?"
GROUPED = r"[+\-−–]?\d{1,3}(?:,\d{3})+(?:\.\d+)?(?![\d,])"
VALUE = rf"(?:{GROUPED}|{NUMBER})"
UNIT = r"(?:\s*[^\d\s,，;；。\[\](（)）~～]{1,16}(?:\s[^\d\s,，;；。\[\](（)）~～]{1,16})?)?"

MARKER = re.compile(r"\[(R\d+)\]")
SENTENCE = re.compile(r"(?<=[。！？；;])|(?<=[.!?])\s+")
INTERVAL = re.compile(
    rf"(?P<level>\d+(?:\.\d+)?)\s*%\s*(?:CI|confidence intervals?|的?置信区间)\s*(?:为|是|of|was|is|[:：=])?\s*"
    rf"(?:[\[(（]\s*(?P<a>{NUMBER}){UNIT}\s*[,，;；]\s*(?P<b>{NUMBER}){UNIT}\s*[\])）]"
    rf"|[\[(（]?\s*(?P<c>{VALUE}){UNIT}\s*(?:,|，|;|；|to|至|到|~|～|—|–)\s*(?P<d>{VALUE}))", re.I)
STUDENT = re.compile(rf"(?<![A-Za-z])t\s*[(（]\s*(?P<df>\d+(?:\.\d+)?)\s*[)）]\s*=\s*(?P<value>{VALUE})")
EFFECT = re.compile(rf"(?:Cohen(?:'s|’s)?\s*)?(?<![A-Za-z])d_?\{{?z\}}?\s*(?:=|为|是|of)\s*(?P<value>{VALUE})")
PROBABILITY = re.compile(
    rf"(?<![A-Za-z])[pP](?:\s*值|[\s-]values?|_\{{?[A-Za-z]+\}}?|\s*[(（](?:Holm|adjusted)[)）])?\s*"
    rf"(?P<sign>=|<=|>=|<|>|≤|≥|＝|＜|＞|为|是)\s*(?P<value>{VALUE})")
GAIN = re.compile(
    rf"(?:平均改善值?|改善值|mean (?:improvement|gain)(?:\s+(?:of|was|is))?)\s*(?:为|是|达|[:：=])?\s*"
    rf"(?P<value>{VALUE})\s*(?P<unit>[^\d\s,，;；。()（）\[\]]{{0,48}})", re.I)
OTHER_TEST = re.compile(
    r"单侧|单尾|one[- ](?:sided|tailed)|permutation|bootstrap|置换|自助法|bonferroni|McNemar|t[- ]?test for independent"
    r"|独立样本|亚组|subgroup|Bayes|贝叶斯", re.I)
SUBSET = re.compile(r"去掉|去除|剔除|排除|删去|逐一|除外|exclud|without|remov|leave[- ]one[- ]out|omit", re.I)
SIGNIFICANT = re.compile(r"显著|(?<![a-z-])significant(?:ly)?", re.I)
# "显著性" names the concept. A negated claim is the correct reading of a wide interval.
HEDGED = re.compile(
    r"(?:不|未|无|没有|没能|并非|尚未|难以|缺乏|是否)[^，。；,;]{0,10}显著|显著(?:性|水平)|(?:non|in)-?significant"
    r"|(?:not|no|nor|never|without|n't|whether|if)\b[^,.;]{0,40}significant|significant (?:digit|figure)", re.I)
PAIR = re.compile(
    rf"(?:(?<![A-Za-z])(?P<name>[tFr])\s*[(（]\s*(?P<d1>\d+(?:\.\d+)?)(?:\s*[,，]\s*(?P<d2>\d+(?:\.\d+)?))?\s*[)）]"
    rf"|(?P<chi>χ\s*[²2]|χ\^\{{?2\}}?|chi-?square[d]?)\s*[(（]\s*(?P<d3>\d+)(?:\s*[,，]\s*[Nn]\s*=\s*\d+)?\s*[)）])"
    rf"\s*=\s*(?P<value>{VALUE})(?P<gap>[^。；;]{{0,48}}?)(?<![A-Za-z])[pP]\s*(?P<sign>=|<|>|≤|≥)\s*(?P<p>{VALUE})")


@dataclass(frozen=True)
class Reported:
    """A written number and half a unit in its last stated digit."""
    text: str
    value: float
    half: float
    places: int

    def matches(self, actual: float) -> bool:
        return abs(self.value - actual) <= self.half * (1 + 1e-9) + 1e-12 * abs(actual)


def reported(text: str) -> Reported:
    clean = re.sub(r"[−–]", "-", text).replace(",", "").replace(" ", "")
    clean = re.sub(r"[×x*]10\^?[{(]?([+-]?\d+)[})]?", r"e\1", clean)
    mantissa, _, exponent = clean.lower().partition("e")
    places = len(mantissa.partition(".")[2]) - int(exponent or 0)
    return Reported(text, float(clean), 0.5 * 10.0 ** -places, places)


def written(actual: float, like: Reported) -> str:
    """Render the recomputed value with the author's precision."""
    places = min(max(like.places, 0), 12)
    text = f"{actual:.{places}f}"
    # Keep at least two significant digits when the original digits say nothing.
    if float(text) == 0 and actual != 0:
        text = f"{actual:.2g}"
    if like.text.lstrip("+-−–").startswith(".") and text.lstrip("-").startswith("0."):
        text = text.replace("0.", ".", 1)
    return text.replace("-", "−") if re.search("[−–]", like.text) else text


def probability(actual: float, like: Reported) -> str:
    if actual < 0.001:
        return "< .001" if like.text.startswith(".") else "< 0.001"
    digits = max(like.places, 3)
    text = f"{actual:.{digits}f}"
    return "= " + (text[1:] if like.text.startswith(".") else text)


# Continued fractions from Numerical Recipes, section 6.4 and 6.2.
def _beta_inc(a: float, b: float, x: float) -> float:
    if x <= 0 or x >= 1:
        return float(x >= 1)
    front = math.exp(math.lgamma(a + b) - math.lgamma(a) - math.lgamma(b) + a * math.log(x) + b * math.log1p(-x))
    if x >= (a + 1) / (a + b + 2):
        return 1 - _beta_inc_direct(b, a, 1 - x, front)
    return _beta_inc_direct(a, b, x, front)


def _beta_inc_direct(a: float, b: float, x: float, front: float) -> float:
    tiny = 1e-300
    c, d = 1.0, 1 / ((1 - (a + b) * x / (a + 1)) or tiny)
    h = d
    for m in range(1, 5000):
        for step in (m * (b - m) * x / ((a + 2 * m - 1) * (a + 2 * m)),
                     -(a + m) * (a + b + m) * x / ((a + 2 * m) * (a + 2 * m + 1))):
            d = 1 / ((1 + step * d) or tiny)
            c = (1 + step / c) or tiny
            h *= c * d
        if abs(c * d - 1) < 1e-14:
            break
    return front * h / a


def _gamma_upper(a: float, x: float) -> float:
    if x <= 0:
        return 1.0
    front = math.exp(a * math.log(x) - x - math.lgamma(a))
    if x < a + 1:
        term = total = 1 / a
        for i in range(1, 5000):
            term *= x / (a + i)
            total += term
            if term < total * 1e-16:
                break
        return 1 - front * total
    b = x + 1 - a
    c, d = 1e300, 1 / b
    h = d
    for i in range(1, 5000):
        step = -i * (i - a)
        b += 2
        d = 1 / ((step * d + b) or 1e-300)
        c = (b + step / c) or 1e-300
        h *= c * d
        if abs(c * d - 1) < 1e-14:
            break
    return front * h


def p_value(name: str, value: float, d1: float, d2: float | None = None) -> float | None:
    """Two-sided p for t and r, upper tail for F and chi-square."""
    if d1 <= 0 or (d2 is not None and d2 <= 0):
        return None
    if name == "t":
        return _beta_inc(d1 / 2, 0.5, d1 / (d1 + value * value))
    if name == "r":
        if abs(value) > 1:
            return None
        return _beta_inc(d1 / 2, 0.5, 1 - value * value)
    if name == "F":
        if d2 is None or value < 0:
            return None
        return _beta_inc(d2 / 2, d1 / 2, d2 / (d2 + d1 * value))
    return _gamma_upper(d1 / 2, value / 2) if value >= 0 else None


def holds(sign: str, claim: Reported, low: float, high: float) -> bool:
    """Whether the claim can be true for some p in [low, high]."""
    if sign in ("<", "＜", "≤", "<="):
        return low <= claim.value if sign in ("≤", "<=") else low < claim.value
    if sign in (">", "＞", "≥", ">="):
        return high >= claim.value if sign in ("≥", ">=") else high > claim.value
    return low <= claim.value + claim.half * (1 + 1e-9) and high >= claim.value - claim.half * (1 + 1e-9)


def _expected_p(context: str, stats: dict) -> list[tuple[str, float]]:
    """The recorded tests that an author could mean at this position."""
    if re.search(r"wilcoxon|signed[- ]?rank|符号秩|秩检验", context, re.I):
        return [("Wilcoxon", stats["wilcoxon"]["p"])] if stats["wilcoxon"] else []
    if re.search(r"sign test|符号检验", context, re.I):
        return [("sign", stats["sign"]["p"])] if stats["sign"] else []
    if stats["p"] is None:
        return []
    if re.search(r"holm|校正|adjust|correct", context, re.I):
        return [("Holm", stats["holmP"])]
    return [("t", stats["p"]), ("Holm", stats["holmP"])]


def _claims(sentence: str, candidates: list[dict], unit: str):
    """Yield (start, end, corrected text, label) for each claim that fails."""
    subset = SUBSET.search(sentence)
    pools = [dict(stats, **{k: stats["influence"][k] for k in ("p", "holmP", "ciLow", "ciHigh", "improvement")},
                  t=None, dz=None)
             for stats in candidates if subset and stats["influence"]]
    pools += candidates

    def verdict(match, group, expected, label):
        claim = reported(match[group])
        if expected and not any(claim.matches(value) for value in expected):
            yield match.start(group), match.end(group), written(expected[0], claim), label

    for match in GAIN.finditer(sentence):
        if match["unit"] and not match["unit"].startswith(unit) and not unit.startswith(match["unit"]):
            continue
        yield from verdict(match, "value", [s["improvement"] for s in pools], "改善值")
    for match in STUDENT.finditer(sentence):
        rows = [s for s in candidates if s["t"] is not None]
        if not rows:
            continue
        if not any(reported(match["df"]).matches(s["df"]) for s in rows):
            yield match.start("df"), match.end("df"), str(rows[0]["df"]), "自由度"
        claim = reported(match["value"])
        # Authors may subtract in either order, so the sign is not an error.
        if not any(claim.matches(s["t"]) or claim.matches(-s["t"]) for s in rows):
            yield match.start("value"), match.end("value"), written(rows[0]["t"], claim), "t"
    for match in EFFECT.finditer(sentence):
        rows = [s["dz"] for s in candidates if s["dz"] is not None]
        yield from verdict(match, "value", rows + [-v for v in rows], "dz")
    for match in INTERVAL.finditer(sentence):
        if float(match["level"]) != 95:
            continue
        a, b = ("a", "b") if match["a"] else ("c", "d")
        low, high = reported(match[a]), reported(match[b])
        ranges = [(s["ciLow"], s["ciHigh"]) for s in pools if s["ciLow"] is not None]
        ranges += [(-y, -x) for x, y in ranges]
        if not ranges or any(low.matches(x) and high.matches(y) for x, y in ranges):
            continue
        for group, claim, actual in ((a, low, ranges[0][0]), (b, high, ranges[0][1])):
            if not claim.matches(actual):
                yield match.start(group), match.end(group), written(actual, claim), "95% CI"
    previous = 0
    for match in PROBABILITY.finditer(sentence):
        context = sentence[previous:match.start("sign")] + sentence[match.end():match.end() + 8].partition("，")[0]
        previous = match.end()
        expected = [item for s in pools for item in _expected_p(context, s)]
        claim = reported(match["value"])
        if expected and not any(holds(match["sign"], claim, p, p) for _, p in expected):
            yield match.start("sign"), match.end("value"), probability(expected[0][1], claim), f"p（{expected[0][0]}）"


def _segments(line: str):
    start = 0
    for part in SENTENCE.split(line):
        if part:
            start = line.index(part, start)
            yield start, part
            start += len(part)


def check_line(line: str, rounds: dict[str, dict], unit: str) -> list[dict]:
    """Findings for one line of prose. `rounds` maps R1.. to inference rows with their improvement."""
    everywhere = list(dict.fromkeys(m for m in MARKER.findall(line) if m in rounds))
    findings, edits, labels, touched = [], [], [], []
    unverified = False
    for offset, sentence in _segments(line):
        own = list(dict.fromkeys(m for m in MARKER.findall(sentence) if m in rounds))
        names = own or (everywhere if len(everywhere) == 1 else [])
        candidates = [rounds[name] for name in names]
        if not candidates:
            findings += _consistency(sentence)
            continue
        numeric = [p for p in (PROBABILITY, STUDENT, INTERVAL) if p.search(sentence)]
        level = INTERVAL.search(sentence)
        if numeric and (OTHER_TEST.search(sentence) or (level and float(level["level"]) != 95)):
            unverified = True
            continue
        for start, end, text, label in _claims(sentence, candidates, unit):
            edits.append((offset + start, offset + end, text))
            labels.append(f"{label}应为 {text.removeprefix('= ')}")
            touched += names
        claim = SIGNIFICANT.search(HEDGED.sub(lambda m: " " * len(m[0]), sentence))
        if claim and all(s["verdict"] in ("uncertain", "unavailable") for s in candidates):
            s = candidates[0]
            if s["holmP"] is None:
                zh, en = "数据不足以做配对 t 检验", "the data do not support a paired t test"
            else:
                value = probability(s["holmP"], reported("0.001")).removeprefix("= ")
                zh = f"校正后 p 为 {value}，95% CI 为 {s['ciLow']:.4g} 至 {s['ciHigh']:.4g} {unit}"
                en = f"the adjusted p is {value} with a 95% CI of {s['ciLow']:.4g} to {s['ciHigh']:.4g} {unit}"
            findings.append({"code": "metric-significance", "severity": "warning", "round": s["round"],
                             "message": f"写了「{claim[0]}」，但 [{names[0]}] 的{zh}。请改用与证据相符的措辞",
                             "messageEn": f"claims significance, but for [{names[0]}] {en}. Match the wording to the evidence."})
    if edits:
        fixed = line
        for start, end, text in sorted(edits, reverse=True):
            fixed = fixed[:start] + text + fixed[end:]
        findings.insert(0, {
            "code": "metric-statistic", "severity": "error", "round": rounds[touched[0]]["round"],
            "message": f"与 [{touched[0]}] 的复算统计量不符。{'，'.join(labels)}",
            "messageEn": f"differs from the statistics recomputed for [{touched[0]}]. Expected {fixed.strip()}",
            "replacement": fixed,
        })
    if unverified:
        findings.append({"code": "metric-unverified", "severity": "warning",
                         "message": "使用了工作台没有复算的检验、置信水平或样本子集。请附上计算过程并人工核对",
                         "messageEn": "uses a test, confidence level or subset that was not recomputed here. "
                                      "Keep the calculation and verify it manually."})
    return findings


def _consistency(sentence: str) -> list[dict]:
    """Compare a published test statistic with its own p value, allowing for rounding."""
    findings = []
    one_sided = re.search(r"单侧|单尾|one[- ](?:sided|tailed)", sentence, re.I)
    for match in PAIR.finditer(sentence):
        name = match["name"] or "χ²"
        d1, d2 = float(match["d1"] or match["d3"]), match["d2"]
        if (name == "F") != (d2 is not None):
            continue
        statistic, claim = reported(match["value"]), reported(match["p"])
        size = abs(statistic.value)
        ends = [p_value(name, max(0.0, edge), d1, float(d2) if d2 else None)
                for edge in (size + statistic.half, size - statistic.half, size)]
        if name == "r" and ends[0] is None:
            ends[0] = 0.0
        if None in ends or not 0 <= claim.value <= 1:
            continue
        low, high, center = ends
        if one_sided and name in ("t", "r"):
            low, high, center = low / 2, high / 2, center / 2
        if holds(match["sign"], claim, low, high):
            continue
        said = claim.value < 0.05 if match["sign"] in ("=",) else match["sign"] in ("<", "≤") and claim.value <= 0.05
        crossed = said != (center < 0.05)
        value = probability(center, reported("0.001"))
        findings.append({
            "code": "metric-consistency", "severity": "warning",
            "message": f"的 {match[0][:60]} 前后不一致，按统计量复算 p {value}。"
                       + ("显著与否的判断会改变。" if crossed else "") + "请核对原文",
            "messageEn": f"reports {match[0][:60]}, but the statistic gives p {value}. "
                         + ("This changes the 0.05 decision. " if crossed else "") + "Check the original source."})
    return findings
