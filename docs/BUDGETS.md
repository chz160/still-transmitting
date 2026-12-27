# Budgets

`docs/budgets.json` holds the limits that CI enforces. This page explains them. Change a limit only with a reason in `DECISIONS.md`.

| Budget | Limit | Checked by |
|---|---|---|
| First load, compressed | 8 MB hard limit from the prompt; 1.5 MB working limit | `npm run budgets` |
| Draw calls per frame | 180 | browser test, busiest scenes |
| Triangles per frame | 350,000 | browser test |
| Texture memory | 24 MB | browser test (counts render targets) |
| Sim time per tick | 4 ms mean, 12 ms p99 on CI | sim test |
| Save size | 400 KB JSON | sim test |

Frame rate is not in this table on purpose. Headless browsers render in software, so their frame rate says nothing about a phone.
Real frame rates come from the playtest phone with the on-screen readout in preview builds.
