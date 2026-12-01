import math

import numpy as np

import export_detail as ed
from export_site import merc


def test_tile_bbox_of_the_single_zoom_0_tile_is_the_whole_map():
    half = ed.WORLD / 2
    np.testing.assert_allclose(ed.tile_bbox(0, 0, 0), [-half, -half, half, half])


def test_tile_bbox_rows_count_down_from_the_north():
    west, south, east, north = ed.tile_bbox(1, 1, 0)
    assert (west, south) == (0, 0)
    assert east == north == ed.WORLD / 2


def test_parents_cover_the_whole_square_and_nothing_beyond_its_tiles():
    lat, lon, half_m = 34.2865, -117.6425, 2000.0
    tiles = ed.parents(lat, lon, half_m)
    boxes = [ed.tile_bbox(ed.PARENT_Z, x, y) for x, y in tiles]
    cx, cy = merc(lat, lon)
    half = half_m / math.cos(math.radians(lat))
    for px, py in [(cx, cy), (cx - half, cy - half), (cx + half, cy - half), (cx - half, cy + half), (cx + half, cy + half)]:
        assert any(b[0] <= px <= b[2] and b[1] <= py <= b[3] for b in boxes)
    # every tile listed touches the square
    for b in boxes:
        assert b[0] <= cx + half and b[2] >= cx - half and b[1] <= cy + half and b[3] >= cy - half
    assert len(tiles) == len(set(tiles))


def test_quarters_are_keyed_by_column_then_row():
    a = np.arange(16).reshape(4, 4)
    q = ed.quarters(a)
    assert q[0, 0].tolist() == [[0, 1], [4, 5]]
    assert q[1, 0].tolist() == [[2, 3], [6, 7]]
    assert q[0, 1].tolist() == [[8, 9], [12, 13]]
    assert q[1, 1].tolist() == [[10, 11], [14, 15]]


def test_feather_keeps_all_the_lidar_inside_and_none_at_the_outer_edge():
    alone = ed.feather({(5, 5)}, 5, 5, 64, 1000.0)
    assert alone[32, 32] == 1.0
    assert alone[0, 32] < 0.06 and alone[32, 63] < 0.06


def test_feather_does_not_fade_toward_a_baked_neighbour():
    joined = ed.feather({(5, 5), (6, 5)}, 5, 5, 64, 1000.0)
    assert joined[32, 63] == 1.0
    assert joined[0, 63] < 0.06


def test_feather_rounds_the_corner_next_to_a_missing_diagonal_neighbour():
    block = {(x, y) for x in (4, 5, 6) for y in (4, 5, 6)} - {(6, 6)}
    w = ed.feather(block, 5, 5, 64, 1000.0)
    assert w[63, 63] < 0.1
    assert w[32, 63] == 1.0 and w[63, 32] == 1.0
