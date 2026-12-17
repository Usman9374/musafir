"""Inputs that used to break: bare budgets, reversed order, unknown start cities."""
import pytest

from app.agents.planner import parse_goal_rules
from app.workflows.trip_graph import _read_answer


@pytest.mark.parametrize("text,origin,dests,days,budget", [
    ("Lahore to Multan. 3 days 50000", "Lahore", ["Multan"], 3, 50000),
    ("multan from lahore 3 days 50k", "Lahore", ["Multan"], 3, 50000),
    ("sialkot to multan 3 days 50k", "Sialkot", ["Multan"], 3, 50000),
    ("from okara to multan, 2 days, 40k", "Okara", ["Multan"], 2, 40000),
    ("karachi to lahore 5 days 150000", "Karachi", ["Lahore"], 5, 150000),
    ("lahore se multan 3 din 50 hazar", "Lahore", ["Multan"], 3, 50000),
])
def test_parse(text, origin, dests, days, budget):
    c = parse_goal_rules(text)
    assert (c.origin, c.destinations, c.days, c.budget_pkr) == (origin, dests, days, budget)


def test_year_is_not_a_budget():
    assert parse_goal_rules("Lahore to Multan in 2027").budget_pkr is None


@pytest.mark.parametrize("answer,expected", [("3", "3 days"), ("3, 50000", "3 days, 50000"), ("4 days", "4 days")])
def test_bare_days_answer(answer, expected):
    assert _read_answer(answer, ["days", "budget_pkr"]) == expected
