# Reviewer checklist

## Reproducibility

- [ ] Install dependencies with npm ci --ignore-scripts.
- [ ] Run npm run review; overall exit code is 0.
- [ ] Read REVIEW_RESULTS.md and note its evidence ID.
- [ ] Healthy scenario passes both providers and six configured routes.
- [ ] Schema-drift scenario fails and reports removed response fields.
- [ ] Start npm run platform and inspect http://127.0.0.1:4173.
- [ ] Inspect a previous run and return to the newest run using Refresh.
- [ ] Inspect /metrics and the Event stream panel.

## API review

- [ ] Identify the correct API product before configuring live mode.
- [ ] Check the assumptions in API_CONTRACT_REVIEW.md.
- [ ] Confirm token identity and input/output amount units.
- [ ] Confirm optional fields and error-code handling.
- [ ] Confirm allowed monitoring rate and retry behavior.
- [ ] Record findings in FEEDBACK.md with sanitized examples.

## Scope of this review

All included evidence is synthetic. Live checks are optional and should use the
host, source attribution and call limits agreed with the SWFT team. The project
does not submit orders or wallet transactions. Passing the demo is not evidence
of production compatibility.
