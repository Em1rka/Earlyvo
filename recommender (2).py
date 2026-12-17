"""
recommender.py — "мозг" рекомендательной системы.

Алгоритм: Content-Based рекомендации со взвешенным скорингом взаимодействий.
Обучения нет: все веса заданы вручную (экспертно), поэтому код
работает мгновенно, стабильно и без данных для тренировки.

Шаги:
  1. Профиль пользователя: по его действиям считаем "интерес" к каждой категории.
     Сильнее действие → больше вес (view=1, click=3, book=10).
     Старые действия весят меньше (затухание по времени, time decay).
  2. Скор каждого заведения = интерес к его категории + размер скидки
     + популярность + срочность (акция скоро закончится).
  3. Разнообразие: при сборке ленты штрафуем категорию за каждое повторение,
     чтобы лента не состояла из одной категории.
  4. Холодный старт: у нового пользователя интерес = 0 ко всему,
     поэтому лента строится по скидке и популярности автоматически.

Только стандартная библиотека Python — никаких ML-библиотек не нужно.
"""

from collections import defaultdict
from datetime import datetime

# ---------- Настройки (их можно крутить и объяснять жюри) ----------

# Вес каждого действия: бронирование говорит об интересе гораздо больше, чем просмотр
ACTION_WEIGHTS = {
    "view": 1.0,       # посмотрел карточку
    "category": 2.0,   # сам открыл раздел категории
    "click": 3.0,      # кликнул / открыл подробности
    "book": 10.0,      # забронировал
}

# Через сколько дней действие весит в 2 раза меньше (период полураспада, half-life)
HALF_LIFE_DAYS = 7.0

# Веса компонентов итогового скора (в сумме 1.0)
W_AFFINITY = 0.55     # интерес пользователя к категории
W_DISCOUNT = 0.20     # размер скидки
W_POPULARITY = 0.15   # популярность заведения
W_URGENCY = 0.10      # срочность: акция скоро закончится

# Штраф за повтор категории в ленте: 2-й элемент той же категории ×0.75, 3-й ×0.75² и т.д.
DIVERSITY_PENALTY = 0.75


class Recommender:
    def __init__(self, places: list[dict]):
        self.places: dict[str, dict] = {}
        self.load_places(places)
        # Все события храним в памяти. При перезапуске сервера они пропадут —
        # для хакатона это ок, для продакшена нужна база (SQLite/PostgreSQL).
        self.events: list[dict] = []

    # ---------- Каталог ----------

    def load_places(self, places: list[dict]) -> None:
        """Полностью заменить каталог заведений (например, данными от бэкенда)."""
        self.places = {p["place_id"]: p for p in places}

    # ---------- События ----------

    def add_event(self, user_id: str, action_type: str,
                  place_id: str | None = None, category: str | None = None,
                  timestamp: str | None = None) -> dict:
        """
        Сохранить действие пользователя.
        Категорию берём из каталога (единый источник правды).
        Присланная категория используется, только если заведения нет в каталоге
        или если действие — открытие раздела категории без конкретного заведения.
        """
        if action_type not in ACTION_WEIGHTS:
            raise ValueError(f"Неизвестный action_type: {action_type}")

        if place_id and place_id in self.places:
            category = self.places[place_id]["category"]
        if not category:
            raise ValueError("Не удалось определить категорию: place_id неизвестен и category не передана")

        event = {
            "user_id": user_id,
            "place_id": place_id,
            "category": category,
            "action_type": action_type,
            "timestamp": timestamp or datetime.now().isoformat(timespec="seconds"),
        }
        self.events.append(event)
        return event

    def clear_events(self) -> None:
        self.events = []

    # ---------- Шаг 1: профиль пользователя ----------

    def user_profile(self, user_id: str, now: datetime | None = None) -> dict[str, float]:
        """
        Вернуть интерес пользователя к категориям, нормированный в [0, 1].
        1.0 — самая любимая категория, 0 — никаких действий.
        """
        now = now or datetime.now()
        raw = defaultdict(float)

        for e in self.events:
            if e["user_id"] != user_id:
                continue
            age_days = (now - datetime.fromisoformat(e["timestamp"])).total_seconds() / 86400
            age_days = max(age_days, 0.0)
            # Затухание: вес × 0.5^(возраст / период полураспада)
            decay = 0.5 ** (age_days / HALF_LIFE_DAYS)
            raw[e["category"]] += ACTION_WEIGHTS[e["action_type"]] * decay

        if not raw:
            return {}
        top = max(raw.values())
        return {cat: round(v / top, 3) for cat, v in raw.items()}

    # ---------- Шаг 2: скор заведения ----------

    def _score_place(self, place: dict, profile: dict[str, float], now: datetime) -> tuple[float, dict]:
        # Нормируем всё в [0, 1], чтобы компоненты были сравнимы
        max_discount = max(p["discount_percent"] for p in self.places.values()) or 1
        max_pop = max(p["popularity"] for p in self.places.values()) or 1

        affinity = profile.get(place["category"], 0.0)
        discount = place["discount_percent"] / max_discount
        popularity = place["popularity"] / max_pop

        days_left = (datetime.fromisoformat(place["expires_at"]) - now).total_seconds() / 86400
        # Срочность: 1.0 если акция заканчивается сегодня, 0 если через 14+ дней
        urgency = max(0.0, 1 - days_left / 14) if days_left >= 0 else 0.0

        score = (W_AFFINITY * affinity + W_DISCOUNT * discount
                 + W_POPULARITY * popularity + W_URGENCY * urgency)
        parts = {"affinity": round(affinity, 3), "discount": round(discount, 3),
                 "popularity": round(popularity, 3), "urgency": round(urgency, 3)}
        return score, parts

    # ---------- Шаги 3–4: собрать ленту ----------

    def recommend(self, user_id: str, limit: int = 10, now: datetime | None = None) -> dict:
        now = now or datetime.now()
        profile = self.user_profile(user_id, now)
        cold_start = not profile

        # Просроченные акции не показываем
        candidates = []
        for p in self.places.values():
            if datetime.fromisoformat(p["expires_at"]) < now:
                continue
            score, parts = self._score_place(p, profile, now)
            candidates.append({"place": p, "base_score": score, "parts": parts})

        # Жадная сборка ленты с штрафом за повтор категории (re-ranking на разнообразие)
        feed, used = [], defaultdict(int)
        while candidates and len(feed) < limit:
            best = max(candidates,
                       key=lambda c: c["base_score"] * DIVERSITY_PENALTY ** used[c["place"]["category"]])
            candidates.remove(best)
            cat = best["place"]["category"]
            final = best["base_score"] * DIVERSITY_PENALTY ** used[cat]
            used[cat] += 1
            feed.append(self._to_card(best, final, cold_start))

        return {"user_id": user_id, "cold_start": cold_start,
                "profile": profile, "items": feed}

    @staticmethod
    def _to_card(c: dict, final: float, cold_start: bool) -> dict:
        p, parts = c["place"], c["parts"]
        # Человеческое объяснение — жюри это любит (explainability)
        if cold_start:
            reason = "Популярное место с хорошей скидкой"
        elif parts["affinity"] >= 0.5:
            reason = f"Вы часто интересуетесь категорией «{p['category']}»"
        elif parts["urgency"] >= 0.7:
            reason = "Акция скоро закончится"
        else:
            reason = "Попробуйте что-то новое"
        return {
            "place_id": p["place_id"], "name": p["name"], "category": p["category"],
            "discount_percent": p["discount_percent"], "expires_at": p["expires_at"],
            "score": round(final, 4), "reason": reason, "score_parts": parts,
        }
