"""Endless Wood multiplayer: one shared wood for everyone who opens the game.

WebSocket at /api/mp/ws (live) or /preview/api/mp/ws (draft). No rooms and no cap on players.

The wood is grown from a seed on every machine, so the server only carries:
  - who is where (each player sends its state ~20x a second; a 20 Hz tick sends each player the others near it, so what one
    player receives stays bounded however many join),
  - shots (relayed to the players near them, so they see the rocket fly / the grenade bounce),
  - edits: craters, lumps of rock, repairs. The server numbers them (their order matters: a lump fills older craters, a newer
    crater cuts a lump), saves them, and sends them to everyone, so every machine carves the same world. A newcomer gets the
    whole log on arrival. A repair removes what it undoes from the log for good.

Messages are JSON. Client -> server:
  {"type":"st","s":[x,feetY,z,yaw,pitch,ammo,flags]}            its state
  {"type":"shot", ...}                                          relayed as is (with "id") to players within SHOT_RANGE
  {"type":"edit","n":nonce,"ops":[...],"fx":{...}}              (n comes back on the edit, or on a nack if it was refused) ops: ["c",x,y,z,r,k,s] crater | ["b",x,y,z,r,s] lump | ["r",x,y,z,R] repair
  {"type":"name","name":"..."}
Server -> client:
  {"type":"welcome","id","seed","spawn":[x,z],"ops":[[t,...op],...],"online"}
  {"type":"p","ts":ms,"l":[[id,x,y,z,yaw,pitch,ammo,flags],...],"i":[[id,name,colour],...],"online"}   the players near you (ts: the server's clock; i: ones you have not been told about)
  {"type":"pi","i":[[id,name,colour],...]}   names and colours of players new to you
  {"type":"shot","id",...}   {"type":"edit","id","n","ops":[[t,...op],...],"fx"}   {"type":"nack","n"}   {"type":"bye","id"}
"""
import asyncio
import json
import math
import os
import random
import sqlite3
import time
from pathlib import Path

from fastapi import APIRouter, WebSocket, WebSocketDisconnect

router = APIRouter()

ENV = "draft" if __name__.endswith("__draft") else "live"
WORKSPACE = Path(__file__).resolve().parents[2]
DB_PATH = Path(os.environ["MP_DB"]) if os.environ.get("MP_DB") else WORKSPACE / ("data-mp-draft.db" if ENV == "draft" else "data-mp.db")

TICK = 0.05               # seconds between player snapshots (20 a second)
VIEW = 600.0              # metres: players this close are sent to you
VIEW_MAX = 96             # at most this many (the nearest) in one snapshot: what a screen can show, not a cap on players
SHOT_RANGE = 900.0
MAX_OPS = 12000           # the saved log keeps the newest this many edits
MAX_MSG = 6000            # bytes
EDITS_PER_SEC = 12

ADJ = ["Mossy", "Quiet", "Amber", "Ferny", "Misty", "Rusty", "Bright", "Hollow", "Wild", "Dusky", "Sunny", "Old", "Swift", "Tiny", "Brave"]
NOUN = ["Fox", "Owl", "Stag", "Wren", "Moth", "Hare", "Badger", "Toad", "Heron", "Beetle", "Otter", "Finch", "Lynx", "Newt", "Crow"]


def _db():
    c = sqlite3.connect(DB_PATH)
    c.execute("CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT)")
    c.execute("CREATE TABLE IF NOT EXISTS ops (t INTEGER PRIMARY KEY, op TEXT)")
    return c


class World:
    def __init__(self):
        db = _db()
        row = db.execute("SELECT v FROM kv WHERE k='seed'").fetchone()
        if row:
            self.seed = int(row[0])
        else:
            self.seed = random.randrange(1, 2**31)
            db.execute("INSERT INTO kv VALUES ('seed', ?)", (str(self.seed),))
            db.commit()
        self.ops = [[t] + json.loads(op) for t, op in db.execute("SELECT t, op FROM ops ORDER BY t")]
        self.next_t = (self.ops[-1][0] + 1) if self.ops else 1
        db.close()
        self.players = {}     # id -> Player
        self.next_id = 1
        self.task = None

    def save_ops(self, added, removed_ts):
        db = _db()
        if removed_ts:
            db.executemany("DELETE FROM ops WHERE t = ?", [(t,) for t in removed_ts])
        db.executemany("INSERT OR REPLACE INTO ops VALUES (?, ?)", [(o[0], json.dumps(o[1:])) for o in added])
        if len(self.ops) > MAX_OPS:
            cut = self.ops[-MAX_OPS][0]
            db.execute("DELETE FROM ops WHERE t < ?", (cut,))
            self.ops = self.ops[-MAX_OPS:]
        db.commit()
        db.close()


WORLD = World()


class Player:
    """Sending never waits on this player's connection: messages go into its outbox and its own writer task sends them. A newer
    snapshot replaces one not yet sent (only the latest positions matter); events queue. A connection that cannot keep up with
    its events is closed rather than allowed to slow anyone else."""
    def __init__(self, pid, ws, name):
        self.id = pid
        self.ws = ws
        self.name = name
        self.col = "#%06x" % random.Random(pid * 7919 + WORLD.seed).randrange(0x404040, 0xffffff)
        self.s = None          # [x, feetY, z, yaw, pitch, ammo, flags]
        self.known = set()     # ids this player has been told the name and colour of
        self.edit_times = []
        self.alive = True
        self.events = []        # queued messages (edits, shots, byes)
        self.snap = None        # the latest snapshot not yet sent
        self.wake = asyncio.Event()
        self.writer = asyncio.create_task(self._write())

    def send(self, msg, snapshot=False):
        if not self.alive:
            return
        data = msg if isinstance(msg, str) else json.dumps(msg, separators=(",", ":"))
        if snapshot:
            self.snap = data
        else:
            self.events.append(data)
            if len(self.events) > 400:   # far behind: let it reconnect and catch up from the welcome
                self.alive = False
        self.wake.set()

    async def _write(self):
        try:
            while self.alive:
                await self.wake.wait()
                self.wake.clear()
                while self.alive and (self.events or self.snap):
                    if self.events:
                        data = self.events.pop(0)
                    else:
                        data, self.snap = self.snap, None
                    await asyncio.wait_for(self.ws.send_text(data), 5.0)
        except Exception:
            self.alive = False
        try:
            await self.ws.close()
        except Exception:
            pass


def _num(v, lim=1e7):
    try:
        f = float(v)
    except Exception:
        return None
    if not math.isfinite(f) or abs(f) > lim:
        return None
    return round(f, 3)


def _clean_name(n):
    n = "".join(ch for ch in str(n or "") if ch.isprintable()).strip()[:24]
    return n or (random.choice(ADJ) + " " + random.choice(NOUN))


def _clean_op(op):
    """An edit as the client sent it, checked and rounded; None if it is not a sound one."""
    if not isinstance(op, list) or not op:
        return None
    kind = op[0]
    if kind == "c" and len(op) == 7:
        vals = [_num(v) for v in op[1:6]] + [int(op[6]) if isinstance(op[6], (int, float)) else None]
        if None in vals or not (0.2 <= vals[3] <= 12) or not (0 <= vals[4] <= 10) or not (0 <= vals[5] < 2**31):
            return None
        return ["c"] + vals
    if kind == "b" and len(op) == 6:
        vals = [_num(v) for v in op[1:5]] + [int(op[5]) if isinstance(op[5], (int, float)) else None]
        if None in vals or not (0.3 <= vals[3] <= 4) or not (0 <= vals[4] < 2**31):
            return None
        return ["b"] + vals
    if kind == "r" and len(op) == 5:
        vals = [_num(v) for v in op[1:5]]
        if None in vals or not (0 < vals[3] <= 12):
            return None
        return ["r"] + vals
    return None


def _repair(x, y, z, R):
    """Undo every crater and lump that reaches within R of the spot (the client applies the same rule)."""
    keep, gone = [], []
    for o in WORLD.ops:
        if o[1] in ("c", "b") and math.dist((o[2], o[3], o[4]), (x, y, z)) <= R + o[5]:
            gone.append(o[0])
        else:
            keep.append(o)
    WORLD.ops = keep
    return gone


def _broadcast(msg, near=None, rng=None, skip=None):
    data = json.dumps(msg, separators=(",", ":"))
    for p in list(WORLD.players.values()):
        if p is skip or not p.alive:
            continue
        if near is not None and p.s is not None and math.hypot(p.s[0] - near[0], p.s[2] - near[1]) > rng:
            continue
        p.send(data)


async def _tick_loop():
    """Every TICK: each player gets the players near it. Players are put in a grid of VIEW-sized cells first, so finding
    who is near whom costs about the same per player however many there are."""
    while True:
        await asyncio.sleep(TICK)
        try:
            players = [p for p in WORLD.players.values() if p.alive]
            grid = {}
            for p in players:
                if p.s is not None:
                    grid.setdefault((int(p.s[0] // VIEW), int(p.s[2] // VIEW)), []).append(p)
            online = len(players)
            ts = int(time.monotonic() * 1000)
            for p in players:
                if p.s is None:
                    p.send({"type": "p", "ts": ts, "l": [], "i": [], "online": online}, snapshot=True)
                    continue
                cx, cz = int(p.s[0] // VIEW), int(p.s[2] // VIEW)
                near = []
                for dx in (-1, 0, 1):
                    for dz in (-1, 0, 1):
                        for q in grid.get((cx + dx, cz + dz), ()):
                            if q is p:
                                continue
                            d = math.hypot(q.s[0] - p.s[0], q.s[2] - p.s[2])
                            if d <= VIEW:
                                near.append((d, q))
                near.sort(key=lambda e: e[0])
                near = [q for _, q in near[:VIEW_MAX]]
                info = [[q.id, q.name, q.col] for q in near if q.id not in p.known]
                p.known.update(q.id for q in near)
                if info:   # (names go as an event, so a skipped snapshot cannot lose them)
                    p.send({"type": "pi", "i": info})
                p.send({"type": "p", "ts": ts, "l": [[q.id] + q.s for q in near], "i": [], "online": online}, snapshot=True)
            for p in players:
                if not p.alive:
                    await _drop(p)
        except Exception as e:  # never let the loop die
            print("[mp] tick error:", e)


async def _drop(p):
    if WORLD.players.pop(p.id, None) is not None:
        p.alive = False
        p.wake.set()
        _broadcast({"type": "bye", "id": p.id})


@router.get("/info")
async def info():
    return {"seed": WORLD.seed, "online": len(WORLD.players), "edits": len(WORLD.ops), "env": ENV}


@router.websocket("/ws")
async def ws_endpoint(ws: WebSocket):
    await ws.accept()
    if WORLD.task is None or WORLD.task.done():
        WORLD.task = asyncio.create_task(_tick_loop())
    pid = WORLD.next_id
    WORLD.next_id += 1
    p = Player(pid, ws, _clean_name(ws.query_params.get("name")))
    # arrive next to someone already here (so you land among people), else near the middle of the wood
    others = [q for q in WORLD.players.values() if q.s is not None and q.alive]
    if others:
        q = random.choice(others)
        a, d = random.uniform(0, 2 * math.pi), random.uniform(5, 12)
        spawn = [q.s[0] + math.cos(a) * d, q.s[2] + math.sin(a) * d]
    else:
        spawn = [random.uniform(-15, 15), random.uniform(-15, 15)]
    WORLD.players[pid] = p
    p.send({"type": "welcome", "id": pid, "name": p.name, "col": p.col, "seed": WORLD.seed, "spawn": spawn,
                  "ops": WORLD.ops, "online": len(WORLD.players)})
    try:
        while True:
            raw = await ws.receive_text()
            if len(raw) > MAX_MSG:
                continue
            try:
                m = json.loads(raw)
            except Exception:
                continue
            kind = m.get("type")
            if kind == "st":
                s = m.get("s")
                if isinstance(s, list) and len(s) == 7:
                    vals = [_num(v) for v in s]
                    if None not in vals:
                        p.s = vals
            elif kind == "shot" and p.s is not None:
                m["id"] = pid
                _broadcast(m, near=(p.s[0], p.s[2]), rng=SHOT_RANGE, skip=p)
            elif kind == "edit":
                now = time.monotonic()
                nonce = m.get("n") if isinstance(m.get("n"), (int, float)) else None
                p.edit_times = [t for t in p.edit_times if now - t < 1.0]
                ops = [o for o in (_clean_op(o) for o in (m.get("ops") or [])[:12]) if o]
                if len(p.edit_times) >= EDITS_PER_SEC or not ops:
                    p.send({"type": "nack", "n": nonce})   # (the sender takes back what it showed early)
                    continue
                p.edit_times.append(now)
                out, added, removed = [], [], []
                for o in ops:
                    t = WORLD.next_t
                    WORLD.next_t += 1
                    if o[0] == "r":
                        removed += _repair(*o[1:5])
                    else:
                        WORLD.ops.append([t] + o)
                        added.append([t] + o)
                    out.append([t] + o)
                WORLD.save_ops(added, removed)
                fx = m.get("fx") if isinstance(m.get("fx"), dict) else None
                if fx is not None and len(json.dumps(fx)) > 600:
                    fx = None
                _broadcast({"type": "edit", "id": pid, "n": nonce, "ops": out, "fx": fx})
            elif kind == "name":
                p.name = _clean_name(m.get("name"))
                for q in WORLD.players.values():
                    q.known.discard(pid)
    except WebSocketDisconnect:
        pass
    except Exception as e:
        print("[mp] socket error:", e)
    finally:
        await _drop(p)
