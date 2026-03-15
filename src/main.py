from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates
from fastapi.responses import HTMLResponse, JSONResponse

from src.core.config import settings

# Paths
BASE_DIR = Path(__file__).resolve().parent.parent
FRONTEND_DIR = BASE_DIR / "frontend"
TEMPLATES_DIR = FRONTEND_DIR / "templates"
STATIC_DIR = FRONTEND_DIR / "static"

app = FastAPI(
    title="App 3JS",
    description="Visor de modelos 3D con Three.js",
    version="1.0.0",
    docs_url="/docs",
    redoc_url=None,
    openapi_url="/openapi.json",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "https://raquel.pibico.es",
        "http://localhost:6952",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Mount static files
app.mount("/static", StaticFiles(directory=str(STATIC_DIR), html=False), name="static")

# Templates
templates = Jinja2Templates(directory=TEMPLATES_DIR)


# Health check
@app.get("/health")
async def health():
    return JSONResponse({"status": "ok", "app": settings.APP_NAME})


# Frontend routes
@app.get("/", response_class=HTMLResponse)
async def viewer_page(request: Request):
    return templates.TemplateResponse(
        "viewer.html",
        {"request": request, "root_path": settings.ROOT_PATH},
    )


@app.get("/world", response_class=HTMLResponse)
async def world_page(request: Request):
    return templates.TemplateResponse(
        "world.html",
        {"request": request, "root_path": settings.ROOT_PATH},
    )


@app.get("/globe", response_class=HTMLResponse)
async def globe_page(request: Request):
    return templates.TemplateResponse(
        "globe.html",
        {"request": request, "root_path": settings.ROOT_PATH},
    )


@app.get("/particles", response_class=HTMLResponse)
async def particles_page(request: Request):
    return templates.TemplateResponse(
        "particles.html", {"request": request, "root_path": settings.ROOT_PATH}
    )

