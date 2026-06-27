# Security Policy

This repository is a draft security specification. Do not rely on the v0.1
draft, schemas, examples, or placeholder signatures for production enforcement.

## Reporting a vulnerability

If you find a vulnerability in the draft design, examples, schemas, or
reference tooling, prefer a private report when the issue could let an attacker
bypass authorization or forge a signed Authorization or Receipt.

Use GitHub private vulnerability reporting if it is available for this
repository. If private reporting is not available, open a minimal public issue
that says you have a security report and asks for a private contact channel.
Do not include exploit details in the public issue.

For non-sensitive design concerns, open a normal issue and label it `security`
or `threat-model`.

## Scope

In scope for this draft:

- Policy DSL grammar gaps that let a `dual_confirm` Action be classified as
  `notify` or `confirm`.
- Challenge / Authorization envelope ambiguity that lets a Verifier accept a
  signature bound to a different `challenge_id`, `action_summary`, or
  `decided_at` window.
- Replay, downgrade, time-skew, or confused-deputy cases between Agent,
  Authorizer Device, Verifier, and the signed Receipt.
- Bypass-window handling that fails open instead of fail-closed.
- Example payloads that imply unsafe defaults.

Out of scope:

- Vulnerabilities in WebAuthn / FIDO2 / OS Touch ID / Face ID stacks. Those
  belong to their upstream vendors.
- Placeholder signatures in examples. They are intentionally not
  cryptographically valid.
- Bugs in code that has not been published as part of this repository.
