from alembic import op
import sqlalchemy as sa

revision = "001_channels"
down_revision = None
schema = "pilotdaily_integration"


def upgrade():
    op.create_table("channels",
        sa.Column("subject", sa.String, primary_key=True),
        sa.Column("channel_id", sa.String, nullable=False),
        sa.Column("title", sa.String, nullable=False),
        sa.Column("credential", sa.LargeBinary, nullable=False), schema=schema)
    op.create_table("oauth_flows",
        sa.Column("state", sa.String, primary_key=True),
        sa.Column("subject", sa.String, nullable=False),
        sa.Column("verifier", sa.String, nullable=False),
        sa.Column("expires", sa.DateTime(timezone=True), nullable=False), schema=schema)


def downgrade():
    op.drop_table("oauth_flows", schema=schema)
    op.drop_table("channels", schema=schema)
