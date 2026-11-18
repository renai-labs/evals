# Results, judged by gateway-codex/openai/gpt-6-astra#high

The agent was tuned on 7 other pull requests. The bots get credit for comments on every push; the agent reviews only the snapshot. Each batch is a separate random draw; see select.ts.

## All 45 pull requests

Left out for a leak: 0.
Against CodeRabbit: 31 better, 11 equal, 3 worse.
Against Macroscope: 28 better, 15 equal, 2 worse.
Mean review time: 10.8 min.

| | Agent | CodeRabbit | Macroscope |
| --- | --- | --- | --- |
| Points (valid defects - wrong defects) | 129 (157 - 28) | 26 (61 - 35) | 30 (43 - 13) |
| Shared with the agent | | 38 | 24 |

## Batch 1: 20 pull requests

Against CodeRabbit: 12 better, 6 equal, 2 worse.
Against Macroscope: 8 better, 11 equal, 1 worse.
Mean review time: 7.3 min.

| | Agent | CodeRabbit | Macroscope |
| --- | --- | --- | --- |
| Points (valid defects - wrong defects) | 30 (36 - 6) | 1 (8 - 7) | 10 (11 - 1) |
| Shared with the agent | | 6 | 7 |

### Bugs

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

### Time, minutes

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

## Batch 2: 25 pull requests

Against CodeRabbit: 19 better, 5 equal, 1 worse.
Against Macroscope: 20 better, 4 equal, 1 worse.
Mean review time: 13.5 min.

| | Agent | CodeRabbit | Macroscope |
| --- | --- | --- | --- |
| Points (valid defects - wrong defects) | 99 (121 - 22) | 25 (53 - 28) | 20 (32 - 12) |
| Shared with the agent | | 32 | 17 |

### Bugs

Each cell is points (valid defects - wrong defects). A defect is one root cause; each reviewer gets it once. Shared: valid defects that the agent and the bot both reported.

| PR | Agent | CodeRabbit | Macroscope | Shared with CodeRabbit | Shared with Macroscope |
| --- | --- | --- | --- | --- | --- |
| 35037 | 0 (0 - 0) | -2 (0 - 2) | 0 (0 - 0) | 0 | 0 |
| 35135 | 2 (2 - 0) | -1 (1 - 2) | 0 (0 - 0) | 1 | 0 |
| 35247 | 10 (10 - 0) | 2 (7 - 5) | 10 (15 - 5) | 4 | 5 |
| 35295 | 1 (3 - 2) | 1 (2 - 1) | 0 (1 - 1) | 2 | 1 |
| 35548 | 8 (8 - 0) | 8 (8 - 0) | 1 (1 - 0) | 3 | 1 |
| 35710 | 2 (2 - 0) | -4 (0 - 4) | -3 (0 - 3) | 0 | 0 |
| 36237 | 6 (6 - 0) | 1 (1 - 0) | 1 (1 - 0) | 1 | 1 |
| 36238 | 6 (8 - 2) | 1 (1 - 0) | 2 (2 - 0) | 1 | 2 |
| 36343 | 3 (4 - 1) | -2 (1 - 3) | 0 (0 - 0) | 1 | 0 |
| 36360 | 1 (1 - 0) | 1 (1 - 0) | 0 (0 - 0) | 1 | 0 |
| 36368 | -3 (1 - 4) | -3 (0 - 3) | -1 (0 - 1) | 0 | 0 |
| 36411 | 2 (2 - 0) | 0 (1 - 1) | 0 (0 - 0) | 1 | 0 |
| 36465 | 3 (3 - 0) | 2 (2 - 0) | 0 (0 - 0) | 2 | 0 |
| 36466 | 3 (3 - 0) | 2 (2 - 0) | 3 (3 - 0) | 2 | 2 |
| 36526 | 7 (8 - 1) | 4 (4 - 0) | 2 (2 - 0) | 3 | 1 |
| 36906 | 4 (4 - 0) | 1 (2 - 1) | 1 (1 - 0) | 1 | 1 |
| 36918 | 7 (7 - 0) | 2 (2 - 0) | 0 (1 - 1) | 2 | 1 |
| 36944 | 1 (2 - 1) | 0 (1 - 1) | -1 (0 - 1) | 0 | 0 |
| 37103 | 4 (6 - 2) | 4 (5 - 1) | 2 (2 - 0) | 2 | 0 |
| 37325 | 0 (3 - 3) | -1 (1 - 2) | 0 (0 - 0) | 0 | 0 |
| 37508 | 5 (6 - 1) | 0 (1 - 1) | 0 (0 - 0) | 1 | 0 |
| 37755 | 4 (5 - 1) | 2 (2 - 0) | 1 (1 - 0) | 2 | 1 |
| 37771 | 5 (5 - 0) | 2 (3 - 1) | 1 (1 - 0) | 1 | 0 |
| 37793 | 1 (2 - 1) | 2 (2 - 0) | 0 (0 - 0) | 0 | 0 |
| 37814 | 17 (20 - 3) | 3 (3 - 0) | 1 (1 - 0) | 1 | 1 |

### Time, minutes

Bot times come from their GitHub check runs: the first round is the round on the snapshot, all rounds is every push.

| PR | Agent | CodeRabbit first round | CodeRabbit all rounds | Macroscope first round | Macroscope all rounds |
| --- | --- | --- | --- | --- | --- |
| 35037 | 32.4 | 7.6 | 7.6 (1) | 2.6 | 2.6 (1) |
| 35135 | 9.2 | 8.6 | 33.5 (5) | 1.8 | 1.8 (1) |
| 35247 | 14.2 | 11.1 | 38.2 (5) | 4.6 | 45.8 (16) |
| 35295 | 9.6 | 6.2 | 11.9 (3) | 2.9 | 2.9 (1) |
| 35548 | 9.4 | 8.0 | 25.4 (5) | 3.0 | 13.1 (5) |
| 35710 | 12.0 | 6.2 | 14.7 (2) | 1.9 | 6.4 (3) |
| 36237 | 6.0 | 10.2 | 13.5 (2) | 5.3 | 9.4 (3) |
| 36238 | 12.9 | 6.8 | 15.7 (3) | 2.5 | 6.0 (3) |
| 36343 | 12.4 | 12.1 | 12.1 (1) | 2.5 | 2.5 (1) |
| 36360 | 18.9 | 10.5 | 19.9 (3) | 2.6 | 6.2 (3) |
| 36368 | 13.2 | 9.8 | 20.8 (3) | 2.1 | 6.3 (3) |
| 36411 | 12.1 | 8.8 | 16.5 (2) | 4.5 | 6.0 (2) |
| 36465 | 9.8 | 8.0 | 24.2 (4) | 1.8 | 7.8 (4) |
| 36466 | 17.6 | 11.9 | 16.3 (2) | 3.0 | 9.9 (4) |
| 36526 | 16.2 | 15.0 | 15.0 (1) | 138.4 | 148.2 (3) |
| 36906 | 11.7 | 9.4 | 26.7 (3) | 2.3 | 6.3 (3) |
| 36918 | 25.1 | 16.1 | 30.4 (5) | 2.8 | 13.0 (5) |
| 36944 | 9.7 | 7.7 | 7.7 (1) | 1.8 | 3.3 (2) |
| 37103 | 13.3 | 12.9 | 39.2 (5) | 1.7 | 12.9 (7) |
| 37325 | 14.2 | 13.2 | 16.8 (2) | 1.7 | 3.6 (2) |
| 37508 | 9.5 | 8.5 | 31.5 (5) | 1.6 | 16.7 (7) |
| 37755 | 7.9 | 10.7 | 10.7 (1) | 3.5 | 11.7 (4) |
| 37771 | 10.0 | 8.3 | 21.5 (3) | 1.6 | 7.1 (4) |
| 37793 | 17.1 | 10.3 | 13.8 (2) | 1.8 | 5.0 (2) |
| 37814 | 14.2 | 9.6 | 20.8 (3) | 2.4 | 6.9 (3) |

