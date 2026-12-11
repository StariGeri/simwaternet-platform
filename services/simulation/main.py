from fastapi import FastAPI, HTTPException

from capacity import HEALTH_PATH, RefuseBeyondCapacity, Slots
from routers.jobs import router as jobs_router

slots = Slots()

app = FastAPI(title="Simulation Service")
app.add_middleware(RefuseBeyondCapacity, slots=slots)
app.include_router(jobs_router)


# Answered by the event loop, and outside the limit on requests in progress:
# a copy that is at capacity is healthy and must not be restarted for it. What
# the check reports is whether requests still finish (capacity.py).
@app.get(HEALTH_PATH)
async def health():
    if slots.stuck():
        raise HTTPException(status_code=503, detail="No request has finished for a while")
    return {"status": "ok", "service": "simulation"}
