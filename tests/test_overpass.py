import io
import urllib.error

import pytest

import overpass


class Reply:
    def __init__(self, body):
        self.body = body

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False

    def read(self):
        return self.body


def busy(code):
    return urllib.error.HTTPError(overpass.URL, code, "busy", {}, io.BytesIO())


def answers(monkeypatch, replies):
    """Make urlopen give each of `replies` in turn, raising the ones that are errors."""
    waits = []
    left = list(replies)

    def urlopen(req, timeout):
        reply = left.pop(0)
        if isinstance(reply, Exception):
            raise reply
        return Reply(reply)

    monkeypatch.setattr(overpass.urllib.request, "urlopen", urlopen)
    monkeypatch.setattr(overpass.time, "sleep", waits.append)
    return waits


def test_a_busy_server_and_a_dropped_connection_are_tried_again(monkeypatch, tmp_path):
    waits = answers(monkeypatch, [busy(504), urllib.error.URLError("reset"), TimeoutError(), b'{"elements": [{"id": 7}]}'])
    assert overpass.ask("q", str(tmp_path)) == [{"id": 7}]
    assert waits == list(overpass.RETRY_WAITS_S[:3])


def test_it_gives_up_after_the_last_try(monkeypatch, tmp_path):
    answers(monkeypatch, [busy(502)] * len(overpass.RETRY_WAITS_S))
    with pytest.raises(urllib.error.HTTPError):
        overpass.ask("q", str(tmp_path))
    assert not list(tmp_path.iterdir())


def test_an_answer_that_will_not_change_is_not_tried_again(monkeypatch, tmp_path):
    waits = answers(monkeypatch, [busy(400), b'{"elements": []}'])
    with pytest.raises(urllib.error.HTTPError):
        overpass.ask("q", str(tmp_path))
    assert waits == []


def test_box_is_south_west_north_east():
    assert overpass.box([1, 2, 3, 4], lambda x, y: (y * 10, x * 10)) == "20.0000,10.0000,40.0000,30.0000"
