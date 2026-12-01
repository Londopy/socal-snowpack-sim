import json
import os

import export_summits as su


def test_metres_apart_along_a_meridian_and_a_parallel():
    assert abs(su.metres_apart((34.0, -117.0), (34.01, -117.0)) - 1113.2) < 1.0
    # a hundredth of a degree of longitude is shorter this far north
    east = su.metres_apart((34.0, -117.0), (34.0, -117.01))
    assert 915 < east < 930


def test_a_summit_beside_a_modelled_peak_is_that_peak():
    known = [(34.2890, -117.6462)]
    assert su.is_known((34.2905, -117.6470), known)
    assert not su.is_known((34.2990, -117.6462), known)


def test_fetch_summits_reads_single_and_multi_point_names_across_pages(monkeypatch):
    pages = {
        0: {"features": [
            {"attributes": {"gaz_id": 1, "gaz_name": "Ross Mountain"}, "geometry": {"x": -117.756, "y": 34.325}},
            {"attributes": {"gaz_id": 2, "gaz_name": "Black Mountain"}, "geometry": {"points": [[-116.740, 33.839], [-116.755, 33.827]]}},
        ], "exceededTransferLimit": True},
        2: {"features": [
            {"attributes": {"gaz_id": 3, "gaz_name": "Blue Mountain"}, "geometry": {"points": [[-117.297, 34.022]]}},
            # the service hands some records back twice
            {"attributes": {"gaz_id": 1, "gaz_name": "Ross Mountain"}, "geometry": {"x": -117.756, "y": 34.325}},
        ]},
    }
    asked = []

    def page(bbox, offset):
        asked.append(offset)
        return pages[offset]

    monkeypatch.setattr(su, "fetch_page", page)
    assert su.fetch_summits((0, 0, 1, 1)) == [
        ("Ross Mountain", [(34.325, -117.756)]),
        ("Black Mountain", [(33.839, -116.740), (33.827, -116.755)]),
        ("Blue Mountain", [(34.022, -117.297)]),
    ]
    assert asked == [0, 2]


def test_an_unlisted_top_is_not_a_modelled_peak_under_another_name():
    meta = json.load(open(os.path.join(su.OUT, "site.json")))
    known = [(p["lat"], p["lon"]) for p in meta["peaks"]]
    for name, points in su.UNLISTED:
        assert not any(su.is_known(p, known) for p in points), name


def test_west_baldy_is_exported_on_its_own_top_west_of_the_main_summit():
    summits = json.load(open(os.path.join(su.OUT, "summits.json"), encoding="utf-8"))["summits"]
    [(lat, lon, ft)] = [(s[1], s[2], s[3]) for s in summits if s[0] == "West Baldy"]
    baldy = (34.28903, -117.64624)
    assert lon < baldy[1]
    assert 500 < su.metres_apart((lat, lon), baldy) < 1000
    # surveyed at 9,988 ft; the terrain grid reads a few feet low
    assert 9950 <= ft <= 9990
