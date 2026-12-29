"""
sandbox_client.py
-----------------
Local code execution engine using subprocess.
Supports Python 3 and Java natively (both installed on this machine).
C++ returns a clear error message (no compiler available).

Public API:
  run_code(language, code, stdin) -> result dict
  normalise_language(lang)        -> canonical language string
"""

import os
import sys
import re
import shutil
import subprocess
import tempfile

# Per-execution wall-clock timeout in seconds
EXEC_TIMEOUT    = 5
COMPILE_TIMEOUT = 30

# ------------------------------------------------------------------
# Language normalisation
# ------------------------------------------------------------------

_LANGUAGE_MAP = {
    "python":  "python3",
    "python3": "python3",
    "py":      "python3",
    "py3":     "python3",
    "java":    "java",
    "c++":     "cpp",
    "cpp":     "cpp",
    "c++17":   "cpp",
    "c++14":   "cpp",
    "c":       "c",
}


def normalise_language(lang: str) -> str:
    return _LANGUAGE_MAP.get(lang.strip().lower(), lang.strip().lower())


# ------------------------------------------------------------------
# Public entry point
# ------------------------------------------------------------------

def run_code(language: str, code: str, stdin: str = "") -> dict:
    """
    Execute `code` locally with the given `stdin`.

    Returns:
        stdout        : str
        stderr        : str
        exit_code     : int
        status        : "success" | "error" | "timeout" | "compile_error"
        compile_output: str
    """
    lang = normalise_language(language)

    if lang == "python3":
        return _run_python(code, stdin)
    elif lang == "java":
        return _run_java(code, stdin)
    elif lang in ("cpp", "c"):
        return _error_result(
            "C++ / C compiler (g++ / clang++) is not installed on this machine. "
            "Please use Python 3 or Java.",
            "compile_error",
        )
    else:
        return _error_result(f"Unsupported language: {language}", "error")


# ------------------------------------------------------------------
# Python 3
# ------------------------------------------------------------------

def _run_python(code: str, stdin: str) -> dict:
    tmp = tempfile.NamedTemporaryFile(
        mode="w", suffix=".py", delete=False, encoding="utf-8"
    )
    tmp.write(code)
    tmp.close()

    try:
        proc = subprocess.run(
            [sys.executable, tmp.name],
            input=stdin,
            capture_output=True,
            text=True,
            timeout=EXEC_TIMEOUT,
        )
        return _from_proc(proc)
    except subprocess.TimeoutExpired:
        return _error_result("Time limit exceeded.", "timeout")
    except Exception as exc:
        return _error_result(str(exc), "error")
    finally:
        _safe_rm(tmp.name)


# ------------------------------------------------------------------
# Java
# ------------------------------------------------------------------

def _run_java(code: str, stdin: str) -> dict:
    # Java requires the filename to match the public class name
    match = re.search(r'\bpublic\s+class\s+(\w+)', code)
    class_name = match.group(1) if match else "Solution"

    tmp_dir = tempfile.mkdtemp()
    src = os.path.join(tmp_dir, f"{class_name}.java")

    try:
        with open(src, "w", encoding="utf-8") as f:
            f.write(code)

        # Compile
        cp = subprocess.run(
            ["javac", src],
            capture_output=True, text=True, timeout=COMPILE_TIMEOUT,
        )
        if cp.returncode != 0:
            msg = cp.stderr or cp.stdout
            return _error_result(msg, "compile_error", compile_output=msg)

        # Run
        rp = subprocess.run(
            ["java", "-cp", tmp_dir, class_name],
            input=stdin,
            capture_output=True, text=True, timeout=EXEC_TIMEOUT,
        )
        return _from_proc(rp)

    except subprocess.TimeoutExpired:
        return _error_result("Time limit exceeded.", "timeout")
    except FileNotFoundError:
        return _error_result("Java (javac/java) not found on PATH.", "compile_error")
    except Exception as exc:
        return _error_result(str(exc), "error")
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)


# ------------------------------------------------------------------
# Helpers
# ------------------------------------------------------------------

def _from_proc(proc: subprocess.CompletedProcess) -> dict:
    stdout = (proc.stdout or "").strip()
    stderr = (proc.stderr or "").strip()
    code   = proc.returncode
    status = "success" if code == 0 else "error"
    return {
        "stdout":         stdout,
        "stderr":         stderr,
        "compile_output": "",
        "exit_code":      code,
        "status":         status,
    }


def _error_result(message: str, status: str = "error",
                  compile_output: str = "") -> dict:
    return {
        "stdout":         "",
        "stderr":         message,
        "compile_output": compile_output or message,
        "exit_code":      -1,
        "status":         status,
    }


def _safe_rm(path: str) -> None:
    try:
        os.remove(path)
    except OSError:
        pass
