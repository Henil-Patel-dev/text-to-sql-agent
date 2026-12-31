import hashlib
import json
from contextlib import asynccontextmanager
from typing import AsyncIterator, TypedDict

import duckdb
import psycopg_pool
from anthropic import AsyncAnthropic
from cryptography.fernet import Fernet
from fastapi import FastAPI
from langgraph.checkpoint.postgres.aio import (
    AsyncPostgresSaver,
)
from langgraph.graph.state import CompiledStateGraph
from loguru import logger

from app.config import get_settings
from app.connectors import ConnectionService
from app.db import (
    QueryStore,
    create_db_connection_pool,
)
from app.graphs import create_chat_graph
from app.tools import get_tool_handler
from app.utils import PromptStore


class AppState(TypedDict):
    db_pool: psycopg_pool.AsyncConnectionPool
    duck_db_conn: duckdb.DuckDBPyConnection
    graph: CompiledStateGraph
    prompt_store: PromptStore
    query_store: QueryStore
    connection_service: ConnectionService


_TABLE_DDL_KEYS = [
    "ddl.create_api_keys",
    "ddl.create_connections",
    "ddl.create_schema_catalog",
    "ddl.create_query_history",
    "ddl.create_usage_events",
    "ddl.create_indexes",
]


async def _initialize_tables(
    db_pool: psycopg_pool.AsyncConnectionPool,
    query_store: QueryStore,
) -> None:
    async with db_pool.connection() as conn:
        async with conn.transaction():
            for key in _TABLE_DDL_KEYS:
                try:
                    ddl = query_store.get_query(key)
                    await conn.execute(ddl)  # type: ignore
                except KeyError:
                    logger.warning(
                        "DDL query {key} not found, "
                        "skipping.",
                        key=key,
                    )
    logger.info("Application tables initialized")


@asynccontextmanager
async def lifespan(
    app: FastAPI,
) -> AsyncIterator[AppState]:
    settings = get_settings()

    if settings.is_production and not settings.fernet_key:
        raise RuntimeError(
            "FERNET_KEY must be set in production. "
            "Generate one with: python -c "
            "\"from cryptography.fernet import Fernet; "
            "print(Fernet.generate_key().decode())\""
        )

    db_pool = create_db_connection_pool(
        settings=settings
    )
    await db_pool.open()
    logger.info("Database pool ready")

    duck_db_conn = duckdb.connect(database=":memory:")
    duck_db_conn.execute(
        """
        CREATE TABLE customers (id INT, name VARCHAR, segment VARCHAR, region VARCHAR);
        INSERT INTO customers VALUES
            (1, 'Northwind Logistics', 'enterprise', 'NA'),
            (2, 'Vanguard Retail', 'pro', 'EU'),
            (3, 'Beacon Health', 'enterprise', 'NA'),
            (4, 'Harbor Freight Co', 'pro', 'APAC'),
            (5, 'Summit Bio', 'free', 'EU');
        CREATE TABLE orders (id INT, customer_id INT, amount DOUBLE, status VARCHAR, order_date DATE);
        INSERT INTO orders VALUES
            (101, 1, 2400.0, 'paid', DATE '2026-10-03'),
            (102, 1, 1850.0, 'paid', DATE '2026-11-12'),
            (103, 2, 920.0, 'paid', DATE '2026-11-19'),
            (104, 3, 3100.0, 'paid', DATE '2026-12-01'),
            (105, 4, 640.0, 'paid', DATE '2026-12-04'),
            (106, 5, 190.0, 'refunded', DATE '2026-12-05'),
            (107, 2, 1150.0, 'paid', DATE '2026-12-18');
        CREATE TABLE shipments (id INT, order_id INT, carrier VARCHAR, transit_days INT, on_time BOOLEAN);
        INSERT INTO shipments VALUES
            (1, 101, 'FedEx', 2, true),
            (2, 102, 'UPS', 3, true),
            (3, 103, 'DHL', 5, false),
            (4, 104, 'FedEx', 2, true),
            (5, 105, 'DHL', 4, true),
            (6, 107, 'UPS', 6, false);
        """
    )
    anthropic_client = AsyncAnthropic()
    logger.info("Services initialized")

    if settings.fernet_key:
        cipher = Fernet(settings.fernet_key.encode())
    else:
        cipher = Fernet(Fernet.generate_key())
        logger.warning(
            "No FERNET_KEY set. Using ephemeral key. "
            "Encrypted data will not survive restarts."
        )

    connection_service = ConnectionService(
        db_pool=db_pool, cipher=cipher
    )

    tool_handler = get_tool_handler(
        dependencies={
            "conn": duck_db_conn,
            "connection_service": connection_service,
        }
    )
    prompt_store = PromptStore(
        prompts_dir=settings.paths.prompts_dir
    )
    query_store = QueryStore(
        base_query_path=settings.paths.queries_dir
    )

    await _initialize_tables(db_pool, query_store)

    if settings.demo_api_key:
        key_hash = hashlib.sha256(settings.demo_api_key.encode()).hexdigest()
        async with db_pool.connection() as conn:
            async with conn.transaction():
                await conn.execute(
                    "INSERT INTO api_keys (key_hash, key_prefix, name) "
                    "VALUES (%s, %s, %s) ON CONFLICT (key_hash) DO NOTHING",
                    (key_hash, settings.demo_api_key[:8], "public-demo"),
                )

    checkpointer = AsyncPostgresSaver(
        conn=db_pool
    )  # type: ignore

    graph = create_chat_graph(
        anthropic_client=anthropic_client,
        tool_handler=tool_handler,
        prompt_store=prompt_store,
        checkpointer=checkpointer,
    )

    yield {
        "db_pool": db_pool,
        "duck_db_conn": duck_db_conn,
        "graph": graph,
        "prompt_store": prompt_store,
        "query_store": query_store,
        "connection_service": connection_service,
    }

    logger.info("Shutting down services")
    await db_pool.close()
    duck_db_conn.close()
    await anthropic_client.close()
    logger.info("Shutdown complete")
