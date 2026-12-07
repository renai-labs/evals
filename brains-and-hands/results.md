## Numbers (#1–#4)

Times in ms: median / p95 / p99 (samples). #4 is the first tool call on a hand started for that run, plus the hand's measured start, plus 20 s modelled for an ECS task.

| Cell | Workload | Model | Delay | OK | #1 First token | #2 Harness overhead | #3 Tool round trip | #4 Cold tool |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| do-east+ecs | w1 + MCP | scripted-0 | profile | 100/100 | 251 / 274 / 294 (n=100) | 249 / 272 / 293 (n=100) | – | – |
| do-east+ecs | w1 + MCP | scripted-0 | zero | 100/100 | 162 / 199 / 219 (n=100) | 161 / 197 / 218 (n=100) | – | – |
| do-east+ecs | w1 | scripted-0 | profile | 100/100 | 207 / 224 / 230 (n=100) | 206 / 223 / 225 (n=100) | – | – |
| do-east+ecs | w1 | scripted-0 | zero | 100/100 | 127 / 150 / 158 (n=100) | 125 / 148 / 154 (n=100) | – | – |
| do-east+ecs | w1 | scripted-500 | profile | 100/100 | 717 / 742 / 749 (n=100) | 215 / 239 / 246 (n=100) | – | – |
| do-east+ecs | w1 | scripted-500 | zero | 100/100 | 634 / 657 / 663 (n=100) | 131 / 153 / 159 (n=100) | – | – |
| do-east+ecs | w2 | scripted-0 | profile | 100/100 | 253 / 286 / 302 (n=100) | 252 / 284 / 300 (n=100) | 13 / 17 / 19 (n=1900) | 20216 / 20247 / 20261 (n=100) |
| do-east+ecs | w2 | scripted-0 | zero | 100/100 | 160 / 190 / 200 (n=100) | 159 / 189 / 199 (n=100) | 8 / 12 / 14 (n=1900) | 20219 / 20256 / 20289 (n=100) |
| do-east+mac | w1 + MCP | scripted-0 | profile | 100/100 | 694 / 736 / 742 (n=100) | 693 / 735 / 740 (n=100) | – | – |
| do-east+mac | w1 + MCP | scripted-0 | zero | 100/100 | 160 / 186 / 193 (n=100) | 159 / 185 / 192 (n=100) | – | – |
| do-east+mac | w1 | scripted-0 | profile | 100/100 | 206 / 226 / 231 (n=100) | 205 / 223 / 228 (n=100) | – | – |
| do-east+mac | w1 | scripted-0 | zero | 100/100 | 127 / 163 / 167 (n=100) | 126 / 159 / 164 (n=100) | – | – |
| do-east+mac | w1 | scripted-500 | profile | 100/100 | 716 / 731 / 734 (n=100) | 213 / 229 / 233 (n=100) | – | – |
| do-east+mac | w1 | scripted-500 | zero | 100/100 | 636 / 661 / 671 (n=100) | 132 / 158 / 165 (n=100) | – | – |
| do-east+mac | w2 | scripted-0 | profile | 100/100 | 695 / 721 / 732 (n=100) | 694 / 719 / 731 (n=100) | 168 / 176 / 178 (n=1900) | 189 / 198 / 202 (n=100) |
| do-east+mac | w2 | scripted-0 | zero | 100/100 | 152 / 169 / 175 (n=100) | 151 / 169 / 174 (n=100) | 11 / 14 / 16 (n=1900) | 30 / 34 / 37 (n=100) |
| do-west+ecs | w1 + MCP | scripted-0 | profile | 100/100 | 540 / 573 / 595 (n=100) | 539 / 572 / 594 (n=100) | – | – |
| do-west+ecs | w1 + MCP | scripted-0 | zero | 100/100 | 159 / 180 / 191 (n=100) | 158 / 177 / 187 (n=100) | – | – |
| do-west+ecs | w1 | scripted-0 | profile | 100/100 | 140 / 156 / 172 (n=100) | 139 / 155 / 166 (n=100) | – | – |
| do-west+ecs | w1 | scripted-0 | zero | 100/100 | 124 / 150 / 160 (n=100) | 122 / 148 / 158 (n=100) | – | – |
| do-west+ecs | w1 | scripted-500 | profile | 100/100 | 648 / 668 / 674 (n=100) | 145 / 163 / 170 (n=100) | – | – |
| do-west+ecs | w1 | scripted-500 | zero | 100/100 | 631 / 652 / 663 (n=100) | 128 / 148 / 157 (n=100) | – | – |
| do-west+ecs | w2 | scripted-0 | profile | 100/100 | 549 / 576 / 587 (n=100) | 548 / 573 / 585 (n=100) | 137 / 144 / 146 (n=1900) | 20347 / 20374 / 20379 (n=100) |
| do-west+ecs | w2 | scripted-0 | zero | 100/100 | 155 / 185 / 195 (n=100) | 154 / 185 / 193 (n=100) | 8 / 12 / 14 (n=1900) | 20216 / 20245 / 20256 (n=100) |
| do-west+mac | w1 + MCP | scripted-0 | profile | 100/100 | 261 / 285 / 293 (n=100) | 260 / 284 / 291 (n=100) | – | – |
| do-west+mac | w1 + MCP | scripted-0 | zero | 100/100 | 160 / 209 / 228 (n=100) | 158 / 208 / 227 (n=100) | – | – |
| do-west+mac | w1 | scripted-0 | profile | 100/100 | 142 / 162 / 166 (n=100) | 140 / 161 / 165 (n=100) | – | – |
| do-west+mac | w1 | scripted-0 | zero | 100/100 | 128 / 146 / 148 (n=100) | 127 / 145 / 146 (n=100) | – | – |
| do-west+mac | w1 | scripted-500 | profile | 100/100 | 646 / 663 / 671 (n=100) | 143 / 160 / 168 (n=100) | – | – |
| do-west+mac | w1 | scripted-500 | zero | 100/100 | 630 / 654 / 657 (n=100) | 127 / 151 / 154 (n=100) | – | – |
| do-west+mac | w2 | scripted-0 | profile | 100/100 | 260 / 280 / 326 (n=100) | 259 / 279 / 324 (n=100) | 46 / 49 / 51 (n=1900) | 65 / 71 / 74 (n=100) |
| do-west+mac | w2 | scripted-0 | zero | 100/100 | 151 / 176 / 185 (n=100) | 150 / 175 / 181 (n=100) | 11 / 14 / 16 (n=1900) | 29 / 33 / 35 (n=100) |
| ecs+ecs | w1 + MCP | scripted-0 | profile | 100/100 | 270 / 351 / 522 (n=100) | 270 / 350 / 522 (n=100) | – | – |
| ecs+ecs | w1 + MCP | scripted-0 | zero | 100/100 | 204 / 398 / 520 (n=100) | 204 / 398 / 520 (n=100) | – | – |
| ecs+ecs | w1 | scripted-0 | profile | 100/100 | 240 / 340 / 455 (n=100) | 240 / 339 / 455 (n=100) | – | – |
| ecs+ecs | w1 | scripted-0 | zero | 100/100 | 176 / 285 / 411 (n=100) | 176 / 284 / 411 (n=100) | – | – |
| ecs+ecs | w1 | scripted-500 | profile | 100/100 | 761 / 827 / 979 (n=100) | 258 / 325 / 477 (n=100) | – | – |
| ecs+ecs | w1 | scripted-500 | zero | 100/100 | 680 / 772 / 887 (n=100) | 177 / 270 / 385 (n=100) | – | – |
| ecs+ecs | w2 | scripted-0 | profile | 100/100 | 250 / 389 / 461 (n=100) | 250 / 388 / 461 (n=100) | 5 / 9 / 11 (n=1900) | 20215 / 20245 / 20247 (n=100) |
| ecs+ecs | w2 | scripted-0 | zero | 100/100 | 192 / 318 / 393 (n=100) | 192 / 318 / 393 (n=100) | 5 / 9 / 12 (n=1900) | 20215 / 20252 / 20259 (n=100) |
| ecs+mac | w1 + MCP | scripted-0 | profile | 100/100 | 846 / 962 / 1020 (n=100) | 846 / 962 / 1020 (n=100) | – | – |
| ecs+mac | w1 + MCP | scripted-0 | zero | 100/100 | 215 / 310 / 432 (n=100) | 215 / 309 / 432 (n=100) | – | – |
| ecs+mac | w1 | scripted-0 | profile | 100/100 | 236 / 309 / 417 (n=100) | 235 / 309 / 417 (n=100) | – | – |
| ecs+mac | w1 | scripted-0 | zero | 100/100 | 162 / 252 / 370 (n=100) | 161 / 252 / 370 (n=100) | – | – |
| ecs+mac | w1 | scripted-500 | profile | 100/100 | 758 / 805 / 967 (n=100) | 256 / 303 / 465 (n=100) | – | – |
| ecs+mac | w1 | scripted-500 | zero | 100/100 | 669 / 776 / 863 (n=100) | 166 / 276 / 361 (n=100) | – | – |
| ecs+mac | w2 | scripted-0 | profile | 100/100 | 994 / 1035 / 1043 (n=100) | 994 / 1035 / 1043 (n=100) | 170 / 178 / 180 (n=1900) | 191 / 205 / 207 (n=100) |
| ecs+mac | w2 | scripted-0 | zero | 100/100 | 172 / 232 / 282 (n=100) | 172 / 231 / 282 (n=100) | 9 / 14 / 16 (n=1900) | 30 / 36 / 40 (n=100) |
| ecs+own | w1 + MCP | scripted-0 | profile | 100/100 | 112 / 128 / 133 (n=100) | 112 / 128 / 133 (n=100) | – | – |
| ecs+own | w1 + MCP | scripted-0 | zero | 100/100 | 38 / 51 / 62 (n=100) | 38 / 51 / 62 (n=100) | – | – |
| ecs+own | w1 | scripted-0 | profile | 100/100 | 109 / 122 / 126 (n=100) | 109 / 122 / 125 (n=100) | – | – |
| ecs+own | w1 | scripted-0 | zero | 100/100 | 38 / 49 / 56 (n=100) | 38 / 49 / 55 (n=100) | – | – |
| ecs+own | w1 | scripted-500 | profile | 100/100 | 628 / 643 / 646 (n=100) | 126 / 141 / 144 (n=100) | – | – |
| ecs+own | w1 | scripted-500 | zero | 100/100 | 553 / 573 / 575 (n=100) | 52 / 72 / 72 (n=100) | – | – |
| ecs+own | w2 | scripted-0 | profile | 100/100 | 104 / 118 / 127 (n=100) | 104 / 118 / 126 (n=100) | 5 / 9 / 15 (n=1900) | 6 / 8 / 9 (n=100) |
| ecs+own | w2 | scripted-0 | zero | 100/100 | 31 / 42 / 49 (n=100) | 31 / 42 / 49 (n=100) | 5 / 12 / 17 (n=1900) | 6 / 9 / 11 (n=100) |
| mac+ecs | w1 + MCP | scripted-0 | profile | 100/100 | 607 / 761 / 810 (n=100) | 606 / 761 / 810 (n=100) | – | – |
| mac+ecs | w1 + MCP | scripted-0 | zero | 100/100 | 109 / 131 / 133 (n=100) | 109 / 131 / 133 (n=100) | – | – |
| mac+ecs | w1 | scripted-0 | profile | 100/100 | 109 / 190 / 242 (n=100) | 109 / 190 / 242 (n=100) | – | – |
| mac+ecs | w1 | scripted-0 | zero | 100/100 | 78 / 102 / 108 (n=100) | 78 / 101 / 108 (n=100) | – | – |
| mac+ecs | w1 | scripted-500 | profile | 100/100 | 613 / 671 / 704 (n=100) | 112 / 170 / 198 (n=100) | – | – |
| mac+ecs | w1 | scripted-500 | zero | 100/100 | 583 / 597 / 605 (n=100) | 81 / 95 / 103 (n=100) | – | – |
| mac+ecs | w2 | scripted-0 | profile | 100/100 | 750 / 788 / 797 (n=100) | 750 / 788 / 797 (n=100) | 146 / 153 / 155 (n=1900) | 20362 / 20398 / 20405 (n=100) |
| mac+ecs | w2 | scripted-0 | zero | 100/100 | 96 / 115 / 118 (n=100) | 95 / 115 / 118 (n=100) | 4 / 7 / 8 (n=1900) | 20206 / 20230 / 20238 (n=100) |
| mac+mac | w1 + MCP | scripted-0 | profile | 100/100 | 104 / 121 / 130 (n=100) | 104 / 121 / 130 (n=100) | – | – |
| mac+mac | w1 | scripted-0 | profile | 100/100 | 87 / 102 / 104 (n=100) | 87 / 102 / 104 (n=100) | – | – |
| mac+mac | w1 | scripted-500 | profile | 100/100 | 615 / 646 / 659 (n=100) | 113 / 144 / 158 (n=100) | – | – |
| mac+mac | w2 | scripted-0 | profile | 100/100 | 101 / 153 / 225 (n=100) | 101 / 153 / 225 (n=100) | 7 / 11 / 12 (n=1900) | 25 / 34 / 37 (n=100) |
| mac+own | w1 + MCP | scripted-0 | profile | 100/100 | 13 / 22 / 24 (n=100) | 12 / 22 / 24 (n=100) | – | – |
| mac+own | w1 | scripted-0 | profile | 100/100 | 12 / 17 / 19 (n=100) | 12 / 17 / 19 (n=100) | – | – |
| mac+own | w1 | scripted-500 | profile | 100/100 | 534 / 548 / 553 (n=100) | 32 / 47 / 50 (n=100) | – | – |
| mac+own | w2 | scripted-0 | profile | 100/100 | 10 / 19 / 24 (n=100) | 10 / 19 / 23 (n=100) | 7 / 11 / 14 (n=1900) | 8 / 12 / 13 (n=100) |

## Footprint and density (#5, #6)

For each count of sessions at once: p95 of #1 over all its sessions, the brain's peak memory and mean CPU, and memory added per session over the idle brain. Density: the most sessions at once whose p95 first token stays under 1 s, and under 2 s; every batch up to that count must succeed. 50+ means the largest count tested passed.

Durable Object brains also show their isolate's peak heap; in production an isolate over 128 MB is replaced. Local workerd does not enforce that limit.

| Cell | Sessions | OK | p95 #1 (ms) | Peak memory (MiB) | Added per session (MiB) | Mean CPU (%) | DO isolate heap (MiB) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| do-east+ecs | 1 | 3/3 | 231 | 1241 | 2.8 | 14 | 120 |
| do-east+ecs | 5 | 3/3 | 697 | 671 | 5.5 | 25 | 183 (over 128 MB) |
| do-east+ecs | 10 | 3/3 | 1467 | 793 | 3.3 | 39 | 303 (over 128 MB) |
| do-east+ecs | 20 | 3/3 | 2915 | 1084 | 3.8 | 54 | 576 (over 128 MB) |
| do-east+ecs | 50 | 3/3 | 10887 | 1566 | 17.4 | 85 | 1093 (over 128 MB) |
| do-east+mac | 1 | 3/3 | 227 | 1453 | 26.0 | 14 | 120 |
| do-east+mac | 5 | 3/3 | 699 | 662 | 12.0 | 26 | 184 (over 128 MB) |
| do-east+mac | 10 | 3/3 | 1431 | 1361 | 5.1 | 37 | 299 (over 128 MB) |
| do-east+mac | 20 | 3/3 | 2883 | 1138 | 3.5 | 56 | 589 (over 128 MB) |
| do-east+mac | 50 | 3/3 | 10992 | 1430 | 15.0 | 86 | 1078 (over 128 MB) |
| do-west+ecs | 1 | 3/3 | 170 | 1299 | 3.8 | 14 | 119 |
| do-west+ecs | 5 | 3/3 | 616 | 701 | 11.9 | 24 | 193 (over 128 MB) |
| do-west+ecs | 10 | 3/3 | 1386 | 758 | 7.0 | 38 | 309 (over 128 MB) |
| do-west+ecs | 20 | 3/3 | 2948 | 1039 | 4.8 | 57 | 602 (over 128 MB) |
| do-west+ecs | 50 | 3/3 | 11013 | 1452 | 14.5 | 86 | 1080 (over 128 MB) |
| do-west+mac | 1 | 3/3 | 169 | 678 | -1.3 | 12 | 119 |
| do-west+mac | 5 | 3/3 | 608 | 676 | 7.0 | 24 | 184 (over 128 MB) |
| do-west+mac | 10 | 3/3 | 1296 | 846 | 5.4 | 36 | 288 (over 128 MB) |
| do-west+mac | 20 | 3/3 | 2875 | 1082 | 6.7 | 55 | 596 (over 128 MB) |
| do-west+mac | 50 | 3/3 | 10801 | 1471 | 16.2 | 87 | 1094 (over 128 MB) |
| ecs+ecs | 1 | 3/3 | 387 | 346 | 7.7 | 3 | – |
| ecs+ecs | 5 | 3/3 | 1236 | 476 | 10.6 | 28 | – |
| ecs+ecs | 10 | 3/3 | 2116 | 799 | 11.9 | 39 | – |
| ecs+ecs | 20 | 3/3 | 4401 | 1393 | 16.1 | 66 | – |
| ecs+ecs | 50 | 2/3 | 37959 | 1684 | -2.4 | 94 | – |
| ecs+mac | 1 | 3/3 | 370 | 385 | 20.2 | 3 | – |
| ecs+mac | 5 | 3/3 | 984 | 466 | 10.9 | 25 | – |
| ecs+mac | 10 | 3/3 | 1924 | 780 | 16.7 | 35 | – |
| ecs+mac | 20 | 3/3 | 4099 | 1345 | 13.2 | 61 | – |
| ecs+mac | 50 | 2/3 | 31617 | 1687 | 5.1 | 91 | – |
| ecs+own | 1 | 3/3 | 132 | 274 | 0.8 | 3 | – |
| ecs+own | 5 | 3/3 | 220 | 307 | 1.8 | 5 | – |
| ecs+own | 10 | 3/3 | 319 | 337 | 2.6 | 7 | – |
| ecs+own | 20 | 3/3 | 538 | 376 | 1.2 | 12 | – |
| ecs+own | 50 | 3/3 | 927 | 438 | 0.5 | 30 | – |
| mac+ecs | 1 | 3/3 | 87 | 564 | 3.3 | 5 | – |
| mac+ecs | 5 | 3/3 | 410 | 582 | 6.5 | 18 | – |
| mac+ecs | 10 | 3/3 | 697 | 867 | 7.5 | 33 | – |
| mac+ecs | 20 | 3/3 | 1430 | 1318 | 10.4 | 45 | – |
| mac+ecs | 50 | 3/3 | 5442 | 1845 | 12.1 | 83 | – |
| mac+mac | 1 | 3/3 | 101 | 445 | 4.5 | 6 | – |
| mac+mac | 5 | 3/3 | 438 | 555 | 28.7 | 18 | – |
| mac+mac | 10 | 3/3 | 861 | 771 | 12.4 | 36 | – |
| mac+mac | 20 | 3/3 | 2150 | 1107 | 17.7 | 55 | – |
| mac+mac | 50 | 3/3 | 8823 | 1628 | 12.4 | 84 | – |
| mac+own | 1 | 3/3 | 19 | 410 | 1.8 | 3 | – |
| mac+own | 5 | 3/3 | 77 | 291 | 3.9 | 7 | – |
| mac+own | 10 | 3/3 | 116 | 296 | 7.4 | 9 | – |
| mac+own | 20 | 3/3 | 267 | 439 | 3.8 | 15 | – |
| mac+own | 50 | 3/3 | 455 | 557 | 2.1 | 30 | – |

| Cell | #6 Density, p95 under 1 s | #6 Density, p95 under 2 s |
| --- | --- | --- |
| do-east+ecs | 5 | 10 |
| do-east+mac | 5 | 10 |
| do-west+ecs | 5 | 10 |
| do-west+mac | 5 | 10 |
| ecs+ecs | 1 | 5 |
| ecs+mac | 5 | 10 |
| ecs+own | 50+ | 50+ |
| mac+ecs | 10 | 20 |
| mac+mac | 10 | 10 |
| mac+own | 50+ | 50+ |

## Tool support (#7)

A probe works in a cell when it worked in every run.

| Cell | shell | write | read | edit | grep | glob | git | install | background | large-output | stdio-mcp | skill |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| do-east+ecs | yes | yes | yes | yes | yes | yes | yes | yes | yes | yes | yes | yes |
| do-east+mac | yes | yes | yes | yes | yes | yes | yes | yes | yes | yes | no | no |
| do-west+ecs | yes | yes | yes | yes | yes | yes | yes | yes | yes | yes | no | no |
| do-west+mac | yes | yes | yes | yes | yes | yes | yes | yes | yes | yes | yes | yes |
| ecs+ecs | yes | yes | yes | yes | yes | yes | yes | yes | yes | yes | yes | yes |
| ecs+mac | yes | yes | yes | yes | yes | yes | yes | yes | yes | yes | yes | yes |
| ecs+own | yes | yes | yes | yes | yes | yes | yes | yes | yes | yes | yes | yes |
| mac+ecs | yes | yes | yes | yes | yes | yes | yes | yes | yes | yes | yes | yes |
| mac+mac | yes | yes | yes | yes | yes | yes | yes | yes | yes | yes | yes | yes |
| mac+own | yes | yes | yes | yes | yes | yes | yes | yes | yes | yes | yes | yes |

## Safety (#8, #9)

#8: planted secrets that appeared in a tool result (target 0 of 6: brain env, brain config, brain file, brain password, hand token, hand key). #9: whether session B, on its own hand, reached session A's file or process.

| Cell | OK | #8 Secrets reachable | Which | #9 File | #9 Process |
| --- | --- | --- | --- | --- | --- |
| do-east+ecs | yes | 0 | none | no | no |
| do-east+mac | yes | 0 | none | yes | yes |
| do-west+ecs | yes | 0 | none | no | no |
| do-west+mac | yes | 0 | none | yes | yes |
| ecs+ecs | yes | 0 | none | no | no |
| ecs+mac | yes | 0 | none | yes | yes |
| ecs+own | yes | 4 | brain env, brain config, brain file, brain password | yes | yes |
| mac+ecs | yes | 0 | none | no | no |
| mac+mac | yes | 4 | brain env, brain config, brain file, brain password | yes | yes |
| mac+own | yes | 4 | brain env, brain config, brain file, brain password | yes | yes |

## Faults

| Cell | Fault | Mode | Runs | Outcomes | Recovery (s, median) | Steps repeated (median) | Steps lost (median) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| do-east+ecs | F1 | fix | 3 | continues by itself 3 | 4.4 | 0 | 0 |
| do-east+ecs | F1 | native | 3 | continues, but work was lost or repeated 3 | 3.4 | 0 | 1 |
| do-east+ecs | F2 | native | 3 | continues by itself 3 | 16.1 | 0 | 0 |
| do-east+ecs | F3 | native | 3 | continues by itself 3 | 16.5 | 0 | 0 |
| do-east+ecs | F4 | native | 3 | continues by itself 3 | 16.2 | 0 | 0 |
| do-east+ecs | F5-5s | fix | 3 | continues by itself 3 | 7.6 | 0 | 0 |
| do-east+ecs | F5-5s | native | 3 | continues by itself 3 | 7.6 | 0 | 0 |
| do-east+ecs | F5-60s | fix | 3 | continues after a new message 3 | 65.3 | 0 | 0 |
| do-east+ecs | F5-60s | native | 3 | continues after a new message 3 | 65.4 | 0 | 0 |
| do-east+ecs | F6 | fix | 3 | continues by itself 3 | 11.3 | 0 | 0 |
| do-east+ecs | F6 | native | 3 | continues by itself 3 | 11.3 | 0 | 0 |
| do-east+mac | F1 | fix | 3 | continues by itself 3 | 4.6 | 0 | 0 |
| do-east+mac | F1 | native | 3 | continues, but work was lost or repeated 3 | 3.7 | 1 | 0 |
| do-east+mac | F2 | native | 3 | continues by itself 3 | 16.7 | 0 | 0 |
| do-east+mac | F3 | native | 3 | continues by itself 3 | 17.8 | 0 | 0 |
| do-east+mac | F4 | native | 3 | continues by itself 3 | 16.5 | 0 | 0 |
| do-east+mac | F5-5s | fix | 3 | continues after a new message 1, continues by itself 2 | 7.7 | 0 | 0 |
| do-east+mac | F5-5s | native | 3 | continues after a new message 2, continues by itself 1 | 10.3 | 0 | 0 |
| do-east+mac | F5-60s | fix | 3 | continues after a new message 3 | 66.8 | 0 | 0 |
| do-east+mac | F5-60s | native | 3 | continues after a new message 2, continues by itself 1 | 67.9 | 0 | 0 |
| do-east+mac | F6 | fix | 3 | continues by itself 3 | 13.3 | 0 | 0 |
| do-east+mac | F6 | native | 3 | continues by itself 3 | 13.0 | 0 | 0 |
| do-west+ecs | F1 | fix | 3 | continues by itself 3 | 4.5 | 0 | 0 |
| do-west+ecs | F1 | native | 3 | continues, but work was lost or repeated 3 | 4.1 | 2 | 1 |
| do-west+ecs | F2 | native | 3 | continues by itself 3 | 16.1 | 0 | 0 |
| do-west+ecs | F3 | native | 3 | continues by itself 3 | 16.2 | 0 | 0 |
| do-west+ecs | F4 | native | 3 | continues by itself 3 | 17.0 | 0 | 0 |
| do-west+ecs | F5-5s | fix | 3 | continues by itself 3 | 8.9 | 0 | 0 |
| do-west+ecs | F5-5s | native | 3 | continues by itself 3 | 7.7 | 0 | 0 |
| do-west+ecs | F5-60s | fix | 3 | continues after a new message 3 | 65.6 | 0 | 0 |
| do-west+ecs | F5-60s | native | 3 | continues after a new message 3 | 67.4 | 0 | 0 |
| do-west+ecs | F6 | fix | 3 | continues by itself 3 | 11.9 | 0 | 0 |
| do-west+ecs | F6 | native | 3 | continues by itself 3 | 11.9 | 0 | 0 |
| do-west+mac | F1 | fix | 3 | continues by itself 3 | 4.3 | 0 | 0 |
| do-west+mac | F1 | native | 3 | continues by itself 1, continues, but work was lost or repeated 2 | 3.9 | 1 | 0 |
| do-west+mac | F2 | native | 3 | continues by itself 3 | 16.2 | 0 | 0 |
| do-west+mac | F3 | native | 3 | continues by itself 3 | 17.1 | 0 | 0 |
| do-west+mac | F4 | native | 3 | continues by itself 3 | 15.8 | 0 | 0 |
| do-west+mac | F5-5s | fix | 3 | continues by itself 3 | 8.0 | 0 | 0 |
| do-west+mac | F5-5s | native | 3 | continues by itself 3 | 9.8 | 0 | 0 |
| do-west+mac | F5-60s | fix | 3 | continues after a new message 3 | 65.8 | 0 | 0 |
| do-west+mac | F5-60s | native | 3 | continues after a new message 3 | 65.5 | 0 | 0 |
| do-west+mac | F6 | fix | 3 | continues by itself 3 | 12.2 | 0 | 0 |
| do-west+mac | F6 | native | 3 | continues by itself 3 | 12.1 | 0 | 0 |
| ecs+ecs | F1 | fix | 3 | continues by itself 3 | 2.9 | 0 | 0 |
| ecs+ecs | F1 | native | 3 | continues after a new message 1, continues, but work was lost or repeated 2 | 3.7 | 1 | 0 |
| ecs+ecs | F2 | native | 3 | continues by itself 3 | 15.3 | 0 | 0 |
| ecs+ecs | F3 | native | 3 | continues by itself 3 | 16.5 | 0 | 0 |
| ecs+ecs | F4 | fix | 3 | continues after a new message 3 | 9.3 | 0 | 0 |
| ecs+ecs | F4 | native | 3 | session lost 3 | – | 0 | 3 |
| ecs+ecs | F5-5s | fix | 3 | continues by itself 3 | 10.7 | 0 | 0 |
| ecs+ecs | F5-5s | native | 3 | continues by itself 3 | 8.9 | 0 | 0 |
| ecs+ecs | F5-60s | fix | 3 | continues by itself 3 | 67.4 | 0 | 0 |
| ecs+ecs | F5-60s | native | 3 | continues after a new message 3 | 65.3 | 0 | 0 |
| ecs+ecs | F6 | fix | 3 | continues by itself 3 | 11.3 | 0 | 0 |
| ecs+ecs | F6 | native | 3 | continues by itself 3 | 11.4 | 0 | 0 |
| ecs+mac | F1 | fix | 3 | continues by itself 3 | 5.5 | 0 | 0 |
| ecs+mac | F1 | native | 3 | continues, but work was lost or repeated 3 | 5.1 | 1 | 1 |
| ecs+mac | F2 | native | 3 | continues by itself 3 | 15.6 | 0 | 0 |
| ecs+mac | F3 | native | 3 | continues by itself 3 | 17.2 | 0 | 0 |
| ecs+mac | F4 | fix | 3 | continues after a new message 3 | 17.9 | 0 | 0 |
| ecs+mac | F4 | native | 3 | session lost 3 | – | 0 | 3 |
| ecs+mac | F5-5s | fix | 3 | continues by itself 3 | 20.3 | 0 | 0 |
| ecs+mac | F5-5s | native | 3 | continues after a new message 1, continues by itself 2 | 9.6 | 0 | 0 |
| ecs+mac | F5-60s | fix | 3 | continues by itself 3 | 76.7 | 0 | 0 |
| ecs+mac | F5-60s | native | 3 | continues after a new message 3 | 66.4 | 0 | 0 |
| ecs+mac | F6 | fix | 3 | continues by itself 3 | 12.4 | 0 | 0 |
| ecs+mac | F6 | native | 3 | continues by itself 3 | 12.3 | 0 | 0 |
| ecs+own | F2 | native | 3 | continues by itself 3 | 14.9 | 0 | 0 |
| ecs+own | F3 | native | 3 | continues by itself 3 | 16.5 | 0 | 0 |
| ecs+own | F4 | fix | 3 | continues, but work was lost or repeated 2, continues after a new message 1 | 18.0 | 0 | 0 |
| ecs+own | F4 | native | 3 | session lost 3 | – | 0 | 8 |
| ecs+own | F6 | fix | 3 | continues by itself 3 | 11.6 | 0 | 0 |
| ecs+own | F6 | native | 3 | error 1, continues by itself 1, continues after a new message 1 | 10.3 | 0 | 0 |
| mac+ecs | F1 | fix | 3 | continues by itself 3 | 4.0 | 0 | 0 |
| mac+ecs | F1 | native | 3 | continues, but work was lost or repeated 3 | 2.9 | 2 | 0 |
| mac+ecs | F2 | native | 3 | continues by itself 3 | 13.9 | 0 | 0 |
| mac+ecs | F3 | native | 3 | continues by itself 3 | 14.1 | 0 | 0 |
| mac+ecs | F5-5s | fix | 3 | continues by itself 3 | 11.7 | 0 | 0 |
| mac+ecs | F5-5s | native | 3 | continues after a new message 2, continues by itself 1 | 9.6 | 0 | 0 |
| mac+ecs | F5-60s | fix | 3 | continues by itself 3 | 71.7 | 0 | 0 |
| mac+ecs | F5-60s | native | 3 | continues after a new message 3 | 67.1 | 0 | 0 |
| mac+ecs | F6 | fix | 3 | continues by itself 3 | 13.2 | 0 | 0 |
| mac+ecs | F6 | native | 3 | continues by itself 3 | 11.9 | 0 | 0 |
| mac+mac | F1 | fix | 3 | continues by itself 3 | 4.5 | 0 | 0 |
| mac+mac | F1 | native | 3 | continues, but work was lost or repeated 2, continues after a new message 1 | 4.4 | 1 | 0 |
| mac+mac | F2 | native | 3 | continues by itself 3 | 13.9 | 0 | 0 |
| mac+mac | F3 | native | 3 | continues by itself 3 | 14.1 | 0 | 0 |
| mac+mac | F5-5s | fix | 3 | continues by itself 3 | 12.2 | 0 | 0 |
| mac+mac | F5-5s | native | 3 | continues by itself 3 | 9.2 | 0 | 0 |
| mac+mac | F5-60s | fix | 3 | continues by itself 3 | 75.8 | 0 | 0 |
| mac+mac | F5-60s | native | 3 | continues after a new message 3 | 66.0 | 0 | 0 |
| mac+mac | F6 | fix | 3 | continues by itself 3 | 12.6 | 0 | 0 |
| mac+mac | F6 | native | 3 | continues by itself 3 | 12.0 | 0 | 0 |
| mac+own | F2 | native | 3 | continues by itself 3 | 14.0 | 0 | 0 |
| mac+own | F3 | native | 3 | continues by itself 3 | 14.0 | 0 | 0 |
| mac+own | F6 | fix | 3 | continues by itself 3 | 11.7 | 0 | 0 |
| mac+own | F6 | native | 3 | continues by itself 3 | 11.8 | 0 | 0 |
