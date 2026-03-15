# app_3js

3D model viewer powered by Three.js.

## Stack

- **Framework:** FastAPI
- **Frontend:** Three.js, Jinja2 templates
- **Server:** Gunicorn + Uvicorn workers

## Setup

```bash
python3 -m venv venv
source venv/bin/activate
pip install -e .
```

Copy `.env.example` to `.env` and fill in the required values.

## Running

```bash
gunicorn app.main:app -c gunicorn.conf.py
```

## URL

Served at `https://raquel.pibico.es/3js/`

## License

MIT - see [LICENSE](LICENSE)
