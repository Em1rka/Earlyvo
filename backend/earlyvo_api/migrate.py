import os
from pathlib import Path

import psycopg


def migrate(dsn: str) -> None:
    migrations = Path(__file__).resolve().parents[1] / 'migrations'
    with psycopg.connect(dsn, connect_timeout=5) as connection:
        connection.execute('SELECT pg_advisory_xact_lock(236987125)')
        connection.execute('CREATE TABLE IF NOT EXISTS schema_migrations (version text PRIMARY KEY)')
        applied = {row[0] for row in connection.execute('SELECT version FROM schema_migrations')}
        for migration in sorted(migrations.glob('*.sql')):
            if migration.name in applied:
                continue
            connection.execute(migration.read_text(encoding='utf-8'))
            connection.execute('INSERT INTO schema_migrations (version) VALUES (%s)', (migration.name,))


if __name__ == '__main__':
    migrate(os.environ['DATABASE_URL'])
