"""
main.py — HTTP-сервис на FastAPI. Тонкая обёртка над recommender.py.

Запуск (Windows, venv активирован):  python -m uvicorn main:app --reload
Проверка: открыть http://127.0.0.1:8000/docs
"""

from typing import Literal

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from mock_data import CATEGORIES, PLACES, demo_events
from recommender import Recommender

app = FastAPI(
    title="Recommender Service",
    description="Персональная лента скидок: content-based взвешенный скоринг + холодный старт + разнообразие",
    version="1.0",
)

# Разрешаем запросы с фронтенда (иначе браузер заблокирует их из-за CORS).
# На хакатоне можно "*", в продакшене — указать конкретный домен.
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])

# Один объект рекомендателя на весь сервис, стартуем с фейковым каталогом
rec = Recommender(PLACES)

# Сразу загружаем демо-историю при старте сервера.
# Зачем: на бесплатном хостинге (Render) сервер "засыпает" и при пробуждении
# теряет все события из памяти. Так демо-пользователи появятся автоматически.
for _e in demo_events():
    try:
        rec.add_event(_e["user_id"], _e["action_type"], _e["place_id"], timestamp=_e["timestamp"])
    except ValueError:
        # Заведения нет в каталоге (например, mock_data поменяли) — просто пропускаем,
        # чтобы сервер не падал при старте
        pass


# ---------- Схемы запросов (Pydantic сам проверит типы и вернёт 422 при ошибке) ----------

class EventIn(BaseModel):
    user_id: str = Field(examples=["u123"])
    action_type: Literal["view", "click", "book", "category"] = Field(examples=["click"])
    place_id: str | None = Field(default=None, examples=["p01"])
    category: str | None = Field(default=None, examples=["coffee"],
                                 description="Обязательна только для action_type='category' или неизвестного place_id")


class PlaceIn(BaseModel):
    place_id: str
    name: str
    category: str
    discount_percent: float
    popularity: int = 0
    expires_at: str = Field(description="ISO-дата окончания акции, напр. 2026-12-31T23:59:00")


# ---------- Эндпоинты ----------

@app.get("/health")
def health():
    """Проверка, что сервис жив."""
    return {"status": "ok", "places": len(rec.places), "events": len(rec.events)}


@app.post("/event")
def add_event(event: EventIn):
    """Принять действие пользователя."""
    try:
        saved = rec.add_event(event.user_id, event.action_type, event.place_id, event.category)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    return {"status": "ok", "event": saved}


@app.get("/recommend/{user_id}")
def recommend(user_id: str, limit: int = Query(10, ge=1, le=50)):
    """Персональная лента скидок, отсортированная по убыванию score."""
    return rec.recommend(user_id, limit)


@app.get("/profile/{user_id}")
def profile(user_id: str):
    """Интерес пользователя к категориям (0..1). Удобно показывать жюри."""
    return {"user_id": user_id, "profile": rec.user_profile(user_id)}


@app.get("/places")
def list_places():
    return {"categories": CATEGORIES, "places": list(rec.places.values())}


@app.put("/places")
def replace_places(places: list[PlaceIn]):
    """Бэкенд может прислать настоящий каталог и заменить фейковый."""
    rec.load_places([p.model_dump() for p in places])
    return {"status": "ok", "places": len(rec.places)}


@app.post("/demo/seed")
def seed_demo():
    """Загрузить демо-историю для demo_coffee и demo_fun (demo_new — без истории)."""
    for e in demo_events():
        rec.add_event(e["user_id"], e["action_type"], e["place_id"], timestamp=e["timestamp"])
    return {"status": "ok", "events": len(rec.events),
            "try": ["/recommend/demo_coffee", "/recommend/demo_fun", "/recommend/demo_new"]}


@app.delete("/events")
def reset_events():
    """Очистить все события (перед демо)."""
    rec.clear_events()
    return {"status": "ok"}
