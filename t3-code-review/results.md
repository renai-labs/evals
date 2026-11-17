# Results, judged by gateway-codex/openai/gpt-6-astra#high

The agent was tuned on 7 other pull requests. The bots get credit for comments on every push; the agent reviews only the snapshot.

Against CodeRabbit: 12 better, 6 equal, 2 worse.
Against Macroscope: 8 better, 11 equal, 1 worse.
Pull requests: 20, left out for a leak: 0. Mean review time: 7.3 min.

## Bugs

Each cell is points (valid defects - wrong defects). A defect is one root cause; each reviewer gets it once. Shared: valid defects that the agent and the bot both reported.

| PR | Agent | CodeRabbit | Macroscope | Shared with CodeRabbit | Shared with Macroscope |
| --- | --- | --- | --- | --- | --- |
| 27222 | 9 (10 - 1) | 1 (1 - 0) | 1 (1 - 0) | 1 | 1 |
| 27404 | 0 (0 - 0) | 0 (0 - 0) | 0 (0 - 0) | 0 | 0 |
| 27996 | 14 (15 - 1) | 3 (3 - 0) | 10 (10 - 0) | 1 | 6 |
| 29115 | 0 (0 - 0) | -1 (0 - 1) | 0 (0 - 0) | 0 | 0 |
| 29971 | 0 (0 - 0) | -1 (0 - 1) | 0 (0 - 0) | 0 | 0 |
| 30423 | 2 (2 - 0) | 2 (2 - 0) | 0 (0 - 0) | 2 | 0 |
| 30480 | 0 (0 - 0) | -1 (0 - 1) | 0 (0 - 0) | 0 | 0 |
| 31012 | 0 (0 - 0) | -1 (0 - 1) | 0 (0 - 0) | 0 | 0 |
| 31998 | 2 (2 - 0) | 0 (0 - 0) | 0 (0 - 0) | 0 | 0 |
| 33141 | 0 (0 - 0) | 0 (0 - 0) | 0 (0 - 0) | 0 | 0 |
| 27745 | 0 (0 - 0) | 0 (0 - 0) | 0 (0 - 0) | 0 | 0 |
| 27840 | 1 (1 - 0) | 0 (1 - 1) | 0 (0 - 0) | 1 | 0 |
| 27904 | -1 (0 - 1) | -1 (0 - 1) | -1 (0 - 1) | 0 | 0 |
| 28275 | 0 (1 - 1) | 1 (1 - 0) | 0 (0 - 0) | 1 | 0 |
| 28592 | 0 (0 - 0) | -1 (0 - 1) | 0 (0 - 0) | 0 | 0 |
| 29914 | 0 (0 - 0) | 0 (0 - 0) | 0 (0 - 0) | 0 | 0 |
| 30383 | -1 (0 - 1) | 0 (0 - 0) | 0 (0 - 0) | 0 | 0 |
| 31653 | 1 (1 - 0) | 0 (0 - 0) | 0 (0 - 0) | 0 | 0 |
| 31801 | 2 (3 - 1) | 0 (0 - 0) | 0 (0 - 0) | 0 | 0 |
| 33133 | 1 (1 - 0) | 0 (0 - 0) | 0 (0 - 0) | 0 | 0 |
| Total | 30 | 1 | 10 | 6 | 7 |

## Time, minutes

Bot times come from their GitHub check runs: the first round is the round on the snapshot, all rounds is every push.

| PR | Agent | CodeRabbit first round | CodeRabbit all rounds | Macroscope first round | Macroscope all rounds |
| --- | --- | --- | --- | --- | --- |
| 27222 | 17.6 | 8.7 | 8.7 (1) | 2.4 | 14.7 (3) |
| 27404 | 6.0 | 7.4 | 13.5 (2) | 1.8 | 1.8 (1) |
| 27996 | 13.5 | 10.4 | 45.3 (5) | 2.6 | 32.0 (14) |
| 29115 | 5.5 | 6.5 | 12.7 (2) | 1.6 | 1.6 (1) |
| 29971 | 4.9 | 5.5 | 10.5 (2) | 1.9 | 1.9 (1) |
| 30423 | 8.4 | 11.8 | 33.9 (4) | 2.1 | 2.1 (1) |
| 30480 | 3.4 | 4.3 | 4.3 (1) | 2.9 | 2.9 (1) |
| 31012 | 3.4 | 6.6 | 6.6 (1) | 2.8 | 2.8 (1) |
| 31998 | 6.5 | 7.2 | 17.3 (3) | 1.8 | 1.8 (1) |
| 33141 | 3.4 | 6.4 | 10.9 (2) | 2.1 | 5.9 (2) |
| 27745 | 2.8 | 5.1 | 5.1 (1) | 2.4 | 2.4 (1) |
| 27840 | 6.0 | 9.3 | 15.3 (2) | 2.6 | 2.6 (1) |
| 27904 | 14.4 | 5.3 | 26.0 (4) | 2.3 | 21.2 (5) |
| 28275 | 6.3 | 5.8 | 8.5 (2) | 1.6 | 1.6 (1) |
| 28592 | 6.3 | 6.0 | 6.0 (1) | 1.6 | 1.6 (1) |
| 29914 | 14.5 | 5.5 | 5.5 (1) | 1.9 | 1.9 (1) |
| 30383 | 5.0 | 6.0 | 11.7 (2) | 2.0 | 2.0 (1) |
| 31653 | 3.2 | 3.9 | 3.9 (1) | 2.0 | 2.0 (1) |
| 31801 | 9.7 | 5.0 | 5.0 (1) | 1.6 | 1.6 (1) |
| 33133 | 4.7 | 3.0 | 3.0 (1) | 1.9 | 1.9 (1) |

