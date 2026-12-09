# Requirements Review Checklist · Ordering boundaries

Reviewers own the markers. This checklist tracks quality of the requirement statements. Test execution is recorded separately.

## Eligibility and ownership

- [ ] CHK001 Is cutoff inclusive/exclusive, with timezone and status observable? [Spec FR-001, AC-02]
- [ ] CHK002 Is non-owner disclosure equivalent to missing, for both create and read? [Spec FR-003, AC-10]
- [ ] CHK003 Does the scope distinguish order_own from staff management and identify legacy compatibility? [Spec AC-11]

## Money and consistency

- [ ] CHK004 Are quantity, int32 price, zero, max, VND and snapshot source explicit? [Spec FR-004–FR-005]
- [ ] CHK005 Does replay define same/different payload, state changes and unknown response recovery? [Spec FR-006–FR-007]
- [ ] CHK006 Are real DB concurrency and browser verification separated from fake evidence? [Plan, Test Matrix]
- [ ] CHK007 Does the scope preserve H02/H12, booking total and payment state? [Spec FR-010]
