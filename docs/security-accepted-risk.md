# Security accepted risk

`pnpm audit` currently reports 32 advisories across 8 packages. Noxil consciously
accepts each of them for now. This document records, per package, the advisory
ids, why the exposure is inherited rather than introduced, the verification
against upstream, and the revisit date.

## Method and standing facts

- Every resolved version listed below is byte-identical to the version in
  upstream openclaw's own lockfile at commit `84fef407b` (verified 2026-12-03
  by direct comparison of the two lockfiles). Noxil inherits this exposure from
  upstream; nothing here was introduced by the Noxil rebrand or by its fresh
  lockfile.
- Advisories closed by the 2026-12-03 override series are not listed. That
  series resolved cross-spawn (`^7.1.0`), ws (`^8.23.0`), undici (`^8.12.2`,
  8 advisories), and joi (`^18.3.1`, GHSA-4528-x5fx-h6hg).
- Remaining fixes follow the dependency-series rules: one bump per commit,
  bounded override ranges, blocking CI green on main before the next bump.

## Backlog bumps (planned; awaiting go-ahead in the dependency series)

### tar 7.5.22 → tar 8

- Advisories (20): GHSA-25mm-r35j-6hgm, GHSA-3wwj-8j6r-q339,
  GHSA-4pf9-5fpx-xmr6, GHSA-6wwr-g865-f46r, GHSA-72fp-85cc-g945,
  GHSA-7c32-79xj-j3jp, GHSA-98v3-7xjr-fg83, GHSA-9hmx-4f52-v64x,
  GHSA-ffhw-4r4q-5cwv, GHSA-gvrf-jx37-rjv5, GHSA-hqgx-p3r3-2cfg,
  GHSA-jmj2-9c5q-vw73, GHSA-mhqm-9wj8-w7r4, GHSA-mpg7-vg3p-wc3m,
  GHSA-p96f-8xj2-g85p, GHSA-ph3c-p786-j4rp, GHSA-qv2w-fc3h-pm27,
  GHSA-rgjp-p5j7-w36x, GHSA-wpwg-r92p-fjjh, GHSA-xm6h-2993-3ch9
- Severity: high/moderate.
- Why accepted: the fix requires tar 8, a major bump; upstream openclaw
  resolves the same 7.5.22 with the same advisories.
- Owner: Noxil devops (dependency series).
- Revisit: when tar 8 gets its go-ahead, otherwise 2026-12-17.

### zod 3.25.76 → zod 4

- Advisory: GHSA-mrhx-c7xc-m3w5 (high; fixed in 4.6.6).
- Why accepted: the fix requires zod 4 for the copy pinned at 3.25.76; upstream
  resolves the same 3.25.76. (A separate dependency path already resolves
  zod 4.6.7 and is not affected.)
- Owner: Noxil devops (dependency series).
- Revisit: when zod 4 gets its go-ahead, otherwise 2026-12-17.

### @azure/msal-node 5.6.0 → msal-node 7

- Advisory: GHSA-xcx6-jx8p-x3h5 (high; vulnerable `>=5.0.0-beta.0 <7.1.0`).
- Why accepted: the fix requires msal-node 7.1.0, a two-major bump; upstream
  resolves the same 5.6.0.
- Owner: Noxil devops (dependency series).
- Revisit: when msal-node 7 gets its go-ahead, otherwise 2026-12-17.

## Inherited only (no bump currently planned; fixed upstream would inherit naturally)

### minimatch 10.2.6

- Advisories: GHSA-c859-jr93-m5j4, GHSA-g3hv-75wg-m249 (moderate; fixed in
  11.0.1+).
- Why accepted: the fix requires minimatch 11, a major bump; upstream resolves
  the same 10.2.6.
- Owner: Noxil devops.
- Revisit: 2026-12-17.

### nodemailer 10.1.0

- Advisories: GHSA-85x2-q946-cp5h, GHSA-8c8m-p3m8-cjg8, GHSA-m943-m63m-w62w
  (moderate; fixed in 10.1.4).
- Why accepted: a patch-level fix exists (10.1.4), but applying it diverges
  from upstream's lock (10.1.0), so it waits for the dependency series.
  (A separate dependency path resolves 10.3.1 and is not affected.)
- Owner: Noxil devops.
- Revisit: 2026-12-17.

### @hono/node-server 2.1.5

- Advisories: GHSA-jpvv-r467-5p4w, GHSA-qv5m-9pm6-hqp3 (moderate; fixed in
  2.1.6).
- Why accepted: a patch-level fix exists (2.1.6), but it diverges from
  upstream's lock (2.1.5); waits for the dependency series.
- Owner: Noxil devops.
- Revisit: 2026-12-17.

### fast-xml-parser 5.11.2

- Advisories: GHSA-474x-hrwr-fgx4 (low), GHSA-7cfw-w2rf-f3jc (moderate;
  vulnerable `<=5.12.0`).
- Why accepted: upstream resolves the same 5.11.2; the moderate fix requires
  5.12.1+, which diverges from upstream's lock.
- Owner: Noxil devops.
- Revisit: 2026-12-17.

### re2js 2.8.6

- Advisory: GHSA-gg6h-894w-4m9c (high; fixed in 2.8.7).
- Why accepted: a patch-level fix exists (2.8.7), but it diverges from
  upstream's lock (2.8.6); waits for the dependency series.
- Owner: Noxil devops.
- Revisit: 2026-12-17.

## Review

Next full review of this list: 2026-12-17, or earlier whenever the dependency
series lands one of the backlog bumps. Regenerate with `pnpm audit --json` on
main and re-verify each resolved version against upstream's current lockfile
before editing entries.
