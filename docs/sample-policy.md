# DeviceCare Sample Policy v1

This policy is fictional and exists only for the DeviceCare portfolio application. It does not describe any real retailer's policy or establish customer rights. Version: **v1**, defined **2026-12-03**.

These rules specify the intended application behaviour. Eligibility calculations and server-side claim-submission enforcement are implemented and covered by automated policy and database integration tests.

## Business dates and evaluation

- All fictional stores initially use **Asia/Kuala_Lumpur** as their business timezone.
- NestJS derives the evaluation calendar date from a server-owned instant in that timezone. The browser cannot choose the evaluation date or override the policy.
- `purchasedOn` and evaluation dates are calendar dates represented as `YYYY-MM-DD`. Do not shift purchase dates between timezones or treat a calendar day as a fixed number of elapsed hours.
- Eligibility starts on the purchase date. If the evaluation date precedes the purchase date, both return and warranty eligibility are false.
- Audit events retain UTC instants independently of these business-date calculations. See [date and time conventions](data-model.md#date-and-time-conventions).

## Return eligibility

The return window is a server-configured sample setting, initially **14 calendar days**. Configuration validation will require a positive integer. This setting is separate from the purchase's warranty duration.

The last eligible return date is `purchasedOn + returnWindowDays`. The purchase date and last eligible date are both included:

```text
purchasedOn <= evaluationDate <= lastEligibleReturnDate
```

The purchase date is day zero. With the initial setting, this intentionally includes the purchase date plus the following 14 calendar dates.

For a purchase on **2026-12-01**:

| Evaluation date | Return eligible? | Reason                       |
| --------------- | ---------------- | ---------------------------- |
| 2026-11-30      | No               | Before purchase.             |
| 2026-12-01      | Yes              | Purchase date included.      |
| 2026-12-15      | Yes              | Last eligible date included. |
| 2026-12-16      | No               | Return window expired.       |

## Warranty eligibility

Use the purchase record's positive integer `warrantyMonths`. The last eligible warranty date is the purchase date plus that many **calendar months**, with both endpoints included:

```text
purchasedOn <= evaluationDate <= lastEligibleWarrantyDate
```

Calculate the target year and month from the original purchase date, then retain its day where possible. If the target month has fewer days, clamp to its final valid day. Add the complete duration in one calculation rather than repeatedly adding a month, which could accumulate clamping errors. Do not substitute a fixed number of days for a calendar month.

Examples:

- **2027-01-31 + 1 month = 2027-02-28**.
- **2028-01-31 + 1 month = 2028-02-29**.
- **2027-01-31 + 2 months = 2027-03-31**.

For a purchase on **2024-02-29** with a **12-month** warranty:

| Evaluation date | Warranty eligible? | Reason                        |
| --------------- | ------------------ | ----------------------------- |
| 2024-02-28      | No                 | Before purchase.              |
| 2024-02-29      | Yes                | Purchase date included.       |
| 2025-02-28      | Yes                | Clamped anniversary included. |
| 2025-03-01      | No                 | Warranty expired.             |

## Independent checks and human decisions

Return eligibility and warranty eligibility are evaluated separately. Expiration of the return window does not imply expiration of the warranty. For example, a purchase on **2026-12-01** with a 12-month warranty is outside the initial return window on **2026-12-16**, but still within warranty.

An eligible claim type permits submission for assessment, subject to authentication, store permissions, and valid input. Eligibility does not guarantee approval, repair, or replacement. Authorised people record assessment findings and decisions under the [claim workflow](claim-workflow.md) and [permission rules](permissions.md).

The first release does not perform real refunds, payments, or customer-message delivery. AI does not decide eligibility or claim outcomes.

## Implemented verification

Tests must cover the purchase date, last eligible date, following date, evaluation before purchase, configurable return duration, independent return and warranty results, month-end clamping, leap years, multi-month addition, and business midnight in Asia/Kuala_Lumpur. These cases are covered by automated policy tests, and claim submission enforces the configured server-side rules. Eligibility permits assessment; it does not determine a final decision.
