ALTER TABLE "OutboxRetryRequest"
ADD CONSTRAINT "OutboxRetryRequest_attemptCount_nonnegative"
CHECK ("attemptCount" >= 0),
ADD CONSTRAINT "OutboxRetryRequest_previousLimit_valid"
CHECK (
  "previousAttemptLimit" >= 1
  AND "previousAttemptLimit" >= "attemptCount"
),
ADD CONSTRAINT "OutboxRetryRequest_grants_one_attempt"
CHECK (
  "grantedAttemptLimit"::bigint = "attemptCount"::bigint + 1
);