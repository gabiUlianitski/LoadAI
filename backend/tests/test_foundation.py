"""Checks that the test setup itself is isolated and working."""
import pytest

from support.database import _check_name


async def test_suite_runs_against_the_test_database(db):
    assert (await db.fetchval("SELECT current_database()")).endswith("_test")


async def test_health(client):
    res = await client.get("/health")
    assert res.status_code == 200
    assert res.json() == {"status": "ok", "database": "up"}


@pytest.mark.parametrize("name", ["loadai", "postgres", 'x"; DROP DATABASE loadai; --_test'])
def test_non_test_database_names_are_refused(name):
    with pytest.raises(RuntimeError):
        _check_name(name)
