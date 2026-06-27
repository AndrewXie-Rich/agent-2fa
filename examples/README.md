# Example Chain

The example payloads show the minimum confirmation chain that a Verifier sees
for a single `confirm`-tier Action under agent-2fa v0.1:

1. `schemas/examples/policy.example.json`
   Declares the action-classification policy. In this example, an Action whose
   command matches `^(DROP|TRUNCATE)\s+` is classified as `confirm`.
2. `schemas/examples/challenge.example.json`
   The Agent emits a Challenge for `DROP TABLE prod_logs`. The challenge
   echoes the classified `risk_level` and is signed by the Agent.
3. `schemas/examples/authorization.example.json`
   The paired Authorizer Device (`alice-iphone`) replies `allow` using
   `touch_id`, with `decided_at` inside the Challenge window. Signed by the
   Authorizer's ed25519 key.
4. `schemas/examples/receipt-claims.example.json`
   The agent-2fa-specific `claims` object embedded inside the Hub Receipt v0.1
   envelope. Records the final `decision`, the per-Authorizer record, the
   modalities used, the bypass state, and the redacted `action_summary`.

The Hub Receipt envelope itself (`receipt_id`, `issued_at`, `issuer_key_id`,
`subject`, `signature`) is defined separately — see
[hub-receipt v0.1](https://github.com/AndrewXie-Rich/x-hub-system/blob/main/specs/hub-receipt/v0.1.md).
This repository does not redefine it.

All signatures in the examples are placeholders. They are shaped like ed25519
signatures so schema validation and UI flows can be tested, but they are not
cryptographically valid and must never be accepted by a production Verifier.

Run the lightweight consistency check:

```bash
node scripts/verify_examples.js --example
```

The script checks cross-file consistency for the example chain:

- `challenge_id` threads through challenge and authorization.
- `risk_level` threads through challenge and receipt claims, and matches the
  policy classification of `challenge.action`.
- `authorizer_id`, `authorizer_pubkey`, `modality_used`, and `decision` thread
  through authorization and the matching entry in `receipt-claims.authorizers`.
- `modalities_used` includes the modality the authorization used.
- `granted_at` / `expires_at` timestamps are coherent.
- `decided_at` is inside the Challenge's `[requested_at, expires_at]` window.
- Placeholder identifiers and signatures have the expected structure.

This is not a cryptographic verifier. It is a guardrail that keeps the examples
coherent while the v0.1 draft evolves.
