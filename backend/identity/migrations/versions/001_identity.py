from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB

revision = "001_identity"
down_revision = None


def upgrade():
    op.create_table("user_profiles",
                    sa.Column("supabase_user_id", sa.String(), primary_key=True),
                    sa.Column("full_name", sa.String(100)),
                    sa.Column("phone_number", sa.String(16)),
                    sa.Column("preferences", JSONB()))


def downgrade():
    op.drop_table("user_profiles")
