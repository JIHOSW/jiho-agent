import pytest

from tests.conftest import reset_test_db


class Spy:
    def __init__(self):
        self.reset_called = False

    def reset(self):
        self.reset_called = True


@pytest.mark.parametrize("url", ["postgresql://u:p@ep-x.neon.tech/neondb", "postgresql://u:p@localhost/prod",
                                 "postgresql://u:p@test-host/prod"])
def test_refuses_to_drop_tables_unless_db_name_has_test(url):
    s = Spy()
    with pytest.raises(pytest.UsageError, match="test"):
        reset_test_db(s, url)
    assert not s.reset_called


def test_resets_a_test_db():
    s = Spy()
    reset_test_db(s, "postgresql://dc:dc@localhost/dc_test?sslmode=disable")
    assert s.reset_called
