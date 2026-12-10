from fastapi import FastAPI, Request

app = FastAPI(title="Workforce API", version="1.0.0", openapi_url="/api/v1/openapi.json")


@app.get("/api/v1/health")
async def health(request: Request):
    env = request.scope.get("env")
    return {
        "status": "ok",
        "environment": getattr(env, "APP_ENV", "local") if env else "local",
        "integration_mode": getattr(env, "INTEGRATION_MODE", "preview") if env else "preview",
        "timezone": getattr(env, "BUSINESS_TIMEZONE", "Asia/Kolkata") if env else "Asia/Kolkata",
    }


try:
    from workers import WorkerEntrypoint, asgi

    class Default(WorkerEntrypoint):
        async def fetch(self, request):
            return await asgi.fetch(app, request, self.env)

        async def scheduled(self, controller, env, ctx):
            return None
except ImportError:  # Local pytest without Pyodide runtime
    Default = None
