# Experiment protocol

[Documentation index](index.md)

The experiment measures models writing, debugging and improving Leek Wars combat strategies under controlled documentation and shared game rules. Preparation limits are optional; unrestricted runs measure final quality alongside the resources each model actually consumed. It measures programming and strategy in this environment, not general coding ability.

This document defines the experimental questions and interpretation limits. See [results](results.md) for implemented aggregations, [configuration](configuration.md) for settings, and the [complete workflow](complete-experiment.md) for a runnable example.

## Runtime and scope

Use LeekScript 4 with the pinned official generator, not the Leek Wars website frontend. Python and JavaScript strategies are possible later extensions; TypeScript is outside scope. The game injects its functions and constants. Native Windows and Linux use Java 25 and Gradle 9.3.1. The unused Linux polyglot binary is excluded from the LeekScript build.

Polyglot per-turn timeouts and LeekScript operation budgets are different limits. The 5-second safeguard and three allowed timeouts concern the optional polyglot path. LeekScript uses entity cores for its operation budget. A whole-process timeout is an infrastructure safeguard, not a loss assigned to a participant. See the [engine audit](engine-audit.md).

## Experimental units

Identify a strategy by exact model, language, repetition, generation and feedback condition. Each repetition starts an independent conversation. Later generations start a fresh conversation from the parent's source checkpoint; earlier history is not sent. Pin engine, game data, compiler, prompts and documents by version and hash.

Declare the team-building mode: shared teams/equipment or participant-selected team size, per-member code and equipment under common level/slot/allowlist rules. Per-member builds may differ. Realistic mode uses pinned official capital allocation rules with components and alteration charge validation; free mode permits raw experimental stats. The offline JSON demos use symmetric 2-vs-2 teams sharing an entry point; the UI defaults to the single-leek Simple duel preset. In shared-team scenarios, a script can choose different roles through the API. Additional scenarios should be reported separately. Deliverables are source folders with a declared entry point, frozen and hashed on submission or at an explicitly configured deadline. Do not manually select the best repetition or repair invalid final code outside the declared policy.

All participants receive the same preparation tools and local documentation. They cannot read competitor folders, provider keys or held-out evaluation seeds. Submitted code needs resource limits and execution isolation. Infrastructure failures follow a recorded retry policy; compilation and strategy runtime errors remain observed outcomes.

## Budgets and usage

Limit model calls, tool calls, preparation tests, elapsed time, cumulative input and billable output tokens, and cost. Publish the budget remaining at each call. Use exact model IDs, supported parameters, dated prices and raw usage receipts. Treat reasoning tokens according to the provider contract to avoid double counting.

Token counts from different tokenizers are not a universal work unit. Report token-budget and equal-cost comparisons separately. Track local infrastructure costs separately from provider API costs. Missing usage or prices stay unknown. Reservations are conservative estimates and cannot guarantee billing across all providers. Unknown remote outcomes must not be retried blindly.

## Match schedule

Separate preparation, feedback and held-out final seeds and scenarios. For every pair, play the same seeds in both positions, including strategies from different repetitions of the same model. Check what swapping sides changes in placement and initiative. Self-matches are separate mirror diagnostics.

With N strategies and S seeds, a ranked round robin in two positions contains `N * (N - 1) * S` matches. Exact deterministic repeats do not add independent information; use distinct seeds/scenarios for evaluation and deliberate repeats for determinism checks.

## Improvement and feedback

After initial strategy, branch each source checkpoint into two paired branches:

- Control: an improvement request without match results.
- Feedback: the same request and budget, plus bounded structured results and logs.

Both retain equal preparation rights. The control track is optional (`improvement_conditions: ["feedback"]`): without it, later rounds cost half the model calls, but the effect of feedback can no longer be separated from the effect of a second attempt. Opponent source code remains hidden in the main condition. A separate disclosure condition could measure that effect later. Freeze every submission before running the next tournament.

Evaluate new strategies against contemporaries, frozen initial strategies and fixed handwritten controls. Use common opponents and scenarios to compare control and feedback; changing contemporary rankings alone do not measure progress. Hold final evaluation seeds out of preparation tools. Report improved strategy costs and cumulative trajectory costs without charging shared initial strategy calls twice in actual experiment totals.

## Analysis

Report matrices, wins/draws/losses, validity, missing submissions, failures and mean score `(wins + 0.5 * draws) / completed matches`. Weight models, conversations and scenarios explicitly. Retain same-model matches in the matrix and identify them in aggregates. Elo is optional; matrices remain necessary when strategies form cycles.

Use independent conversations as the primary resampling unit. Keep paired sides and fixtures together. Hundreds of matches from one script do not replace independent generations. Small pilots produce exploratory estimates, not a stable model ranking. Scores conditional on available completed fights must be separated from submission and compiler-validity rates; predeclare any penalty policy.

Report operation counts, game resource use, elapsed time, errors and limits. CPU and memory measurements require separate instrumentation and controlled hardware; elapsed time is not CPU time. Prefer performance/budget curves and cost/performance frontiers over a single quality/price quotient.

## Pilot and cost control

A technical pilot can start with three models and three conversations each. Nine strategies on ten seeds require 720 ranked matches plus 90 mirrors if enabled. Improvement branches and reference panels add more matches; use the planner. Three conversations per model are insufficient for a definitive ranking. Choose available exact model IDs and authorize paid calls explicitly. Configure a spending limit only when it is part of the intended comparison or cost control.

Keep stable prompt prefixes, verify actual cache usage, index local documents, page logs and bound returned feedback. Cache matches only by source, engine, configuration and seed after validating determinism. Batch APIs help independent calls when supported; tool loops still require multiple orchestration steps.

Sources reviewed on 13 October 2026: [generator](https://github.com/leek-wars/leek-wars-generator), [polyglot guide](https://github.com/leek-wars/leek-wars-generator/blob/master/POLYGLOT_PORTING_GUIDE.md) and [LeekScript](https://github.com/leek-wars/leekscript).

## Interpretation limits

LeekScript is a specialized language, but its documentation and player programs are public. Prior exposure in training data cannot be ruled out. Reading a frozen corpus does not establish that a model learned the language only during this experiment.

Tournament score is relative to the selected opponent pool. Adding, withdrawing or freezing participants changes that pool or the preparation process. Fixed references help compare versions only when their source versions, scenario, seeds and measurement policy are compatible. Reference names are behavioral descriptions, not calibrated skill levels. A cycle of head-to-head wins can coexist with a clear pooled ranking.

A large number of fights improves coverage of the submitted programs. It does not replace independent generations. Feedback and control tracks share an initial parent, later rounds are dependent, and evolutionary descendants share ancestry. Keep these relationships in uncertainty estimates and train/validation splits.

Resource-goal charts answer an observational question: how much recorded preparation was spent by the end of the first successful round? They do not reconstruct the exact time of the first successful strategy or estimate an optimal stopping policy. Selection of thresholds after observing the same runs is exploratory; validate chosen thresholds and participants on fresh data.

Real-time roster changes, retrospective reference tests and reuse are useful during exploration. They must be reported for a confirmatory experiment. Reused submissions are not new independent generations, and the cost of their original creation must not disappear from historical resource comparisons.

The agent harness is part of the treatment. A subscription CLI with its own tools, web access or user configuration is not equivalent to an API participant restricted to the standard local tools. Record the enabled tool policy, parameters, hardware and concurrency rather than attributing every difference to model weights.

Performance here concerns game strategy implementation, debugging and improvement. Its correlation with everyday software tasks is unmeasured. The [project background](https://blog.baptistel.xyz/en/the-ultimate-llm-coding-benchmark) motivates the questions, while measured conclusions require the declared protocol, raw results and independent repetitions.
