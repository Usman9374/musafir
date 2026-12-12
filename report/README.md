# Report

IEEE conference paper (`IEEEtran`), source in `main.tex`.

The results tables are generated from the evaluation output, so rerun them after a new evaluation:

```bash
cd backend && .venv/bin/python -m evaluation.run_eval      # and optionally --mode live
cd .. && python3 report/make_tables.py                     # writes report/generated/*.tex
```

## Build the PDF

Any TeX Live or MacTeX install:

```bash
cd report
latexmk -pdf main.tex
```

Or upload the `report/` folder to Overleaf (it has `IEEEtran` built in) and compile `main.tex`.

Figures: `figures/trip.png`, `figures/eval.png` and `figures/home.png` are screenshots of the running app. The architecture and workflow diagrams are drawn in TikZ inside `main.tex`.
