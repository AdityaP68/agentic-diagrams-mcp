# Release 4.2 plan

Start: Monday 6 October. Durations are in working days. A task starts after all the tasks it depends on have finished.

| Id  | Task                         | Days | Depends on |
| --- | ---------------------------- | ---- | ---------- |
| T1  | Freeze scope                 | 1    | none       |
| T2  | Finish payment retries       | 5    | T1         |
| T3  | Update the API documentation | 3    | T1         |
| T4  | Regression test run          | 3    | T2         |
| T5  | Security review              | 4    | T2         |
| T6  | Release notes                | 2    | T3, T4     |
| T7  | Deploy to staging            | 1    | T4, T5     |
| T8  | Go or no-go meeting          | 1    | T6, T7     |
| T9  | Production release           | 1    | T8         |
