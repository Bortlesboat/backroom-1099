# What the runs said

| File | What it is |
|---|---|
| [`agent-run.txt`](agent-run.txt) | One whole run: everything the agent said and did, every answer it got, with times |
| [`plan.txt`](plan.txt) | The plan the owner approved in that run |
| [`runs.md`](runs.md) | My last five full runs, and what I changed in between |
| [`sweep.txt`](sweep.txt) | The search for all 27 numbers after that run |
| [`drill.txt`](drill.txt) | The fire drill |
| [`limit-from-memory.txt`](limit-from-memory.txt) | The model asked for the 2026 limit 20 times, without the IRS page |

The model ran on a Mac mini, everything else in WSL2 on a Windows PC. Every run started from an empty OpenClaw profile and went through OpenClaw's own chat page. A script played the owner: it typed the request and pressed "Allow once". It would have typed "Please go on." if the agent had stopped early.

In `agent-run.txt` the model's thinking is left out, and so are the notes OpenClaw adds for it, because they name my computer.
