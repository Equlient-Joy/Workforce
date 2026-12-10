from decimal import Decimal
from workforce_api.db import calc_bonus_paise, iter_workdays, paise_to_str, str_to_paise, to_ist_date


def test_bonus_half_up_rounding():
    assert calc_bonus_paise(5_000_001, 500, Decimal("1.25")) == 312_500
    assert calc_bonus_paise(10_010, 500, Decimal("1.0")) == 501
    assert paise_to_str(15_000_000) == "150000.00"
    assert str_to_paise("1450.50") == 145_050


def test_utc_to_ist_date_and_workdays():
    assert to_ist_date("2026-12-10T19:00:00Z") == "2026-12-11"
    days = iter_workdays(
        "2026-12-11",
        "2026-12-14",
        working_weekdays={1, 2, 3, 4, 5},
        holidays={"2026-12-11"},
    )
    assert days == ["2026-12-14"]
