# 统计方法与验证

[返回首页](../README.md) · [English](#english)

工作台比较同一组样本在基线和方案下的读数。所有统计都从逐例观测重新计算，计算核心是 [infer.rs](../worker/src/infer.rs)，编译为 WebAssembly 后在本机运行。

## 算了什么

| 项目 | 方法 | 用途 |
| --- | --- | --- |
| 95% 置信区间与 p 值 | 双侧配对 t 检验，自由度 n − 1 | 主分析，计算前就已固定 |
| 多方案校正 | Holm 逐步法 | 2 或 3 个方案共用一个基线时，控制至少一次误报的概率 |
| 效应量 dz | 平均差值 ÷ 差值标准差 | 比较不同单位的实验 |
| Wilcoxon 符号秩检验 | 去掉零差值，并列取平均秩。200 对以内精确计数，超过时用正态近似 | 检查结论是否依赖正态假设 |
| 符号检验 | 精确二项分布 | 只看方向，不看幅度 |
| 影响分析 | 逐个去掉样本，重做包括 Holm 校正在内的整套分析 | 找出单独就能改变结论的样本 |
| 样本量估算 | 非中心 t 分布，双侧 α = 0.05 | 估算 80% 和 90% 把握所需的对数 |

## 怎么读结论

- **优于基线**或**劣于基线**　p 值小于 0.05。有多个方案时，看 Holm 校正后的 p 值。
- **尚无定论**　现有数据分辨不出差异，不等于两者相同。先看置信区间有多宽。
- **无法检验**　不足 2 对样本，或所有差值完全相同。

置信区间没有随 Holm 校正加宽。因此可能出现区间不含 0、校正后仍无定论的情况，[质控示例](../examples/assay.csv)就是这样。请同时报告两者。

三种检验结果不同，说明结论对假设敏感。不要从中挑选最小的 p 值。影响分析用于提示需要核对的样本，也不能作为删除数据的理由。

## 正文怎样核对

带 `[R1]` 这类编号的句子会与复算结果比对，按你写出的小数位数判断是否一致。支持 `t(5) = 3.006`、`p = 0.0299`、`p < 0.05`、`95% CI 0.014 至 0.186` 等中英文写法。

没有编号的句子多半引自文献，只检查 t、自由度与 p 是否自洽。单侧检验、置换检验等其他方法不在核对范围内，需要自己确认。

## 怎样验证

- 与 SciPy 1.18 对照 400 组随机数据，p 值、置信区间、逐例剔除、符号检验和 Wilcoxon 的相对偏差不超过 5 × 10⁻¹⁰。两处例外：均值接近 0 时 t 值的相对偏差最大为 5.7 × 10⁻⁴；极小 p 值处与 SciPy 的精确 Wilcoxon 相差最大 2.5 × 10⁻⁴，这部分另用穷举核对。
- 样本量与 G*Power 对照。dz = 0.5 时，80% 和 90% 把握分别需要 34 和 44 对。
- 浮点误差按输入大小估计。`0.3 − 0.2` 与 `0.2 − 0.1` 这样的差值视为相等。

运行 `cd worker && cargo test` 可复查固定的参考值。

## 不能回答的问题

样本需要相互独立，配对关系要在实验前确定。同一样本的重复测量应先取平均，不能当作多对样本。统计检验不能弥补未随机、未设盲或选择性报告的问题，也不能代替独立重复实验。

---

## English

[Home](../README.en.md)

The workbench compares readings of the same samples under a baseline and a candidate. Every statistic is recomputed from the individual observations by [infer.rs](../worker/src/infer.rs), compiled to WebAssembly and run locally.

| Item | Method | Purpose |
| --- | --- | --- |
| 95% CI and p value | Two-sided paired t test, n − 1 degrees of freedom | Primary analysis, fixed in advance |
| Several methods | Holm step-down adjustment | Limits the chance of any false finding when methods share a baseline |
| dz | Mean difference ÷ SD of differences | Compares experiments with different units |
| Wilcoxon signed-rank | Zero differences dropped, midranks for ties. Exact up to 200 pairs, then a normal approximation | Checks dependence on normality |
| Sign test | Exact binomial | Uses direction only |
| Influence | The whole analysis, including Holm, repeated without each sample | Finds samples that can change the conclusion alone |
| Sample size | Noncentral t distribution, two-sided α = 0.05 | Pairs needed for 80% and 90% power |

**Reading the result.** A method is better or worse than the baseline when its p value, Holm-adjusted for several methods, is below 0.05. *Inconclusive* means that the data cannot tell the difference, not that there is none. Intervals are not widened by the Holm adjustment, so an interval can exclude zero while the adjusted test remains inconclusive. The [QC example](../examples/assay.csv) shows this case. Report both.

Do not choose the smallest p value among the three tests. The influence analysis points to samples worth checking. It does not justify removing them.

**Checking the text.** Sentences with a marker such as `[R1]` are compared with the recomputed values at the precision you wrote. Sentences without a marker are only checked for agreement between t, df and p. One-sided, permutation and other tests are outside its scope.

**Validation.** On 400 random studies, p values, intervals, leave-one-out results, sign tests and Wilcoxon tests agree with SciPy 1.18 within a relative difference of 5 × 10⁻¹⁰. There are two exceptions. The t value differs by up to 5.7 × 10⁻⁴ when the mean is close to zero, and SciPy's exact Wilcoxon differs by up to 2.5 × 10⁻⁴ for very small p values, which were checked by enumeration instead. Sample sizes match G*Power: 34 and 44 pairs for dz = 0.5 at 80% and 90% power. Run `cd worker && cargo test` to check the stored reference values.

**Limits.** Samples must be independent and paired before the experiment. Average repeated readings of one sample first. No test can repair missing randomization or blinding, selective reporting, or the absence of an independent replication.
