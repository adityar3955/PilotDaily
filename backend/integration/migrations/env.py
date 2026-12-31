from alembic import context
from app.database import engine, metadata

with engine().begin() as connection:
    context.configure(connection=connection, target_metadata=metadata, version_table_schema=metadata.schema)
    context.run_migrations()

