# Review evaluation

The benchmark uses eight original TypeScript examples with six expected findings. The cases cover an off-by-one retry limit, dynamic code evaluation, discarded errors, an unused import, blocking filesystem I/O, a cross-file missing export, and two clean examples.

Run the repeatable benchmark with `npm run evaluate`. It uses handwritten provider responses, including an intentionally inaccurate line, missed findings and a false positive. The provider-only run uses the same ranked input as the hybrid run. Static-only emits deterministic findings. Hybrid merges the two sources, validates locations and deduplicates findings.

An emitted finding matches one expected finding when the path and category agree and the start line is within one line. Matches are one-to-one. Exact location is the share of matched findings that start on the expected line. Schema compliance counts reports accepted by the report validator. In AI-enabled modes, provider compliance separately counts responses that passed Gemini validation. Latency measures the local pipeline. The harness reuses a single provider call per case for the two AI-enabled variants and attributes that duration to each variant.

## Recorded fixture run

The following results came from a local eight-case run on Node 22.18.0. Mock responses omit token metadata.

| Strategy | Precision | Recall | F1 | True positives | False positives | False negatives | Exact location | Schema compliance | Mean local ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Mock Gemini only | 0.800 | 0.667 | 0.727 | 4 | 1 | 2 | 0.750 | 1.000 | 9.15 |
| Static only | 1.000 | 0.833 | 0.909 | 5 | 0 | 1 | 1.000 | 1.000 | 2.66 |
| Hybrid with mock Gemini | 0.750 | 1.000 | 0.857 | 6 | 2 | 0 | 1.000 | 1.000 | 3.73 |

The hybrid fixture run found all six expected issues. It also retained the incorrect clean-case suggestion and a near-duplicate whose bogus line differed from the static finding. The eight examples are handpicked, and several exercise the rules used by Debugr. These results characterize the fixture and pipeline behavior. They provide no estimate of model accuracy, live latency or token usage.

## Optional live run

Configure `GEMINI_API_KEY` and `GEMINI_MODEL` and run `npm run evaluate -- --live --cases=2`. Increasing the limit allows up to eight cases. AI-enabled variants share the response per case. The integration permits one retry within its deadline, so a live run attempts at most twice the requested case count. The script records provider-reported tokens when available. No live model run was used for the results above.
