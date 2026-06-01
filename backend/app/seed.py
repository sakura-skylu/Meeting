from sqlalchemy import select

from app.db import SessionLocal
from app.models import User, UserRole
from app.security import hash_password

SEED_USERS = [
    ("admin", "超级管理员", "admin123", UserRole.super_admin),
    ("manager", "材料管理员", "manager123", UserRole.material_admin),
    ("reviewer", "审核人员", "reviewer123", UserRole.reviewer),
]


def main() -> None:
    with SessionLocal() as db:
        for username, display_name, password, role in SEED_USERS:
            user = db.scalar(select(User).where(User.username == username))
            if user:
                continue
            db.add(
                User(
                    username=username,
                    display_name=display_name,
                    password_hash=hash_password(password),
                    role=role,
                    is_active=True,
                )
            )
        db.commit()
    print("Seed users are ready.")


if __name__ == "__main__":
    main()

