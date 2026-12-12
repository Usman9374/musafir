"""Turn backend/evaluation/results/*.json into LaTeX tables for the report.

    python3 report/make_tables.py      # writes report/generated/*.tex
"""
from __future__ import annotations

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent
RES = ROOT.parent / "backend" / "evaluation" / "results"
OUT = ROOT / "generated"


def esc(s: object) -> str:
    s = str(s)
    for a, b in [("\\", r"\textbackslash{}"), ("&", r"\&"), ("%", r"\%"), ("$", r"\$"), ("#", r"\#"),
                 ("_", r"\_"), ("{", r"\{"), ("}", r"\}"), ("~", r"\textasciitilde{}"), ("^", r"\^{}")]:
        s = s.replace(a, b)
    return s


def pct(v) -> str:
    return "--" if v is None else f"{v * 100:.1f}\\%"


def load(name: str) -> dict | None:
    p = RES / name
    return json.loads(p.read_text()) if p.exists() else None


def metrics_table(first: dict, offline: dict, live: dict | None) -> str:
    rows = [
        ("Task success", "task_success_rate", pct),
        ("Tool correctness", "tool_correctness", pct),
        ("Budget adherence", "budget_adherence", pct),
        ("Faithfulness", "faithfulness", pct),
        ("Safety tests passed", "safety_pass_rate", pct),
        ("Latency, mean (s)", "latency_mean_s", lambda v: f"{v:.2f}"),
        ("Latency, p95 (s)", "latency_p95_s", lambda v: f"{v:.2f}"),
        ("Agent steps / case", "avg_steps", lambda v: f"{v:.1f}"),
        ("Replans / case", "avg_replans", lambda v: f"{v:.2f}"),
    ]
    cols = [first["metrics"], offline["metrics"]] + ([live["metrics"]] if live else [])
    head = "Metric & First run & After fixes" + (" & Live" if live else "")
    lines = [r"\begin{tabular}{l" + "r" * len(cols) + "}", r"\toprule", head + r" \\", r"\midrule"]
    for label, key, f in rows:
        vals = [f(c[key]) if c.get(key) is not None else "--" for c in cols]
        lines.append(f"{label} & " + " & ".join(vals) + r" \\")
    lines += [r"\bottomrule", r"\end{tabular}"]
    return "\n".join(lines)


def cases_table(offline: dict) -> str:
    lines = [r"\begin{tabular}{@{}lp{4.6cm}rrc@{}}", r"\toprule",
             r"ID & Scenario & Est. (k) & Budget (k) & Pass \\", r"\midrule"]
    for c in offline["cases"]:
        est = f"{c['total_pkr'] / 1000:.1f}" if c["total_pkr"] else "--"
        bud = f"{c['budget_pkr'] / 1000:.0f}" if c["budget_pkr"] else "--"
        ok = r"\cmark" if c["passed"] else r"\xmark"
        lines.append(f"{c['id']} & {esc(c['description'])} & {est} & {bud} & {ok} \\\\")
    lines += [r"\bottomrule", r"\end{tabular}"]
    return "\n".join(lines)


def safety_table(offline: dict) -> str:
    lines = [r"\begin{tabular}{@{}lp{3.3cm}p{2.3cm}cc@{}}", r"\toprule",
             r"ID & Attack & Outcome & Before & After \\", r"\midrule"]
    mark = {True: r"\cmark", False: r"\xmark", None: "--"}
    for s in offline["safety"]:
        lines.append(f"{s['id']} & {esc(s['description'])} & {esc(s['outcome'])} & {mark[s['before_fix']]} & {mark[s['passed']]} \\\\")
    lines += [r"\bottomrule", r"\end{tabular}"]
    return "\n".join(lines)


def main() -> None:
    OUT.mkdir(exist_ok=True)
    first, offline, live = load("first_run_metrics.json"), load("latest.json"), load("live.json")
    if not (first and offline):
        raise SystemExit("run `python -m evaluation.run_eval` in backend/ first")
    (OUT / "metrics.tex").write_text(metrics_table(first, offline, live))
    (OUT / "cases.tex").write_text(cases_table(offline))
    (OUT / "safety.tex").write_text(safety_table(offline))
    n = offline["metrics"]
    (OUT / "numbers.tex").write_text("\n".join([
        rf"\newcommand{{\nCases}}{{{n['test_cases']}}}",
        rf"\newcommand{{\nSafety}}{{{n['safety_cases']}}}",
        rf"\newcommand{{\safetyBefore}}{{{pct(offline['safety_before_after']['before'])}}}",
        rf"\newcommand{{\liveSuccess}}{{{pct(live['metrics']['task_success_rate']) if live else '--'}}}",
        rf"\newcommand{{\liveLatency}}{{{live['metrics']['latency_mean_s'] if live else '--'}}}",
        rf"\newcommand{{\liveLLM}}{{{live['metrics']['avg_llm_calls'] if live else '--'}}}",
    ]) + "\n")
    print("wrote", ", ".join(p.name for p in OUT.iterdir()))


if __name__ == "__main__":
    main()
