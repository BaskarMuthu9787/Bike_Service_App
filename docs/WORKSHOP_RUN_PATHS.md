# Workshop pickup/return — three paths (A / B / C)

All paths use the same booking statuses. Only **who** marks field steps and whether a **leg payout** applies changes.

| Path | When | What the owner does |
|------|------|---------------------|
| **A — Solo** | No colleagues on team (`has_workshop_team: false`) | Skip Workshop runs assign. Use **Actions**: on the way → picked up → to workshop → in service (and return steps if needed). |
| **B — Colleague runs** | Team exists + colleague **available for runs** | **Assign pickup/return** → colleague accepts → colleague completes run → **Mark paid to colleague**. |
| **C — Owner fallback** | Colleague off today, declined, or nobody assignable | **I'll handle pickup/return myself** (`POST …/self-run-leg/`) cancels pending/active leg requests; owner uses **Actions**. No colleague payout for that leg. |

## Availability

- **Colleague:** dashboard checkbox **Available for runs today** → `PATCH /mechanics/workshop/my-availability/`
- **Owner:** `/mechanic/team` → **Off today** / **Available** per member (or **Deactivate** for long-term leave)
- Assign dropdown lists only `is_active` + `available_for_runs` colleagues

## Rules (app)

- While a colleague leg is **active**, the owner cannot advance that leg’s field statuses (colleague only).
- **Self-run** cancels colleague **pending** or **active** assignments for that leg and notifies the colleague.
- Customer always pays the **owner** once (pickup/drop fees in bill); colleague pay is owner → colleague only after a delegated leg completes.

See [MECHANIC_OWNER_WORKFLOW.md](MECHANIC_OWNER_WORKFLOW.md) · HTML §5.0 `workshop-run-paths`.