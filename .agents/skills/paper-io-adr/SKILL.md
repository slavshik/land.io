---
name: paper-io-adr
description: Guide and runbook for creating Architecture Decision Records (ADRs) in Paper.io. Use when a change requires an ADR according to the 6 repository triggers.
---

# Paper.io ADR Workflow

Architecture Decision Records (ADRs) capture architectural context, decisions, and consequences.

## When an ADR is Required

An ADR is **mandatory** if your change does ANY of the following:
1. Adds or changes a build flag, environment variable, or bundler/tool setting;
2. Introduces a convention other agents must follow (e.g. implementation conventions or gameplay invariants);
3. Changes what ships to production or how it is built, tested, or deployed;
4. Changes gameplay rules, balance, bot behavior, or the sim/render contract;
5. Reverses, amends, or works around an accepted ADR;
6. Chooses between alternatives someone could reasonably revisit.

*Exemption:* Routine wording and agent-rule tweaks do not need a new ADR.

## ADR Creation Procedure

1. **Find Next ADR Number**:
   Look at `docs/adr/README.md` or list `docs/adr/` to find the highest number (e.g. `0076`), and use the next number (`0077`).

2. **File Format & Path**:
   Path: `docs/adr/00XX-<kebab-case-title>.md`
   Format: Standard Nygard format:
   ```markdown
   # XX. <Imperative / Descriptive Title>

   Date: YYYY-MM-DD

   ## Status

   Accepted

   ## Context

   <What problem or situation was being addressed? Mention rationale, constraints, and why existing code or ADRs were insufficient.>

   ## Decision

   <What was decided and implemented? Clear bullet points on the solution.>

   ## Consequences

   <What becomes easier or harder? Any trade-offs, follow-ups, or constraints introduced?>
   ```

3. **Update Table of Contents**:
   Add the entry to `docs/adr/README.md`:
   ```markdown
   * [XX. Title](00XX-title.md)
   ```
   Or run `adr generate toc > docs/adr/README.md` if `adr-tools` is available.

4. **Update docs/STATUS.md**:
   Add a short entry summarizing what was done and which checks ran, linking the ADR:
   ```markdown
   ## YYYY-MM-DD — Title

   - [x] Short summary of change ([ADR XX](adr/00XX-title.md)); passed checks...
   ```

5. **Commit Discipline**:
   Commit the ADR, index entry, and code changes **in the same Git commit**.
