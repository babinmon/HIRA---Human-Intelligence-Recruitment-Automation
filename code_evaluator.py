"""
code_evaluator.py
-----------------
Runs a candidate's code against hidden test cases via the sandbox.

Optimisations to reduce sandbox API calls:
  - Early abort on COMPILE_ERROR (first test fails to compile → skip rest,
    the same code will fail on every other test too).
  - Early abort on RATE_LIMITED (API quota exhausted → stop immediately
    rather than accumulating more 429s).
  - test_cases list is capped at MAX_TEST_CASES to stay within API limits.

Hidden test data (input / expected / actual output) is intentionally
excluded from the returned result dict.

Public API:
  evaluate_code(language, candidate_code, test_cases) -> evaluation dict
"""

from sandbox_client import run_code

# Cap the number of hidden tests executed per submission.
# At 1.5s/call + retries, 6 tests ≈ 9-15s, well within rate limits.
MAX_TEST_CASES = 6


def evaluate_code(
    language: str,
    candidate_code: str,
    test_cases: list,
) -> dict:
    """
    Execute candidate_code against hidden test cases (capped at MAX_TEST_CASES).

    Returns
    -------
    {
        "total":             int,
        "passed":            int,
        "failed":            int,
        "score":             float,
        "has_compile_error": bool,
        "has_runtime_error": bool,
        "has_timeout":       bool,
        "has_rate_limit":    bool,
        "results": [{"test_case": int, "status": str}, ...]
    }
    Status values: PASS | WRONG_ANSWER | COMPILE_ERROR | RUNTIME_ERROR
                   | TIMEOUT | RATE_LIMITED
    """
    # Limit how many tests we run to avoid burning the API quota
    capped = test_cases[:MAX_TEST_CASES]
    total  = len(capped)

    passed            = 0
    has_compile_error = False
    has_runtime_error = False
    has_timeout       = False
    has_rate_limit    = False
    results           = []
    aborted           = False   # set True when we stop early

    for i, test_case in enumerate(capped, start=1):
        test_input      = test_case.get("input", "")
        expected_output = str(test_case.get("expected_output", "")).strip()

        sandbox_result = run_code(
            language=language,
            code=candidate_code,
            stdin=test_input,
        )

        actual_output  = sandbox_result.get("stdout", "").strip()
        stderr         = sandbox_result.get("stderr", "").strip()
        compile_output = sandbox_result.get("compile_output", "").strip()
        status_raw     = sandbox_result.get("status", "success")

        # ── Classify ──────────────────────────────────────────
        if status_raw == "rate_limited":
            status         = "RATE_LIMITED"
            has_rate_limit = True
            results.append({"test_case": i, "status": status})
            # Stop immediately — no point making more calls
            aborted = True
            # Fill remaining tests as RATE_LIMITED too
            for j in range(i + 1, total + 1):
                results.append({"test_case": j, "status": "RATE_LIMITED"})
            break

        elif status_raw == "compile_error" or (compile_output and not actual_output):
            status            = "COMPILE_ERROR"
            has_compile_error = True
            results.append({"test_case": i, "status": status})
            # Abort — same code will fail on every remaining test
            aborted = True
            for j in range(i + 1, total + 1):
                results.append({"test_case": j, "status": "COMPILE_ERROR"})
            break

        elif status_raw == "timeout":
            status      = "TIMEOUT"
            has_timeout = True

        elif status_raw == "error" or (stderr and not actual_output):
            status            = "RUNTIME_ERROR"
            has_runtime_error = True

        elif actual_output == expected_output:
            status = "PASS"
            passed += 1

        else:
            status = "WRONG_ANSWER"

        results.append({"test_case": i, "status": status})

    score = round((passed / total) * 100, 2) if total > 0 else 0.0

    return {
        "total":             total,
        "passed":            passed,
        "failed":            total - passed,
        "score":             score,
        "has_compile_error": has_compile_error,
        "has_runtime_error": has_runtime_error,
        "has_timeout":       has_timeout,
        "has_rate_limit":    has_rate_limit,
        "results":           results,
    }
