//! Paired inference on the same validated differences as the descriptive
//! summary. The paired t interval is the registered primary analysis. The rank
//! and sign tests are sensitivity checks, never alternatives to choose from.
use crate::{eval::binomial_cdf, research};
use serde::Deserialize;
use serde_json::{Value, json};

pub const ALPHA: f64 = 0.05;
// Exact signed-rank counting needs O(n^3) work. The normal approximation is
// indistinguishable from it well before this point.
const EXACT_RANKS: usize = 200;
const MAX_PAIRS: usize = 100_000;

// Lanczos approximation (g = 7, 9 terms), accurate to about 1e-15 for x > 0.
fn ln_gamma(x: f64) -> f64 {
    const C: [f64; 9] = [
        0.999_999_999_999_809_9,
        676.520_368_121_885_1,
        -1_259.139_216_722_402_8,
        771.323_428_777_653_1,
        -176.615_029_162_140_6,
        12.507_343_278_686_905,
        -0.138_571_095_265_720_12,
        9.984_369_578_019_572e-6,
        1.505_632_735_149_311_6e-7,
    ];
    if x < 0.5 {
        let pi = std::f64::consts::PI;
        return (pi / (pi * x).sin()).ln() - ln_gamma(1.0 - x);
    }
    let x = x - 1.0;
    let t = x + 7.5;
    let sum = C
        .iter()
        .enumerate()
        .skip(1)
        .fold(C[0], |acc, (i, c)| acc + c / (x + i as f64));
    0.5 * (2.0 * std::f64::consts::PI).ln() + (x + 0.5) * t.ln() - t + sum.ln()
}

// Regularized incomplete beta by the modified Lentz continued fraction.
fn beta_inc(a: f64, b: f64, x: f64) -> f64 {
    if x <= 0.0 {
        return 0.0;
    }
    if x >= 1.0 {
        return 1.0;
    }
    let front = (ln_gamma(a + b) - ln_gamma(a) - ln_gamma(b) + a * x.ln() + b * (-x).ln_1p()).exp();
    if x >= (a + 1.0) / (a + b + 2.0) {
        return 1.0 - front * beta_fraction(b, a, 1.0 - x) / b;
    }
    front * beta_fraction(a, b, x) / a
}

fn beta_fraction(a: f64, b: f64, x: f64) -> f64 {
    let floor = |v: f64| if v.abs() < 1e-300 { 1e-300 } else { v };
    let mut c = 1.0;
    let mut d = 1.0 / floor(1.0 - (a + b) * x / (a + 1.0));
    let mut h = d;
    for m in 1..=10_000 {
        let m = m as f64;
        for step in [
            m * (b - m) * x / ((a + 2.0 * m - 1.0) * (a + 2.0 * m)),
            -(a + m) * (a + b + m) * x / ((a + 2.0 * m) * (a + 2.0 * m + 1.0)),
        ] {
            d = 1.0 / floor(1.0 + step * d);
            c = floor(1.0 + step / c);
            h *= d * c;
        }
        if (d * c - 1.0).abs() < 1e-15 {
            break;
        }
    }
    h
}

fn t_two_sided(t: f64, df: f64) -> f64 {
    beta_inc(df / 2.0, 0.5, df / (df + t * t))
}

fn t_critical(alpha: f64, df: f64) -> f64 {
    let (mut low, mut high) = (0.0, 2.0);
    while t_two_sided(high, df) > alpha {
        low = high;
        high *= 2.0;
    }
    for _ in 0..100 {
        let middle = 0.5 * (low + high);
        if t_two_sided(middle, df) > alpha {
            low = middle;
        } else {
            high = middle;
        }
    }
    0.5 * (low + high)
}

// Upper normal tail through the incomplete gamma function, so small
// probabilities keep their relative precision.
fn normal_upper(z: f64) -> f64 {
    if z < 0.0 {
        return 1.0 - normal_upper(-z);
    }
    let (a, x) = (0.5, z * z / 2.0);
    if x == 0.0 {
        return 0.5;
    }
    let front = (a * x.ln() - x - ln_gamma(a)).exp();
    if x < 1.5 {
        let (mut term, mut sum) = (1.0 / a, 1.0 / a);
        for i in 1..500 {
            term *= x / (a + i as f64);
            sum += term;
            if term < sum * 1e-17 {
                break;
            }
        }
        return 0.5 * (1.0 - front * sum);
    }
    let mut b = x + 1.0 - a;
    let mut c = 1e300;
    let mut d = 1.0 / b;
    let mut h = d;
    for i in 1..500 {
        let i = i as f64;
        let step = -i * (i - a);
        b += 2.0;
        d = 1.0 / (step * d + b);
        c = b + step / c;
        h *= d * c;
        if (d * c - 1.0).abs() < 1e-16 {
            break;
        }
    }
    0.5 * front * h
}

/// Power of a two-sided paired t test for a standardized effect, integrating
/// the noncentral t distribution over the sampling error of the SD.
fn power(pairs: usize, effect: f64, alpha: f64) -> f64 {
    let df = (pairs - 1) as f64;
    let critical = t_critical(alpha, df);
    let shift = effect.abs() * (pairs as f64).sqrt();
    let spread = 10.0 / (2.0 * df).sqrt();
    let (low, high) = ((1.0 - spread).max(0.0), 1.0 + spread);
    let constant = std::f64::consts::LN_2 + df / 2.0 * (df / 2.0).ln() - ln_gamma(df / 2.0);
    let steps = 800;
    let width = (high - low) / steps as f64;
    let mut total = 0.0;
    for i in 0..=steps {
        let s = low + i as f64 * width;
        let log = if s > 0.0 {
            (df - 1.0) * s.ln()
        } else if df > 1.0 {
            f64::NEG_INFINITY
        } else {
            0.0
        };
        let density = (constant + log - df * s * s / 2.0).exp();
        let reject = normal_upper(critical * s - shift) + normal_upper(critical * s + shift);
        let weight = match i {
            0 => 1.0,
            _ if i == steps => 1.0,
            _ if i % 2 == 1 => 4.0,
            _ => 2.0,
        };
        total += weight * density * reject;
    }
    (total * width / 3.0).clamp(0.0, 1.0)
}

fn pairs_for(effect: f64, alpha: f64, target: f64) -> Option<usize> {
    let mut high = 2;
    while power(high, effect, alpha) < target {
        if high >= MAX_PAIRS {
            return None;
        }
        high = (high * 2).min(MAX_PAIRS);
    }
    let mut low = (high / 2).max(1);
    while high - low > 1 {
        let middle = (low + high) / 2;
        if power(middle, effect, alpha) < target {
            low = middle;
        } else {
            high = middle;
        }
    }
    Some(high)
}

struct Fit {
    mean: f64,
    sd: f64,
    t: f64,
    p: f64,
    low: f64,
    high: f64,
}

// `noise` is the rounding error of a subtraction. Constant differences such as
// 0.3 - 0.2 and 0.2 - 0.1 must not become an infinitely precise experiment.
fn fit(values: &[f64], noise: f64) -> Option<Fit> {
    if values.len() < 2 {
        return None;
    }
    let n = values.len() as f64;
    let mean = research::mean(values);
    // Balanced gains and losses must report t = 0, not a rounding residue.
    let mean = if mean.abs() <= noise { 0.0 } else { mean };
    let sd = (values.iter().map(|v| (v - mean).powi(2)).sum::<f64>() / (n - 1.0)).sqrt();
    if sd <= noise {
        return None;
    }
    let error = sd / n.sqrt();
    let t = mean / error;
    let margin = t_critical(ALPHA, n - 1.0) * error;
    Some(Fit {
        mean,
        sd,
        t,
        p: t_two_sided(t, n - 1.0),
        low: mean - margin,
        high: mean + margin,
    })
}

// Zeros are discarded and tied magnitudes share their middle rank. Doubling
// keeps every rank an integer, so the null distribution can be counted.
fn signed_rank(values: &[f64], noise: f64) -> Option<Value> {
    let mut rows: Vec<f64> = values.iter().copied().filter(|v| *v != 0.0).collect();
    let n = rows.len();
    if n == 0 {
        return None;
    }
    rows.sort_by(|a, b| a.abs().total_cmp(&b.abs()));
    let mut ranks = vec![0_usize; n];
    let mut correction = 0.0;
    let mut start = 0;
    while start < n {
        let mut end = start + 1;
        while end < n && rows[end].abs() - rows[start].abs() <= noise {
            end += 1;
        }
        let size = (end - start) as f64;
        correction += size * size * size - size;
        ranks[start..end].fill(start + 1 + end);
        start = end;
    }
    let positive: usize = rows
        .iter()
        .zip(&ranks)
        .filter_map(|(v, r)| (*v > 0.0).then_some(*r))
        .sum();
    let total = n * (n + 1);
    let exact = n <= EXACT_RANKS;
    let p = if exact {
        let mut counts = vec![0.0_f64; total + 1];
        counts[0] = 1.0;
        let mut reached = 0;
        for rank in &ranks {
            reached += rank;
            for sum in (0..=reached).rev() {
                let with = if sum >= *rank {
                    counts[sum - rank]
                } else {
                    0.0
                };
                counts[sum] = 0.5 * (counts[sum] + with);
            }
        }
        let tail: f64 = counts[..=positive.min(total - positive)].iter().sum();
        (2.0 * tail).min(1.0)
    } else {
        let size = n as f64;
        let center = size * (size + 1.0) / 4.0;
        let variance = size * (size + 1.0) * (2.0 * size + 1.0) / 24.0 - correction / 48.0;
        let gap = ((positive as f64 / 2.0 - center).abs() - 0.5).max(0.0);
        (2.0 * normal_upper(gap / variance.sqrt())).min(1.0)
    };
    Some(json!({"pairs":n,"statistic":positive as f64 / 2.0,"p":significant(p),"exact":exact}))
}

// Ten significant digits are far beyond any reportable precision, while the
// final bits may differ between compilers.
fn significant(value: f64) -> f64 {
    format!("{value:.9e}").parse().unwrap_or(value)
}

struct Round {
    rows: Vec<(String, f64)>,
    unit: f64,
    noise: f64,
}

impl Round {
    // Work relative to the largest difference so units never overflow.
    fn new(source: &research::Paired) -> Self {
        let scale = source.rows.iter().map(|r| r.1.abs()).fold(0.0, f64::max);
        let unit = if scale > 0.0 { scale } else { 1.0 };
        Self {
            rows: source
                .rows
                .iter()
                .map(|(id, value)| (id.clone(), value / unit))
                .collect(),
            unit,
            noise: 8.0 * f64::EPSILON * (source.magnitude / unit),
        }
    }

    fn values(&self, without: Option<&str>) -> Vec<f64> {
        self.rows
            .iter()
            .filter(|(id, _)| Some(id.as_str()) != without)
            .map(|(_, value)| *value)
            .collect()
    }

    fn fit(&self, without: Option<&str>) -> Option<Fit> {
        fit(&self.values(without), self.noise)
            .filter(|f| (f.low * self.unit).is_finite() && (f.high * self.unit).is_finite())
    }

    fn scaled(&self, value: f64) -> f64 {
        significant(value * self.unit)
    }
}

/// The adjusted p value and the reported conclusion for every testable method.
fn decide(fits: &[Option<Fit>]) -> Vec<Option<(f64, &'static str)>> {
    let raw: Vec<Option<f64>> = fits.iter().map(|f| f.as_ref().map(|f| f.p)).collect();
    fits.iter()
        .zip(holm(&raw))
        .map(|(f, p)| {
            let (f, p) = (f.as_ref()?, p?);
            let verdict = if p >= ALPHA {
                "uncertain"
            } else if f.mean > 0.0 {
                "better"
            } else {
                "worse"
            };
            Some((p, verdict))
        })
        .collect()
}

struct Influence {
    case_id: String,
    fit: Fit,
    holm: f64,
    flip: bool,
    shift: f64,
}

// Repeat the whole analysis, multiplicity adjustment included, without each
// sample in turn. Anything less could contradict the reported conclusion.
fn influence(rounds: &[Round], fits: &[Option<Fit>]) -> Vec<Option<(Influence, usize)>> {
    let mut found: Vec<Option<Influence>> = rounds.iter().map(|_| None).collect();
    let mut flips = vec![0; rounds.len()];
    if rounds[0].rows.len() < 4 {
        return found.into_iter().map(|_| None).collect();
    }
    let all = decide(fits);
    for (id, _) in &rounds[0].rows {
        let mut rest: Vec<Option<Fit>> = rounds.iter().map(|r| r.fit(Some(id))).collect();
        let next = decide(&rest);
        for index in 0..rounds.len() {
            let (Some(full), Some((_, before)), Some((holm, after))) =
                (&fits[index], all[index], next[index])
            else {
                continue;
            };
            let fit = rest[index].take().unwrap();
            let flip = before != after;
            flips[index] += usize::from(flip);
            let shift = (fit.mean - full.mean).abs();
            if found[index]
                .as_ref()
                .is_none_or(|f| (flip, shift) > (f.flip, f.shift))
            {
                found[index] = Some(Influence {
                    case_id: id.clone(),
                    fit,
                    holm,
                    flip,
                    shift,
                });
            }
        }
    }
    found
        .into_iter()
        .zip(flips)
        .map(|(f, count)| f.map(|f| (f, count)))
        .collect()
}

// Holm's step-down adjustment controls the chance of any false finding across
// the candidate methods that share one baseline.
fn holm(raw: &[Option<f64>]) -> Vec<Option<f64>> {
    let mut order: Vec<usize> = (0..raw.len()).filter(|i| raw[*i].is_some()).collect();
    order.sort_by(|a, b| raw[*a].unwrap().total_cmp(&raw[*b].unwrap()));
    let mut adjusted = vec![None; raw.len()];
    let mut previous: f64 = 0.0;
    for (step, index) in order.iter().enumerate() {
        let value = (raw[*index].unwrap() * (order.len() - step) as f64).min(1.0);
        previous = previous.max(value);
        adjusted[*index] = Some(previous);
    }
    adjusted
}

fn sign_test(values: &[f64]) -> Option<Value> {
    let wins = values.iter().filter(|v| **v > 0.0).count();
    let losses = values.iter().filter(|v| **v < 0.0).count();
    let n = wins + losses;
    (n > 0).then(|| {
        let p = if wins.abs_diff(losses) <= 1 {
            1.0
        } else {
            (2.0 * binomial_cdf(wins.min(losses), n, 0.5)).min(1.0)
        };
        json!({"pairs":n,"p":significant(p)})
    })
}

pub fn infer(input: Value) -> Result<Value, String> {
    let paired = research::paired(input)?;
    let rounds: Vec<Round> = paired.iter().map(Round::new).collect();
    if rounds.is_empty() {
        return Err("Statistical inference needs at least one round".into());
    }
    let fits: Vec<Option<Fit>> = rounds.iter().map(|r| r.fit(None)).collect();
    let decisions = decide(&fits);
    let influences = influence(&rounds, &fits);
    let mut out = Vec::new();
    for (index, round) in rounds.iter().enumerate() {
        let values = round.values(None);
        let mut row = json!({
            "round":index + 1,"method":paired[index].method,"pairs":values.len(),
            "df":null,"t":null,"p":null,"holmP":null,"ciLow":null,"ciHigh":null,"dz":null,
            "wilcoxon":signed_rank(&values, round.noise),"sign":sign_test(&values),
            "influence":null,"verdict":"unavailable",
            "reason":if values.len() < 2 { "too-few-pairs" } else { "zero-variance" },
        });
        if let (Some(fit), Some((holm, verdict))) = (&fits[index], decisions[index]) {
            row["reason"] = Value::Null;
            row["verdict"] = json!(verdict);
            row["df"] = json!(values.len() - 1);
            row["t"] = json!(significant(fit.t));
            row["p"] = json!(significant(fit.p));
            row["holmP"] = json!(significant(holm));
            row["ciLow"] = json!(round.scaled(fit.low));
            row["ciHigh"] = json!(round.scaled(fit.high));
            row["dz"] = json!(significant(fit.mean / fit.sd));
        }
        if let Some((case, flips)) = &influences[index] {
            row["influence"] = json!({
                "caseId":case.case_id,"improvement":round.scaled(case.fit.mean),
                "p":significant(case.fit.p),"holmP":significant(case.holm),
                "ciLow":round.scaled(case.fit.low),"ciHigh":round.scaled(case.fit.high),
                "flips":flips,
            });
        }
        out.push(row);
    }
    Ok(
        json!({"version":1,"test":"paired-t","adjust":"holm","alpha":ALPHA,"level":1.0-ALPHA,
        "comparisons":fits.iter().flatten().count(),"rounds":out}),
    )
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Design {
    sd: f64,
    effect: f64,
    #[serde(default)]
    pairs: Option<usize>,
}

/// Sample size for the smallest improvement that would matter to the author.
/// The observed improvement is never substituted for that judgement.
pub fn design(input: Value) -> Result<Value, String> {
    let a: Design = serde_json::from_value(input).map_err(|e| format!("Invalid design: {e}"))?;
    if !(a.sd.is_finite() && a.effect.is_finite() && a.sd > 0.0 && a.effect > 0.0) {
        return Err("Provide a positive paired SD and a positive improvement".into());
    }
    let effect = a.effect / a.sd;
    if !effect.is_finite() || effect == 0.0 {
        return Err("The improvement and SD differ by too many orders of magnitude".into());
    }
    if a.pairs.is_some_and(|n| !(2..=MAX_PAIRS).contains(&n)) {
        return Err("Use 2 to 100000 pairs".into());
    }
    Ok(json!({"alpha":ALPHA,"dz":significant(effect),
        "pairs80":pairs_for(effect, ALPHA, 0.8),"pairs90":pairs_for(effect, ALPHA, 0.9),
        "power":a.pairs.map(|n| significant(power(n, effect, ALPHA)))}))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn close(actual: f64, expected: f64) {
        assert!(
            (actual - expected).abs() <= 1e-9 * expected.abs().max(1e-3),
            "{actual} differs from {expected}"
        );
    }

    fn study(columns: &[&[f64]], direction: &str) -> Value {
        let ids: Vec<String> = (0..columns[0].len()).map(|i| format!("c{i}")).collect();
        let rounds: Vec<Value> = columns[1..]
            .iter()
            .map(|column| {
                let rows: Vec<Value> = ids
                    .iter()
                    .zip(columns[0].iter().zip(*column))
                    .map(|(id, (b, c))| json!({"caseId":id,"baseline":b,"candidate":c}))
                    .collect();
                json!({"method":"m","environment":"e","command":"c","unit":"ms","observations":rows})
            })
            .collect();
        json!({"study":{"rounds":rounds.len(),"sources":[{"kind":"dataset","ref":"repo:a.csv"}]},
            "protocol":{"hypothesis":"h","baseline":"b","method":"m","metric":"x","unit":"ms",
                "direction":direction,"cases":ids,"sources":["S1"]},"rounds":rounds})
    }

    #[test]
    fn distributions_match_reference_values() {
        // SciPy 1.18: stats.t.sf, stats.t.ppf, stats.norm.sf
        close(t_two_sided(2.0, 5.0), 0.101_939_478_829_858_35);
        close(t_two_sided(12.5, 1.0), 0.050_821_347_332_231_79);
        close(t_critical(0.05, 1.0), 12.706_204_736_174_69);
        close(t_critical(0.05, 5.0), 2.570_581_835_636_314);
        close(t_critical(0.05, 999.0), 1.962_341_461_133_449_3);
        close(normal_upper(1.0), 0.158_655_253_931_457_05);
        close(normal_upper(6.0), 9.865_876_450_376_98e-10);
        close(normal_upper(-1.5), 0.933_192_798_731_141_9);
    }

    #[test]
    fn planning_matches_the_published_paired_design() {
        // G*Power reports 34 and 44 pairs for dz = 0.5 at 80% and 90% power.
        let plan = design(json!({"sd":2.0,"effect":1.0,"pairs":34})).unwrap();
        assert_eq!(plan["pairs80"], 34);
        assert_eq!(plan["pairs90"], 44);
        close(plan["power"].as_f64().unwrap(), 0.807_777_501_279);
        // SciPy 1.18 noncentral t, smallest n reaching each target.
        for (effect, small, large) in [(0.2, 199, 265), (0.3, 90, 119), (0.8, 15, 19), (2.5, 4, 5)]
        {
            let plan = design(json!({"sd":1.0,"effect":effect})).unwrap();
            assert_eq!(plan["pairs80"], small);
            assert_eq!(plan["pairs90"], large);
        }
        assert!(design(json!({"sd":0.0,"effect":1.0})).is_err());
        assert!(design(json!({"sd":1.0,"effect":-1.0})).is_err());
        assert!(design(json!({"sd":1.0,"effect":0.0001})).unwrap()["pairs80"].is_null());
    }

    #[test]
    fn a_single_case_can_decide_the_demo() {
        let base = [10000.0, 14000.0, 12000.0, 18000.0, 15000.0, 21000.0];
        let next = [8000.0, 12000.0, 14000.0, 13000.0, 11000.0, 14000.0];
        let report = infer(study(&[&base, &next], "minimize")).unwrap();
        let row = &report["rounds"][0];
        assert_eq!(row["verdict"], "uncertain");
        assert_eq!(row["influence"]["caseId"], "c2");
        assert_eq!(row["influence"]["flips"], 1);
        assert!(row["ciLow"].as_f64().unwrap() < 0.0);
        assert!(row["influence"]["p"].as_f64().unwrap() < 0.05);
        assert_eq!(row["holmP"], row["p"]);
    }

    #[test]
    fn decimal_rounding_never_creates_precision_or_breaks_ties() {
        // Every difference is 0.1 in decimal. In binary they are unequal.
        let base = [0.3, 0.4, 0.7, 1.1];
        let next = [0.2, 0.3, 0.6, 1.0];
        let report = infer(study(&[&base, &next], "minimize")).unwrap();
        let row = &report["rounds"][0];
        assert_eq!(row["reason"], "zero-variance");
        assert!(row["p"].is_null());
        assert_eq!(row["wilcoxon"]["p"], 0.125);
        // With ties, the four outcomes remain equally ranked.
        assert_eq!(row["wilcoxon"]["statistic"], 10.0);
    }

    #[test]
    fn unavailable_and_extreme_inputs_stay_finite() {
        let one = infer(study(&[&[1.0], &[2.0]], "maximize")).unwrap();
        assert_eq!(one["rounds"][0]["reason"], "too-few-pairs");
        let same = infer(study(&[&[1.0, 2.0], &[1.0, 2.0]], "maximize")).unwrap();
        assert!(same["rounds"][0]["sign"].is_null());
        assert_eq!(same["rounds"][0]["verdict"], "unavailable");
        let wide = infer(study(
            &[&[1e300, 2e300, 3e300], &[2e300, 4e300, 4e300]],
            "maximize",
        ));
        assert!(
            wide.unwrap()["rounds"][0]["ciHigh"]
                .as_f64()
                .unwrap()
                .is_finite()
        );
    }

    #[test]
    fn influence_repeats_the_multiplicity_adjustment() {
        // examples/assay.csv: each method passes alone, neither after Holm.
        let base = [0.93, 0.62, 0.84, 0.51, 0.77, 0.58];
        let linear = [0.81, 0.43, 0.71, 0.56, 0.69, 0.45];
        let weighted = [0.74, 0.38, 0.58, 0.49, 0.53, 0.62];
        let report = infer(study(&[&base, &linear, &weighted], "minimize")).unwrap();
        for row in report["rounds"].as_array().unwrap() {
            assert!(row["p"].as_f64().unwrap() < ALPHA);
            assert!(row["holmP"].as_f64().unwrap() > ALPHA);
            assert_eq!(row["verdict"], "uncertain");
            // The removal that matters most must cross the adjusted threshold.
            let case = &row["influence"];
            assert!(case["flips"].as_u64().unwrap() > 0);
            assert!(case["holmP"].as_f64().unwrap() < ALPHA);
            assert!(case["holmP"].as_f64() >= case["p"].as_f64());
        }
    }

    #[test]
    fn balanced_differences_have_no_direction() {
        let report = infer(study(
            &[&[0.1, 0.2, 0.3, 0.7], &[0.2, 0.1, 0.6, 0.4]],
            "maximize",
        ))
        .unwrap();
        assert_eq!(report["rounds"][0]["t"], 0.0);
        assert_eq!(report["rounds"][0]["p"], 1.0);
    }

    #[test]
    fn holm_adjusts_in_order_and_skips_missing_tests() {
        let adjusted = holm(&[Some(0.01), None, Some(0.04), Some(0.03)]);
        close(adjusted[0].unwrap(), 0.03);
        assert!(adjusted[1].is_none());
        close(adjusted[2].unwrap(), 0.06);
        close(adjusted[3].unwrap(), 0.06);
    }
}
