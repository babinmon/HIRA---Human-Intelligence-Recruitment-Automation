"""
question_selector.py
--------------------
Filters and selects Codeforces problems based on difficulty and tags.

Public API:
  select_problems(problems, tags, min_rating, max_rating, count) -> list
  select_by_difficulty(problems, difficulty, tags, count)        -> list
"""

import random
from codeforces_client import difficulty_to_rating_range


# ------------------------------------------------------------------
# Core filter
# ------------------------------------------------------------------

def select_problems(
    problems: list,
    tags: list[str] | None = None,
    min_rating: int = 800,
    max_rating: int = 1300,
    count: int = 1,
) -> list:
    """
    Filter problems by rating range and optional tag list, then return
    `count` randomly sampled problems (without replacement).

    Parameters
    ----------
    problems    : full problem list from codeforces_client.get_problems()
    tags        : list of tag strings; a problem must have ALL listed tags
                  (pass None or [] to skip tag filtering)
    min_rating  : inclusive lower bound
    max_rating  : inclusive upper bound
    count       : how many problems to return

    Returns
    -------
    List of up to `count` problem dicts.  May be shorter if fewer matching
    problems exist.
    """
    normalised_tags = [t.strip().lower() for t in (tags or [])]

    matching = []
    for problem in problems:
        rating = problem.get("rating")

        # Skip problems without a rating
        if rating is None:
            continue

        # Rating range filter
        if not (min_rating <= rating <= max_rating):
            continue

        # Tag filter – all requested tags must be present
        if normalised_tags:
            problem_tags = [t.lower() for t in problem.get("tags", [])]
            if not all(t in problem_tags for t in normalised_tags):
                continue

        matching.append(problem)

    if not matching:
        return []

    # Shuffle for variety then take up to `count`
    random.shuffle(matching)
    return matching[:count]


# ------------------------------------------------------------------
# Convenience wrapper using difficulty label
# ------------------------------------------------------------------

def select_by_difficulty(
    problems: list,
    difficulty: str,
    tags: list[str] | None = None,
    count: int = 1,
) -> list:
    """
    Select problems using a human-readable difficulty label
    (easy / medium / hard) instead of raw rating numbers.
    """
    min_rating, max_rating = difficulty_to_rating_range(difficulty)
    return select_problems(
        problems,
        tags=tags,
        min_rating=min_rating,
        max_rating=max_rating,
        count=count,
    )


# ------------------------------------------------------------------
# Legacy helpers (kept for backward compatibility with main.py)
# ------------------------------------------------------------------

def select_problem(problems, tag=None, min_rating=800, max_rating=1200):
    """Single-tag, returns list (legacy interface)."""
    tags = [tag] if tag else []
    return select_problems(
        problems, tags=tags,
        min_rating=min_rating, max_rating=max_rating,
        count=len(problems),          # return all matching
    )


def choose_problem(problems):
    """Return first element or None (legacy interface)."""
    return problems[0] if problems else None
