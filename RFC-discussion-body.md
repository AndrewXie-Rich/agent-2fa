# RFC: Per-action 2FA for AI agent runtimes — paired Authorizers, signed receipts, fail-closed defaults

> **Target venue:** GitHub Discussion on `AndrewXie-Rich/agent-2fa` (`Ideas` category), cross-posted to AI agent runtime maintainer communities where the conversation already exists.
> **Tone:** community proposal, pre-spec. Not a competitor announcement.
> **Length target:** ~150 lines. Anything longer and it stops being read in one sitting.
> **Companion artifacts:** [Full spec v0.1 draft](spec/protocol-v0.1.md) · [README](README.md) · [60-second demo script](demo-60s.md)

---

## TL;DR

AI agent runtimes today execute destructive actions — `rm -rf`, `DROP TABLE`, `git push --force`, deploys, message sends, fund transfers — without any per-action human authorization layer. A single prompt injection, hallucinated tool call, or context-window mistake is sufficient to produce real harm.

Banks figured this out 20 years ago: per-transaction confirmation, on a *separate* paired device, with a cryptographic proof-of-presence (Touch ID, push, OTP) bound to that device. Neither a keylogged credential nor a compromised primary defeats it on its own. AI agents have nothing like it.

We've drafted a v0.1 spec for the same shape adapted to agent runtimes: a local policy classifies actions into three risk tiers; high-risk actions raise a signed Challenge to paired Authorizer Devices; the human authorizes (or denies) on the second device. Full draft: [protocol-v0.1.md](https://github.com/AndrewXie-Rich/agent-2fa/blob/main/spec/protocol-v0.1.md).

Spec, 4 JSON Schemas, 4 example payloads, a lightweight example-chain verifier, and a 60-second demo script exist today and are CI-validated. A reference Rust CLI + an Authorizer iOS app are the next deliverable.

**What we want from this thread:**

1. Is the three-tier risk model (`notify` / `confirm` / `dual_confirm`) the right floor, or should v0.1 carry more tiers?
2. Specific feedback on three places we're least sure about (listed below).
3. AI agent runtime maintainers willing to be the first 1–3 pilot integrators.

---

## Why we think there is a gap

By mid-2026, AI agents that take actions in the real world — not just generate text — are routine. Claude Code, Cursor, Cline, Continue, Aider, Devin, Manus, Replit Agent, plus a long tail of custom agents, all execute tool calls without per-action human authorization. The dominant safety story is "the agent will probably notice", reinforced by an autonomy slider in the UI.

This is the same shape of risk that consumer banking faced in the early 2000s: a single credential compromise → unbounded transactions. The industry's answer was per-transaction 2FA bound to a separate device. That answer aged well. It still works against keyloggers, against compromised primaries, against social engineering. It is the reason your bank app does not let *anyone* — including you — move money without a Touch ID prompt on your phone.

AI agents have not adopted this primitive. We think they should.

### A concrete failure mode this protocol blocks

Hypothetical (not an observed incident): A developer runs `agent-cli "clean up the test database fixtures"`. The agent reads its tools, browses the schema, finds a table named `test_logs` and another named `prod_logs`. Context-window confusion (or a malicious prompt embedded in a doc the agent fetched) leads the agent to issue `DROP TABLE prod_logs`.

**Today:** the agent's executor takes the call. The database driver returns success. The table is gone. The first signal is a Slack message from production traffic 30 seconds later.

**With v0.1:** the local Action Gate matches `^(DROP|TRUNCATE)\s+` and classifies the action as `confirm`. A signed Challenge is issued to the developer's paired phone. The phone shows `DROP TABLE prod_logs` verbatim. The developer reads it, fails to recognize this as something they asked for, and presses Deny. The Verifier emits a signed Deny receipt; the agent receives the denial and reports back. The table is intact, and there is a cryptographically signed audit record of the attempt.

The mechanism does not depend on the agent noticing anything. The proof-of-presence and the decision both live on a separate device.

---

## What we're proposing

Three data primitives, one runtime contract, and one fixed-shape audit record:

### 1. Policy

A YAML (or JSON) document declaring an ordered list of match rules that map Actions to **Risk Levels**. Three risk tiers in v0.1:

- `notify` — execute silently with a log line; no Challenge.
- `confirm` — Challenge to one Authorizer Device, require an Allow.
- `dual_confirm` — Challenge to two *distinct* Authorizer Devices.

The DSL supports regex matching against textual commands AND structured `tool` + `args` matching for tool-call-shaped actions. Reference templates ship: `personal`, `team`, `strict`.

### 2. Challenge

A signed envelope from the Agent to one or more Authorizer Devices: `challenge_id`, redacted `action`, classified `risk_level`, `agent_pubkey`, `requested_at`, `expires_at`, ed25519 signature. The redacted form of the action is what the human sees on the phone.

### 3. Authorization

A signed envelope from the Authorizer Device back to the Verifier: echoes `challenge_id`, carries `decision` ∈ `{allow, deny, escalate}`, `modality_used` ∈ `{touch_id, face_id, voice_phrase, passphrase, yubikey, apple_watch}`, ed25519 signature. The Verifier rejects Authorizations whose `decided_at` falls outside the Challenge window.

### 4. Runtime contract (the Verifier)

The Verifier is whoever sits between the Agent's intent and the destructive call. In v0.1 this is typically a thin wrapper process (`agent2fa run -- agent-cli ...`); future versions may absorb it into agent runtimes directly. The Verifier:

- Classifies the action via Policy.
- Issues the Challenge.
- Waits for Authorization within the time-box.
- On `allow`, lets the action proceed. On `deny`, returns a denial to the Agent. On `escalate` or timeout, fails closed.
- Emits a signed Receipt in *all* terminal cases — including denial and timeout. Silent denial is not a thing.

### 5. Receipt

Receipts reuse the [Hub Receipt v0.1](https://github.com/AndrewXie-Rich/x-hub-system/blob/main/specs/hub-receipt/v0.1.md) envelope rather than redefining a signed-receipt format. The agent-2fa-specific `claims` object records `risk_level`, final `decision`, per-Authorizer breakdown (including deniers, so the receipt records full quorum response), `modalities_used`, `bypass_active`, and the redacted `action_summary`. Schema: [`receipt-claims.schema.json`](schemas/receipt-claims.schema.json).

---

## What we are explicitly NOT proposing

- **Not WebAuthn.** WebAuthn is per-website 2FA for human-initiated browser flows. The cross-device pairing-and-Challenge shape is different. WebAuthn primitives MAY underlie the device-level `touch_id`/`face_id` proof, but the protocol on the wire is not WebAuthn.
- **Not a replacement for agent runtime safety features.** Risk classifications upstream (LLM refusal, capability scoping, sandboxing) all remain. agent-2fa is the *last* gate, not the only gate.
- **Not "approve once and forget".** The protocol has a `bypass` mechanism that requires a signed, time-bounded entry from an Authorizer — bypass is auditable and never silent. Pure "approve all `git commit` for 7 days" is implementable; pure "approve everything forever" is not, by construction.
- **Not a new identity system.** Pairing is QR-based ed25519. No account directory, no central enrolment authority.
- **Not browser-only.** v0.1 assumes a host process that can wrap or proxy the agent invocation. Browser-only agent runtimes (web extensions, hosted web agents) are a known gap — see open questions.

---

## Where we're least sure (and want pushback)

These are the three places where we want your read before we go further:

### A. Policy DSL granularity ([tracking issue #1](https://github.com/AndrewXie-Rich/agent-2fa/issues/1))

Current spec: rules match on either `command` (regex against textual command) OR `tool` + `args` (structured tool-call form, with substring or recursive equality on `args`). The two are mutually exclusive per rule.

Is this the right floor? Should v0.1 also define a normative AST form for `command` matching, so policies portably classify shell pipelines without false negatives via quoting / variable expansion? Today the regex is a guardrail, not a parser. Strong opinions welcome.

### B. Action representation for structured tool calls ([tracking issue #2](https://github.com/AndrewXie-Rich/agent-2fa/issues/2))

Current spec: structured tool calls are matched by `tool` identifier + `args` shape. The Challenge displays a redacted `action_summary` string derived by the Verifier.

The honest open question: who normalizes `tool` identifiers across agent runtimes? `filesystem.delete`, `fs:delete`, `mcp:filesystem:delete` could all refer to the same effect. A registry of canonical tool identifiers is the lazy answer; we're not sure that's the right answer for v0.1. Should v0.1 normatively define a small set of well-known tool identifiers (`filesystem.delete`, `shell.exec`, `network.fetch`, `secret.read`) with deprecation paths for anything else?

### C. Latency target for the `confirm` flow ([tracking issue #3](https://github.com/AndrewXie-Rich/agent-2fa/issues/3))

Current spec: Challenge `expires_at` is policy-defined. Reference templates set 30 seconds. There is no normative target.

The honest open question: 30 seconds is fast enough that Authorizer fatigue stays low; long enough that someone can pull out their phone. But during cold-cache LAN discovery, mDNS can take 1–3 seconds and the user perceives the round-trip as slow. Should v0.1 normatively recommend a Challenge window AND a separate fast-path budget for paired devices already on a hot LAN? Or should we leave both as policy concerns and only define lower/upper bounds?

Other open issues (full list in spec §16): offline / no-LAN behavior; structured action redaction grammar; IDE-integrated UX where the IDE itself is the Authorizer Device; quorum semantics under partial responses (1-of-2 allow + 1-of-2 not-yet-responded vs strict 2-of-2).

---

## What "v0.1 ships" looks like

If this RFC gets a "go ahead and develop further" signal:

- **Weeks 1–2:** incorporate RFC feedback, tighten DSL edge cases, and publish a v0.1.1 draft.
- **Weeks 3–4:** ship a minimal `agent2fa-cli` Rust binary that proves policy classification, Challenge issuance over LAN, paired-Authorizer round-trip via a minimal iOS Authorizer app, and signed Receipt emission end to end.
- **Weeks 5–6:** recruit 1–3 pilot agent runtime maintainers and ship integration recipes (Claude Code wrapping, Cursor wrapping, generic stdio wrapping). Pilot integrators get final say on §A/§B/§C choices.
- **Week 7:** open the formal v0.1 → v0.2 issue set in the public spec repo.

If this RFC gets a "fold into agent runtime X" signal — meaning a runtime maintainer wants to absorb this directly rather than as an external wrapper — we'll redirect. We care about the primitive existing, not about who ships it.

---

## What we're asking from this thread

In rough order of value:

1. **Push back on the three "least sure" sections (A, B, C).** Strong opinions welcome, especially "you're solving the wrong layer" arguments.
2. **AI agent runtime maintainers** — would your runtime accept a wrapped invocation in v0.1, or do you need integrated support before you'll trial this? Costs us ~weeks of work either way; matters for v0.1 vs v0.2 scoping.
3. **Pointers to prior work we missed.** WebAuthn and per-transaction banking confirmations are referenced; if there's adjacent prior art for cross-device authorization in agent-shaped systems, we want to know before we re-invent it.
4. **Incident reports.** If you've seen AI-agent-related incidents — public, private, or near-misses — where per-action 2FA would have changed the outcome, hearing about them helps prioritize v0.2's hardening order.
5. **Yes/no signals on the three-tier model.** Even a thumbs vote would help us decide whether v0.1 should ship more tiers from day one.

---

## About us

A reference implementation is being developed separately in X-Hub-System (a self-hosted AI agent governance plane) as its mobile-confirmation-latch subsystem. We extracted the spec because the underlying primitive — paired Authorizer, per-action Challenge, signed Receipt — is independently useful regardless of whether anyone uses X-Hub.

We are a small project — a solo maintainer plus a handful of reviewers. We mention this because it directly bounds what we can do alone: write the spec, ship a reference Rust CLI + minimal iOS Authorizer on macOS and Linux, integrate with 1–3 pilot agent runtimes. We cannot ship integrated support across every IDE simultaneously.

That bound is exactly why we're posting this here: if integrated support inside agent runtimes is what people actually want, we'd rather know now than after a year of solo work on a wrapper.

---

## TL;DR (again, because long threads need it twice)

- We drafted a spec for per-action 2FA in AI agent runtimes. ([Full v0.1 draft.](https://github.com/AndrewXie-Rich/agent-2fa/blob/main/spec/protocol-v0.1.md))
- Three risk tiers (`notify` / `confirm` / `dual_confirm`), paired Authorizer Devices, signed Receipts using the Hub Receipt v0.1 envelope.
- We want your pushback on three specific decisions (Policy DSL granularity, structured action representation, latency target) and pilot integrators from the agent runtime maintainer community.
- If this should fold into a specific agent runtime, please say so — we care about the primitive, not the badge.

Thanks for reading. Comments here and suggestions on the spec repo issues all welcome.
