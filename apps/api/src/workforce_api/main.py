from __future__ import annotations

from fastapi import FastAPI, Request

from workforce_api.routers import attendance_leave, auth, people, requests, work

app = FastAPI(title="Workforce API", version="1.0.0", openapi_url="/api/v1/openapi.json")


@app.middleware("http")
async def add_security_headers(request: Request, call_next):
    response = await call_next(request)
    if request.url.path.startswith("/api/"):
        response.headers.setdefault("Cache-Control", "private, no-store")
    return response


@app.get("/api/v1/health")
async def health(request: Request):
    env = request.scope.get("env")
    return {
        "status": "ok",
        "environment": getattr(env, "APP_ENV", "local") if env else "local",
        "integration_mode": getattr(env, "INTEGRATION_MODE", "preview") if env else "preview",
        "timezone": getattr(env, "BUSINESS_TIMEZONE", "Asia/Kolkata") if env else "Asia/Kolkata",
    }


app.include_router(auth.router)
app.include_router(people.router)
app.include_router(work.router)
app.include_router(attendance_leave.router)
app.include_router(requests.router)

try:
    import workers.asgi as asgi
    from workers import WorkerEntrypoint

    class Default(WorkerEntrypoint):
        async def fetch(self, request):
            return await asgi.fetch(app, request, self.env, self.ctx)

        async def scheduled(self, controller, env, ctx):
            return None
except ImportError:
    Default = None
