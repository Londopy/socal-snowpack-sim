import export_ski as es


def test_runs_are_classed_by_difficulty():
    assert es.classify({"piste:type": "downhill", "piste:difficulty": "novice"}) == "easy"
    assert es.classify({"piste:type": "downhill", "piste:difficulty": "intermediate"}) == "intermediate"
    assert es.classify({"piste:type": "downhill", "piste:difficulty": "expert"}) == "advanced"


def test_a_run_with_no_difficulty_is_left_out():
    assert es.classify({"piste:type": "downhill"}) is None
    assert es.classify({"piste:type": "downhill", "piste:difficulty": "unknown"}) is None


def test_abandoned_lifts_are_old_and_the_rest_are_lifts():
    assert es.classify({"aerialway": "chair_lift"}) == "lift"
    assert es.classify({"aerialway": "chair_lift", "abandoned": "yes"}) == "old"
    assert es.classify({"aerialway": "rope_tow", "disused": "yes"}) == "old"


def test_an_area_is_labelled_in_the_middle_of_its_runs():
    area = {"runs": [[[34.10, -117.30], [34.20, -117.10]], [[34.16, -117.40], [34.12, -117.20]]]}
    assert es.label_point(area) == (34.15, -117.25)


RUN = ({"piste:type": "downhill", "piste:difficulty": "easy"}, [(34.2300, -116.8900), (34.2280, -116.8880)])


def test_a_lift_beside_a_run_is_a_ski_lift():
    chair = ({"aerialway": "chair_lift"}, [(34.2305, -116.8905), (34.2275, -116.8875)])
    assert es.ski_ways([RUN, chair]) == [RUN, chair]


def test_a_working_lift_with_no_run_near_it_is_left_out():
    # a tubing hill's conveyor three kilometres from the nearest run
    carpet = ({"aerialway": "magic_carpet"}, [(34.2585, -116.8670), (34.2586, -116.8676)])
    slide = ({"aerialway": "chair_lift"}, [(34.2383, -116.9208), (34.2390, -116.9200)])
    assert es.ski_ways([RUN, carpet, slide]) == [RUN]


def test_an_abandoned_lift_is_kept_though_its_runs_are_gone():
    single = ({"aerialway": "chair_lift", "abandoned": "yes"}, [(34.3513, -117.8973), (34.3530, -117.8990)])
    assert es.ski_ways([RUN, single]) == [RUN, single]


TRAM = ({"aerialway": "cable_car", "name": "Palm Springs Aerial Tramway"}, [(33.83681, -116.61412), (33.81302, -116.63897)])


def test_the_tramway_is_not_a_ski_lift():
    assert es.ski_ways([RUN, TRAM]) == [RUN]


def test_a_cable_car_is_not_a_ski_lift_even_beside_a_run():
    beside = ({"aerialway": "cable_car", "name": "Tram"}, [(34.2302, -116.8902), (34.2278, -116.8878)])
    assert es.ski_ways([RUN, beside]) == [RUN]


def test_the_tramway_is_exported_on_its_own_with_its_name():
    chair = ({"aerialway": "chair_lift"}, [(34.2305, -116.8905), (34.2275, -116.8875)])
    assert es.tramway([RUN, chair, TRAM]) == {
        "name": "Palm Springs Aerial Tramway",
        "line": [[33.83681, -116.61412], [33.81302, -116.63897]],
    }


def test_every_old_area_has_a_label():
    assert all(area["label"] for area in es.old_areas())


def test_old_runs_are_inside_the_region_and_have_at_least_two_points():
    runs = es.old_runs()
    assert runs
    for run in runs:
        assert len(run) >= 2
        for lat, lon in run:
            assert 33.6 < lat < 34.6 and -118.1 < lon < -116.5


class Reply:
    def __init__(self, body):
        self.body = body

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False

    def read(self):
        return self.body


def region():
    x0, y0 = es.merc(34.0, -118.0)
    x1, y1 = es.merc(34.5, -117.0)
    return [x0, y0, x1, y1]


def test_fetch_asks_for_the_box_as_south_west_north_east(monkeypatch, tmp_path):
    asked = []

    def urlopen(req, timeout):
        asked.append(es.overpass.urllib.parse.parse_qs(req.data.decode())["data"][0])
        return Reply(b'{"elements": [{"id": 1}]}')

    monkeypatch.setattr(es, "CACHE", str(tmp_path))
    monkeypatch.setattr(es.overpass.urllib.request, "urlopen", urlopen)
    assert es.fetch(region()) == [{"id": 1}]
    assert asked[0].count("(34.0000,-118.0000,34.5000,-117.0000)") == 2
    # the second ask is answered from the cache
    assert es.fetch(region()) == [{"id": 1}]
    assert len(asked) == 1


def test_fetch_does_not_keep_a_reply_overpass_gave_up_on(monkeypatch, tmp_path):
    monkeypatch.setattr(es, "CACHE", str(tmp_path))
    monkeypatch.setattr(es.overpass.urllib.request, "urlopen",
                        lambda req, timeout: Reply(b'{"elements": [], "remark": "runtime error: Query timed out"}'))
    try:
        es.fetch(region())
    except RuntimeError as err:
        assert "timed out" in str(err)
    else:
        raise AssertionError("a timed-out reply was accepted")
    assert not list(tmp_path.iterdir())


def test_every_difficulty_openstreetmap_uses_has_a_class():
    assert {k: es.DIFFICULTY[k] for k in ("novice", "easy", "intermediate", "advanced", "expert", "freeride", "extreme")} == {
        "novice": "easy", "easy": "easy", "intermediate": "intermediate",
        "advanced": "advanced", "expert": "advanced", "freeride": "advanced", "extreme": "advanced"}
