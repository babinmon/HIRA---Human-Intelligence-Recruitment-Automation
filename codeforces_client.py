"""
codeforces_client.py
--------------------
Handles all communication with the Codeforces API and website.

Public API:
  get_problems()                        -> list of problem dicts from CF API
  get_problem_statement(contest_id, index) -> parsed problem statement dict
  difficulty_to_rating_range(difficulty)   -> (min_rating, max_rating) tuple
"""

import re
import html
import requests
from bs4 import BeautifulSoup


# ------------------------------------------------------------------
# Difficulty → rating mapping
# Easy   : 800 – 1300
# Medium : 1400 – 2000
# Hard   : 2100 – 3500
# ------------------------------------------------------------------

DIFFICULTY_RANGES = {
    "easy":   (800,  1300),
    "medium": (1400, 2000),
    "hard":   (2100, 3500),
}


def difficulty_to_rating_range(difficulty: str):
    """Return (min_rating, max_rating) for a given difficulty label."""
    key = difficulty.strip().lower()
    if key not in DIFFICULTY_RANGES:
        raise ValueError(
            f"Unknown difficulty '{difficulty}'. "
            f"Choose from: {list(DIFFICULTY_RANGES.keys())}"
        )
    return DIFFICULTY_RANGES[key]


# ------------------------------------------------------------------
# Text cleaning helpers
# ------------------------------------------------------------------

def clean_text(text: str) -> str:
    """Strip HTML entities, LaTeX markers, and normalise whitespace."""
    text = html.unescape(text)

    # Remove Codeforces $$$ LaTeX delimiters
    text = text.replace("$$$", "")

    # Common LaTeX → ASCII replacements
    latex_map = {
        r"\cdot":   "*",
        r"\times":  "*",
        r"\le":     "<=",
        r"\ge":     ">=",
        r"\neq":    "!=",
        r"\ldots":  "...",
        r"\dots":   "...",
        r"\,":      " ",
        r"\;":      " ",
        r"\!":      "",
        r"\n":      "\n",
    }
    for latex, replacement in latex_map.items():
        text = text.replace(latex, replacement)

    # Remove repeated spaces / tabs (but preserve newlines)
    text = re.sub(r"[ \t]+", " ", text)

    # Collapse 3+ blank lines → 2
    text = re.sub(r"\n\s*\n\s*\n+", "\n\n", text)

    # Remove duplicated section headers that BeautifulSoup sometimes produces
    text = re.sub(r"\bInput\s+Input\b",   "Input",   text, flags=re.IGNORECASE)
    text = re.sub(r"\bOutput\s+Output\b", "Output",  text, flags=re.IGNORECASE)

    return text.strip()


# ------------------------------------------------------------------
# Codeforces problemset API
# ------------------------------------------------------------------

def get_problems() -> list:
    """
    Fetch the full Codeforces problemset via the public API.
    Returns a list of problem dicts (contestId, index, name, rating, tags, …).
    Raises on network or API errors.
    """
    url = "https://codeforces.com/api/problemset.problems"
    try:
        response = requests.get(url, timeout=15)
        response.raise_for_status()
        data = response.json()
    except requests.RequestException as exc:
        raise RuntimeError(f"Failed to fetch Codeforces problems: {exc}") from exc

    if data.get("status") != "OK":
        raise RuntimeError(
            f"Codeforces API error: {data.get('comment', 'unknown error')}"
        )

    return data["result"]["problems"]


# ------------------------------------------------------------------
# Problem statement scraper
# ------------------------------------------------------------------

def get_problem_statement(contest_id: int, index: str) -> dict | None:
    """
    Scrape the full problem statement from the Codeforces problem page.

    Returns a dict with keys:
        title, description, input, output, examples, url, contest_id, index
    Returns None if the problem page cannot be parsed.
    """
    url = f"https://codeforces.com/problemset/problem/{contest_id}/{index}"

    try:
        response = requests.get(url, timeout=15)
        response.raise_for_status()
    except requests.RequestException as exc:
        raise RuntimeError(
            f"Failed to fetch problem {contest_id}{index}: {exc}"
        ) from exc

    soup = BeautifulSoup(response.text, "html.parser")
    problem = soup.find("div", class_="problem-statement")

    if problem is None:
        return None

    # ---- Title ---------------------------------------------------
    title_tag = problem.find("div", class_="title")
    title = title_tag.get_text(" ", strip=True) if title_tag else ""

    # ---- Description (everything between header and input spec) --
    header = problem.find("div", class_="header")
    description_parts = []

    if header:
        current = header.find_next_sibling()
        while current:
            classes = current.get("class", [])
            if current.name == "div" and any(
                c in classes
                for c in ("input-specification", "output-specification",
                          "sample-tests", "note", "input", "output")
            ):
                break
            if current.name:
                text = current.get_text(" ", strip=True)
                if text:
                    description_parts.append(text)
            current = current.find_next_sibling()

    description = clean_text("\n".join(description_parts))

    # ---- Input specification ------------------------------------
    input_spec = (
        problem.find("div", class_="input-specification")
        or problem.find("div", class_="input")
    )
    input_text = clean_text(input_spec.get_text("\n", strip=True)) if input_spec else ""

    # ---- Output specification -----------------------------------
    output_spec = (
        problem.find("div", class_="output-specification")
        or problem.find("div", class_="output")
    )
    output_text = clean_text(output_spec.get_text("\n", strip=True)) if output_spec else ""

    # ---- Sample test cases --------------------------------------
    examples = []
    sample_tests = problem.find("div", class_="sample-tests")

    if sample_tests:
        sample_inputs  = sample_tests.find_all("div", class_="input")
        sample_outputs = sample_tests.find_all("div", class_="output")

        for inp, out in zip(sample_inputs, sample_outputs):
            # The first child of each div is the label ("Input" / "Output")
            # Extract only the <pre> text to avoid duplicating the label.
            inp_pre = inp.find("pre")
            out_pre = out.find("pre")

            inp_text = inp_pre.get_text("\n", strip=True) if inp_pre \
                else inp.get_text("\n", strip=True)
            out_text = out_pre.get_text("\n", strip=True) if out_pre \
                else out.get_text("\n", strip=True)

            examples.append({
                "input":  clean_text(inp_text),
                "output": clean_text(out_text),
            })

    # ---- Note (optional) ----------------------------------------
    note_div = problem.find("div", class_="note")
    note = clean_text(note_div.get_text("\n", strip=True)) if note_div else ""

    return {
        "contest_id":  contest_id,
        "index":       index,
        "title":       title,
        "description": description,
        "input":       input_text,
        "output":      output_text,
        "examples":    examples,
        "note":        note,
        "url":         url,
    }


def get_problem_details(problem: dict) -> dict | None:
    """
    Convenience wrapper: given a problem dict from get_problems(),
    fetch and return its full statement.
    """
    return get_problem_statement(
        problem["contestId"],
        problem["index"],
    )
