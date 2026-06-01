from fastapi.testclient import TestClient

from app.main import app
from app.security import hash_password, verify_password


def test_health_endpoint():
    client = TestClient(app)
    response = client.get("/api/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_password_hash_verification():
    password_hash = hash_password("admin123")
    assert verify_password("admin123", password_hash)
    assert not verify_password("wrong-password", password_hash)

