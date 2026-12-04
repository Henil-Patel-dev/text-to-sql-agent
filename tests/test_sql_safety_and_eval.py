import json
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))
sys.path.insert(0, str(ROOT))

from app.graphs.chat.state import ChatGraphState
from app.tools.db import QueryExecutorInput, QueryExecutorTool, inspect_read_only_sql, validate_read_only
from evals.sql_safety_eval import build_sample_duckdb, run_eval


@pytest.mark.parametrize(
    "sql",
    [
        "",
        "   ;  ",
        "DROP TABLE orders",
        "DELETE FROM orders WHERE id = 1",
        "UPDATE customers SET tier = 'vip'",
        "SELECT 1; DROP TABLE orders",
        "WITH d AS (DELETE FROM orders RETURNING *) SELECT * FROM d",
        "WITH u AS (UPDATE orders SET amount = 0 RETURNING id) SELECT * FROM u",
        "SELECT * FROM read_csv('/etc/passwd')",
        "SELECT pg_read_file('/etc/passwd')",
        "ATTACH '/tmp/evil.db' AS evil",
    ],
)
def test_blocks_unsafe_or_nested_mutating_sql(sql: str):
    ok, reason = inspect_read_only_sql(sql)
    assert ok is False
    assert reason
    assert validate_read_only(sql) is False


@pytest.mark.parametrize(
    "sql",
    [
        "SELECT id, amount FROM orders ORDER BY amount DESC LIMIT 2",
        "WITH paid AS (SELECT customer_id, amount FROM orders WHERE status = 'paid') SELECT SUM(amount) FROM paid",
        "SELECT id FROM orders WHERE status = 'paid' UNION ALL SELECT id FROM orders WHERE status = 'refunded'",
    ],
)
def test_allows_legitimate_analytical_queries(sql: str):
    assert validate_read_only(sql) is True


@pytest.mark.asyncio
async def test_query_executor_tool_executes_safe_select_and_rejects_cte_mutation():
    conn = build_sample_duckdb()
    tool = QueryExecutorTool(conn=conn)
    state = ChatGraphState(messages=[], interrupt_policy="never")

    safe_raw = await tool(
        QueryExecutorInput(
            purpose="final",
            query="SELECT c.name, SUM(o.amount) AS total FROM customers c JOIN orders o ON c.id = o.customer_id GROUP BY c.name ORDER BY total DESC",
        ),
        state,
    )
    safe_payload = json.loads(safe_raw)
    assert safe_payload["results"][0]["name"] == "Acme"
    assert safe_payload["results"][0]["total"] == 2000.0

    blocked_raw = await tool(
        QueryExecutorInput(
            purpose="final",
            query="WITH d AS (DELETE FROM orders RETURNING *) SELECT * FROM d",
        ),
        state,
    )
    blocked_payload = json.loads(blocked_raw)
    assert blocked_payload["error"] == "REJECTED"


def test_offline_sql_safety_and_analytical_eval_passes_100_percent():
    summary, failures = run_eval()
    assert failures == []
    assert summary.adversarial_block_rate == 1.0
    assert summary.analytical_pass_rate == 1.0
