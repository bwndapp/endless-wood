"""Run The Endless Wood with its multiplayer server on your own machine:

    pip install fastapi uvicorn websockets
    python server/app.py            # then open http://localhost:8000/

Serves the game (endless_wood/explorer) at / and the shared world at /api/mp/ws. The world (its seed and every crater, lump and
repair) is kept in server/world.db; delete that file for a fresh wood.
"""
import os
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
os.environ.setdefault("MP_DB", str(HERE / "world.db"))
sys.path.insert(0, str(HERE))

from fastapi import FastAPI  # noqa: E402
from fastapi.staticfiles import StaticFiles  # noqa: E402

import mp  # noqa: E402

app = FastAPI(title="The Endless Wood")
app.include_router(mp.router, prefix="/api/mp")
app.mount("/", StaticFiles(directory=str(HERE.parent / "endless_wood" / "explorer"), html=True), name="game")

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=int(os.environ.get("PORT", 8000)))
