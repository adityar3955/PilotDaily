from fastapi import FastAPI

app = FastAPI(title="PilotDaily Identity Service", version="0.1.0")


@app.get("/")
def root() -> dict[str, str]:
    return {"service": "identity", "message": "PilotDaily Identity Service is running"}


@app.get("/health")
def health_check() -> dict[str, str]:
    return {"status": "healthy"}

from .routes import router

app.include_router(router)
