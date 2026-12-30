import pytest


def known_bug(reason: str):
    """Mark a test that describes correct behaviour the application does not have yet.

    strict=True turns the test red as soon as the bug is fixed, so the marker gets
    removed. raises=AssertionError keeps broken test setup from hiding behind it.
    """
    return pytest.mark.xfail(reason=f"KNOWN BUG: {reason}", strict=True, raises=AssertionError)
