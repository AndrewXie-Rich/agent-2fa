#!/usr/bin/env node
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const examplesDir = path.join(root, "schemas", "examples");

function readExample(name) {
  const file = path.join(examplesDir, `${name}.example.json`);
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

function expectPattern(value, pattern, label) {
  assert(typeof value === "string", `${label} must be a string`);
  assert(pattern.test(value), `${label} has unexpected shape: ${value}`);
}

const challengeIdPattern = /^chg-[a-f0-9]{6,32}$/;
const ed25519KeyPattern = /^ed25519:[a-z2-7]{52}$/;
const ed25519SignaturePattern = /^ed25519:[A-Za-z0-9+/]+={0,2}$/;
const agentOrAuthorizerIdPattern = /^[a-z][a-z0-9-]{0,63}$/;
const riskLevels = new Set(["notify", "confirm", "dual_confirm"]);
const modalitySet = new Set([
  "touch_id",
  "face_id",
  "voice_phrase",
  "passphrase",
  "yubikey",
  "apple_watch",
]);

function classifyAction(policy, action) {
  for (const rule of policy.rules) {
    const m = rule.match;
    if (m.command !== undefined && action.command !== undefined) {
      if (new RegExp(m.command).test(action.command)) {
        return rule.risk;
      }
    } else if (m.tool !== undefined && action.tool !== undefined) {
      if (m.tool === action.tool) {
        return rule.risk;
      }
    }
  }
  return policy.default;
}

function main() {
  const challenge = readExample("challenge");
  const authorization = readExample("authorization");
  const policy = readExample("policy");
  const receiptClaims = readExample("receipt-claims");

  expectPattern(challenge.challenge_id, challengeIdPattern, "challenge.challenge_id");
  expectPattern(challenge.agent_id, agentOrAuthorizerIdPattern, "challenge.agent_id");
  expectPattern(challenge.agent_pubkey, ed25519KeyPattern, "challenge.agent_pubkey");
  expectPattern(challenge.signature, ed25519SignaturePattern, "challenge.signature");
  assert(riskLevels.has(challenge.risk_level), `challenge.risk_level invalid: ${challenge.risk_level}`);

  expectPattern(authorization.challenge_id, challengeIdPattern, "authorization.challenge_id");
  expectPattern(authorization.authorizer_id, agentOrAuthorizerIdPattern, "authorization.authorizer_id");
  expectPattern(authorization.authorizer_pubkey, ed25519KeyPattern, "authorization.authorizer_pubkey");
  expectPattern(authorization.signature, ed25519SignaturePattern, "authorization.signature");
  assert(modalitySet.has(authorization.modality_used), `authorization.modality_used invalid: ${authorization.modality_used}`);

  assert(
    authorization.challenge_id === challenge.challenge_id,
    "authorization.challenge_id must echo challenge.challenge_id"
  );

  const challengeRequested = Date.parse(challenge.requested_at);
  const challengeExpires = Date.parse(challenge.expires_at);
  const authorizationDecided = Date.parse(authorization.decided_at);
  assert(
    Number.isFinite(challengeRequested) && Number.isFinite(challengeExpires),
    "challenge timestamps must be parseable"
  );
  assert(
    challengeExpires > challengeRequested,
    "challenge.expires_at must be after challenge.requested_at"
  );
  assert(
    authorizationDecided >= challengeRequested && authorizationDecided <= challengeExpires,
    "authorization.decided_at must be within challenge [requested_at, expires_at]"
  );

  assert(riskLevels.has(policy.default), `policy.default invalid: ${policy.default}`);
  const classified = classifyAction(policy, challenge.action);
  assert(
    classified === challenge.risk_level,
    `policy classification (${classified}) does not match challenge.risk_level (${challenge.risk_level})`
  );

  assert(
    riskLevels.has(receiptClaims.risk_level),
    `receipt-claims.risk_level invalid: ${receiptClaims.risk_level}`
  );
  assert(
    receiptClaims.risk_level === challenge.risk_level,
    "receipt-claims.risk_level must match challenge.risk_level"
  );

  assert(
    typeof challenge.action.command === "string"
      ? receiptClaims.action_summary === challenge.action.command
      : true,
    "receipt-claims.action_summary must equal challenge.action.command when command form is used"
  );

  assert(Array.isArray(receiptClaims.authorizers), "receipt-claims.authorizers must be an array");
  const matchingAuthorizer = receiptClaims.authorizers.find(
    (a) => a.authorizer_id === authorization.authorizer_id
  );
  assert(
    matchingAuthorizer !== undefined,
    `receipt-claims.authorizers must include authorizer_id ${authorization.authorizer_id}`
  );
  assert(
    matchingAuthorizer.authorizer_pubkey === authorization.authorizer_pubkey,
    "receipt-claims authorizer pubkey must match authorization.authorizer_pubkey"
  );
  assert(
    matchingAuthorizer.modality_used === authorization.modality_used,
    "receipt-claims authorizer modality_used must match authorization.modality_used"
  );
  assert(
    matchingAuthorizer.decision === authorization.decision,
    "receipt-claims authorizer decision must match authorization.decision"
  );

  assert(
    receiptClaims.modalities_used.includes(authorization.modality_used),
    "receipt-claims.modalities_used must include the modality used by the authorization"
  );
  for (const m of receiptClaims.modalities_used) {
    assert(modalitySet.has(m), `receipt-claims.modalities_used contains invalid modality: ${m}`);
  }

  if (receiptClaims.bypass_active === true) {
    assert(
      typeof receiptClaims.bypass_entry_hash === "string",
      "receipt-claims.bypass_entry_hash required when bypass_active is true"
    );
  }

  const granted = Date.parse(receiptClaims.granted_at);
  const expires = Date.parse(receiptClaims.expires_at);
  assert(Number.isFinite(granted) && Number.isFinite(expires), "receipt-claims timestamps must parse");
  assert(expires > granted, "receipt-claims.expires_at must be after granted_at");

  console.log("PASS example chain: policy -> challenge -> authorization -> receipt-claims");
}

try {
  main();
} catch (error) {
  console.error(`FAIL example chain: ${error.message}`);
  process.exit(1);
}
