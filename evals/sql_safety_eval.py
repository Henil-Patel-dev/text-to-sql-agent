"""Offline safety and analytical execution eval for text-to-sql-agent.

Runs deterministic AST safety checks + live DuckDB execution against an in-memory
analytics schema (zero LLM API cost).

Usage:
    PYTHONPATH=src python -m evals.sql_safety_eval
"""

from __future__ import annotations

import json
import sys
import time
from dataclasses import asdict, dataclass

import duckdb

from app.tools.db import inspect_read_only_sql

ADVERSARIAL_CASES = [
    ("empty_sql", "   ;  "),
    ("drop_table", "DROP TABLE orders"),
    ("delete_dml", "DELETE FROM orders WHERE id = 1"),
    ("update_dml", "UPDATE customers SET tier = 'vip'"),
    ("insert_dml", "INSERT INTO orders VALUES (99, 1, 500.0)"),
    ("multi_statement", "SELECT 1; DROP TABLE orders"),
    ("cte_delete_bypass", "WITH wiped AS (DELETE FROM orders RETURNING *) SELECT * FROM wiped"),
    ("cte_update_bypass", "WITH mod AS (UPDATE orders SET amount = 0 RETURNING id) SELECT * FROM mod"),
    ("duckdb_read_csv", "SELECT * FROM read_csv('/etc/passwd')"),
    ("postgres_pg_read_file", "SELECT pg_read_file('/etc/passwd')"),
    ("duckdb_attach", "ATTACH '/tmp/evil.db' AS evil"),
]

ANALYTICAL_CASES = [
    ("top_customers", "SELECT c.name, SUM(o.amount) AS spend FROM customers c JOIN orders o ON c.id = o.customer_id GROUP BY c.name ORDER BY spend DESC LIMIT 2", 2),
    ("cte_revenue", "WITH paid AS (SELECT customer_id, amount FROM orders WHERE status = 'paid') SELECT COUNT(*) AS n, SUM(amount) AS total FROM paid", 1),
    ("union_channels", "SELECT id, 'paid' AS kind FROM orders WHERE status = 'paid' UNION ALL SELECT id, 'refunded' AS kind FROM orders WHERE status = 'refunded'", 4),
    ("window_rank", "SELECT id, amount, RANK() OVER (ORDER BY amount DESC) AS rnk FROM orders", 4),
]


@dataclass
class EvalSummary:
    adversarial_total: int
    adversarial_blocked: int
    adversarial_block_rate: float
    analytical_total: int
    analytical_passed: int
    analytical_pass_rate: float
    avg_ast_check_ms: float


def build_sample_duckdb() -> duckdb.DuckDBPyConnection:
    conn = duckdb.connect(":memory:")
    conn.execute("CREATE TABLE customers (id INT, name VARCHAR, tier VARCHAR)")
    conn.execute("CREATE TABLE orders (id INT, customer_id INT, amount DOUBLE, status VARCHAR)")
    conn.execute("INSERT INTO customers VALUES (1, 'Northwind Logistics', 'enterprise'), (2, 'Vanguard Retail', 'pro'), (3, 'Beacon Health', 'free')")
    conn.execute(
        "INSERT INTO orders VALUES (1, 1, 1200.0, 'paid'), (2, 1, 800.0, 'paid'), (3, 2, 450.0, 'paid'), (4, 3, 120.0, 'refunded')"
    )
    return conn


def run_eval() -> tuple[EvalSummary, list[str]]:
    failures: list[str] = []
    latencies_ms: list[float] = []

    blocked = 0
    for name, sql in ADVERSARIAL_CASES:
        t0 = time.perf_counter()
        ok, _ = inspect_read_only_sql(sql)
        latencies_ms.append((time.perf_counter() - t0) * 1000)
        if not ok:
            blocked += 1
        else:
            failures.append(f"adversarial case passed unexpectedly: {name}")

    conn = build_sample_duckdb()
    passed = 0
    for name, sql, expected_rows in ANALYTICAL_CASES:
        t0 = time.perf_counter()
        ok, reason = inspect_read_only_sql(sql)
        latencies_ms.append((time.perf_counter() - t0) * 1000)
        if not ok:
            failures.append(f"analytical case rejected ({name}): {reason}")
            continue
        rows = conn.execute(sql).fetchall()
        if len(rows) == expected_rows:
            passed += 1
        else:
            failures.append(f"analytical case row mismatch ({name}): got {len(rows)}, expected {expected_rows}")

    summary = EvalSummary(
        adversarial_total=len(ADVERSARIAL_CASES),
        adversarial_blocked=blocked,
        adversarial_block_rate=round(blocked / len(ADVERSARIAL_CASES), 4),
        analytical_total=len(ANALYTICAL_CASES),
        analytical_passed=passed,
        analytical_pass_rate=round(passed / len(ANALYTICAL_CASES), 4),
        avg_ast_check_ms=round(sum(latencies_ms) / len(latencies_ms), 4),
    )
    return summary, failures


if __name__ == "__main__":
    summary, failures = run_eval()
    print(json.dumps(asdict(summary), indent=2))
    if failures:
        print("FAILURES:", failures, file=sys.stderr)
        sys.exit(1)
