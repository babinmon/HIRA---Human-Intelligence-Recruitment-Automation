"""
test_validator.py
-----------------
Validates Qwen-generated test cases structurally — no reference solution
or sandbox execution required.

Each test case from test_generator already contains:
  { "type": ..., "input": "...", "expected_output": "..." }

Validation checks:
  1. Must be a dict with 'input' and 'expected_output' string fields.
  2. Input must be non-empty.
  3. Expected output must be non-empty.
  4. Optionally: first token of input must be a valid integer (lenient check).

Public API:
  validate_test_cases(test_cases)               -> (valid, invalid)
  save_valid_tests(valid_tests, filepath)
  load_valid_tests(filepath)
"""

import os
import json


# ------------------------------------------------------------------
# Core validation
# ------------------------------------------------------------------

def validate_test_cases(test_cases: list) -> tuple[list, list]:
    """
    Filter a list of Qwen-generated test cases.

    Returns
    -------
    (valid_tests, invalid_tests)

    valid_tests   : list of dicts that passed all checks
    invalid_tests : list of { index, reason } dicts
    """
    valid_tests   = []
    invalid_tests = []

    for index, tc in enumerate(test_cases):

        # ── structural checks ──────────────────────────────────
        if not isinstance(tc, dict):
            invalid_tests.append({"index": index, "reason": "Not a dict."})
            continue

        test_input = tc.get("input", "")
        expected   = tc.get("expected_output", "")

        if not isinstance(test_input, str) or not test_input.strip():
            invalid_tests.append({
                "index":  index,
                "reason": "'input' is missing or empty.",
            })
            continue

        if not isinstance(expected, str) or not expected.strip():
            invalid_tests.append({
                "index":  index,
                "reason": "'expected_output' is missing or empty.",
            })
            continue

        # ── normalise whitespace on expected output ────────────
        normalised = "\n".join(
            line.rstrip() for line in expected.strip().splitlines()
        )
        validated_entry = dict(tc)
        validated_entry["expected_output"] = normalised

        if "type" not in validated_entry:
            validated_entry["type"] = "generated"

        valid_tests.append(validated_entry)

    return valid_tests, invalid_tests


# ------------------------------------------------------------------
# Persistence helpers
# ------------------------------------------------------------------

def save_valid_tests(
    valid_tests: list,
    filepath: str = "data/valid_tests.json",
) -> None:
    os.makedirs(os.path.dirname(filepath), exist_ok=True)
    with open(filepath, "w", encoding="utf-8") as fh:
        json.dump(valid_tests, fh, indent=4)


def load_valid_tests(
    filepath: str = "data/valid_tests.json",
) -> list:
    with open(filepath, "r", encoding="utf-8") as fh:
        return json.load(fh)


# ------------------------------------------------------------------
# CLI smoke-test
# ------------------------------------------------------------------

if __name__ == "__main__":
    import sys

    GENERATED = "data/generated_tests.json"

    if not os.path.exists(GENERATED):
        print("No generated_tests.json found — run test_generator.py first.")
        sys.exit(1)

    with open(GENERATED, "r", encoding="utf-8") as fh:
        cases = json.load(fh)

    valid, invalid = validate_test_cases(cases)

    print(f"Valid:   {len(valid)}")
    print(f"Invalid: {len(invalid)}")

    for iv in invalid:
        print(f"  Test {iv['index'] + 1}: {iv['reason']}")

    save_valid_tests(valid)
    print("Saved → data/valid_tests.json")
