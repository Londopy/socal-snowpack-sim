import math

import numpy as np

import export_backcountry as eb

CELL = 10.0


def plane(rows=80, cols=80, drop_per_row=5.0):
    """Ground that falls to the south by drop_per_row for every 10 m cell."""
    return 3000.0 - drop_per_row * np.arange(rows)[:, None] * np.ones((1, cols))


def test_a_line_on_an_even_slope_runs_straight_down_it():
    line = eb.fall_line(plane(), CELL, (5.0, 40.0), longest=300.0)
    assert all(abs(c - 40.0) < 1e-6 for _, c in line)
    rows = [r for r, _ in line]
    assert rows == sorted(rows) and rows[-1] > 30


def test_a_line_started_on_a_gully_wall_finds_the_gully_and_follows_it():
    rows, cols = 120, 81
    r = np.arange(rows)[:, None]
    c = np.arange(cols)[None, :]
    # a gully down the middle column, its walls rising 0.8 m per metre to either side
    gully = 3000.0 - 4.0 * r + 8.0 * np.abs(c - 40)
    line = eb.fall_line(gully, CELL, (10.0, 60.0), longest=1500.0)
    assert abs(line[-1][1] - 40.0) < 1.5
    assert line[-1][0] > 60
    # once in the gully it stays there
    tail = [col for row, col in line if row > 70]
    assert tail and all(abs(col - 40.0) < 1.5 for col in tail)


def test_a_line_stops_at_the_height_it_is_told_to():
    line = eb.fall_line(plane(), CELL, (5.0, 40.0), floor=2900.0, longest=5000.0)
    last = 3000.0 - 5.0 * line[-1][0]
    assert 2890.0 <= last <= 2905.0


def test_a_line_stops_where_the_ground_levels_out():
    rows = 100
    r = np.arange(rows)[:, None] * np.ones((1, 60))
    # steep for forty cells, then a bench falling only 0.5 m per cell (about 3 degrees)
    bench = np.where(r < 40, 3000.0 - 6.0 * r, 2760.0 - 0.5 * (r - 40))
    line = eb.fall_line(bench, CELL, (5.0, 30.0), longest=5000.0)
    assert 38 <= line[-1][0] <= 44


def test_a_line_never_runs_longer_than_its_limit_or_off_the_grid():
    line = eb.fall_line(plane(rows=400), CELL, (5.0, 40.0), longest=600.0)
    assert 590.0 <= (len(line) - 1) * CELL <= 610.0
    off = eb.fall_line(plane(rows=30), CELL, (5.0, 40.0), longest=5000.0)
    assert off[-1][0] <= 28


def test_figures_for_a_line_come_from_its_own_points():
    # twenty-one points a cell apart: sixty metres down in the first hundred, forty in the second
    line = [(float(i), 0.0) for i in range(21)]
    heights = [3000.0 - 6.0 * i for i in range(11)] + [2940.0 - 4.0 * i for i in range(1, 11)]
    f = eb.figures(line, heights, CELL)
    assert f["length_m"] == 200
    # the drop is the card's top less its bottom, so it can be a foot off the unrounded one
    assert f["drop_ft"] == f["top_ft"] - f["bottom_ft"]
    assert abs(f["drop_ft"] - 100 * 3.28084) <= 1
    assert f["steepest_deg"] == round(math.degrees(math.atan(0.6)))


def test_figures_for_a_line_shorter_than_a_hundred_metres_use_all_of_it():
    f = eb.figures([(0.0, 0.0), (1.0, 0.0), (2.0, 0.0)], [3000.0, 2992.0, 2984.0], CELL)
    assert f["length_m"] == 20
    assert f["steepest_deg"] == round(math.degrees(math.atan(0.8)))


def test_climb_goes_to_the_top_of_the_slope_and_stops_a_step_short_on_the_same_side():
    rows, cols = 100, 60
    r = np.arange(rows)[:, None] * np.ones((1, cols))
    # a ridge along row 30: the ground falls away to the north and to the south of it
    ridge = 3000.0 - 5.0 * np.abs(r - 30)
    top = eb.climb(ridge, CELL, (60.0, 25.0))
    assert 30.0 < top[0] <= 32.0
    assert abs(top[1] - 25.0) < 1e-6
    # and the line from there comes back down the south side
    line = eb.fall_line(ridge, CELL, top, longest=300.0)
    assert line[-1][0] > 50


def test_a_line_begun_on_a_rounded_top_gets_going_before_it_can_stop_for_flat_ground():
    rows = 120
    r = np.arange(rows)[:, None] * np.ones((1, 60))
    # a dome: nearly level for the first cells, steepening to 45 degrees, then a flat valley
    dome = np.where(r < 60, 3000.0 - (r * CELL) ** 2 / 1200.0, 3000.0 - 300.0 - 0.2 * (r - 60))
    line = eb.fall_line(dome, CELL, (2.0, 30.0), longest=5000.0)
    assert 58 <= line[-1][0] <= 64


def ground(fn):
    """The grid trace() samples, 10 km on a side, with fn(row, col) for its height."""
    n = int(2 * eb.HALF_M / eb.CELL_M) + 1
    rows, cols = np.mgrid[0:n, 0:n].astype(float)
    return lambda x0, y0, x1, y1, z, w, h: fn(rows, cols)


def ground_metres(a, b):
    lat = math.radians((a[0] + b[0]) / 2)
    return math.hypot((b[0] - a[0]) * 111195.0, (b[1] - a[1]) * 111195.0 * math.cos(lat))


def run_from(**where):
    return {"name": "x", "peak": "x", "what": "", "placed": "", "sources": [], **where}


def test_a_traced_line_runs_north_down_ground_that_falls_north(monkeypatch):
    # rows run south, so ground that rises with the row falls to the north
    monkeypatch.setattr(eb, "sample_grid", ground(lambda r, c: 2000.0 + 5.0 * r))
    line, facts = eb.trace(run_from(top=[34.0, -117.0]))
    assert line[-1][0] > line[0][0] + 0.001
    assert abs(line[-1][1] - line[0][1]) < 1e-5
    assert abs(ground_metres(line[0], line[-1]) - facts["length_m"]) < 0.03 * facts["length_m"]


def test_a_traced_line_runs_east_down_ground_that_falls_east(monkeypatch):
    monkeypatch.setattr(eb, "sample_grid", ground(lambda r, c: 3000.0 - 5.0 * c))
    line, facts = eb.trace(run_from(top=[34.0, -117.0]))
    assert line[-1][1] > line[0][1] + 0.001
    assert abs(line[-1][0] - line[0][0]) < 1e-5
    assert abs(ground_metres(line[0], line[-1]) - facts["length_m"]) < 0.03 * facts["length_m"]


def test_a_line_from_a_given_top_starts_there_and_stops_at_its_bottom(monkeypatch):
    monkeypatch.setattr(eb, "sample_grid", ground(lambda r, c: 2000.0 + 5.0 * r))
    line, facts = eb.trace(run_from(top=[34.0, -117.0], bottom_ft=8000))
    assert line[0] == [34.0, -117.0]
    assert abs(facts["bottom_ft"] - 8000) < 40
    assert facts["drop_ft"] == facts["top_ft"] - facts["bottom_ft"]


def test_a_seed_is_climbed_to_the_ridge_before_the_line_comes_down(monkeypatch):
    # a ridge 1 km north of the seed: the line starts on it and falls back south
    monkeypatch.setattr(eb, "sample_grid", ground(lambda r, c: 3000.0 - 5.0 * np.abs(r - 400.0)))
    line, _ = eb.trace(run_from(seed=[34.0, -117.0]))
    assert line[0][0] > 34.005
    assert line[-1][0] < line[0][0]
