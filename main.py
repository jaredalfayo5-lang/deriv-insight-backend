from fastapi import FastAPI, WebSocket
from fastapi.middleware.cors import CORSMiddleware
import random

app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.get("/")
def root():
    return {"message": "Backend is running!"}

@app.get("/api/insights")
def get_insights():
    return {
        "even_odd": random.choice(["even", "odd"]),
        "rise_fall": random.choice(["rise", "fall"]),
        "over_under": random.choice(["over", "under"]),
        "market_value": round(random.uniform(10, 100), 2)
    }

@app.websocket("/ws/live")
async def websocket_endpoint(websocket: WebSocket):
    await websocket.accept()
    while True:
        data = {
            "even_odd": random.choice(["even", "odd"]),
            "rise_fall": random.choice(["rise", "fall"]),
            "over_under": random.choice(["over", "under"]),
            "market_value": round(random.uniform(10, 100), 2)
        }
        await websocket.send_json(data)
