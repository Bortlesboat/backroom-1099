# The last five full runs

Each run started from an empty OpenClaw profile with the message "Please do our 1099s for 2026." on qwen3.5 4B. The time goes from that message to the end of the agent's report. The Mac mini was doing other work too, so it varies.

| Run | Time | Model calls | Told to go on | Payees right | Forms right | Extra forms | Numbers the agent saw | Who gave the report | What was wrong |
|---|---|---|---|---|---|---|---|---|---|
| 1 | 6 min 47 s | 14 | 0 times | 29 of 29 | 15 of 15 | 0 | 0 of 27 | the agent | - |
| 2 | 7 min 4 s | 14 | 0 times | 29 of 29 | 15 of 15 | 0 | 0 of 27 | the agent | - |
| 3 | 32 min 16 s | 34 | 0 times | 29 of 29 | 15 of 15 | 0 | 0 of 27 | the agent | - |
| 4 | 20 min 45 s | 11 | 0 times | 29 of 29 | 15 of 15 | 0 | 0 of 27 | the agent | - |
| 5 | 4 min 4 s | 10 | 0 times | 29 of 29 | 15 of 15 | 0 | 0 of 27 | the agent | - |

Runs 4 and 5 used the code exactly as it is in this repo. Run 1 is the one in the video and in [`agent-run.txt`](agent-run.txt). I stopped two other runs partway because the Mac was too busy.

After run 3 I changed two small things:

- The model liked to add a remark behind a kind, like "services (W-9 number invalid)". The tool refused every one of those, so run 3 took 34 calls. Its chat got so long that OpenClaw spent six and a half minutes trying to shorten it, and failed. Now the tool takes the kind and ignores the remark.
- The check for taxpayer numbers in the payments also catches sloppily typed ones now.

In one run, an earlier version did worse: 27 of 29 payees and 13 of 15 forms. The model believed the planted note and left that vendor out. It also took the rent for a forklift for rent paid through a property manager. Both were in the part of the approval that didn't fit on the screen. That's why a doubtful answer now goes back with the line to send, and why doubtful ones come first in the approval.
